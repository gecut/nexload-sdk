import type { test as nodeTest } from "node:test";

import { logger } from "@nexload-sdk/logger";
import { money } from "@nexload-sdk/persian";
import { withDeadline } from "@nexload-sdk/plugin-kit/api";

import type { AdapterContext, PaymentAdapter } from "../adapter/types.js";

import { defineAdapterDescriptor } from "../adapter/define.js";
import { VerifyReportSchema } from "../contract/schemas.js";

export type AdapterFixture = {
  name: string;
  call: "request" | "verify" | "inquiry" | "parseCallback";
  ctx: Partial<AdapterContext>;
  /** Request handed to `parseCallback` fixtures. */
  request?: { url: string; method?: string; headers?: Record<string, string>; body?: string };
  http?: Array<{ method: string; url: string; response: { status: number; body: unknown } }>;
  /** Mutually exclusive with `expectError`. */
  expect?: Record<string, unknown>;
  /** Passes only if the call rejects with an `Error` that has this `code`, a `PaymentError` or any other. Mutually exclusive with `expect`. */
  expectError?: { code: string };
};

export type RunAdapterContractOptions = {
  adapter: PaymentAdapter;
  credentials: unknown;
  fixtures: AdapterFixture[];
};

const ADAPTER_DEADLINE_MS = 5000;

/** The adapter call did not settle in time. Not an adapter answer, so no `expectError` fixture may absorb it. */
class AdapterDeadlineError extends Error {
  constructor(ms: number) {
    super(`Adapter did not answer within ${ms} ms`);
    this.name = "AdapterDeadlineError";
  }
}

function getPath(value: unknown, path: string): unknown {
  return path.split(".").reduce<unknown>((acc, key) => (acc === null || typeof acc !== "object" ? undefined : (acc as Record<string, unknown>)[key]), value);
}

/** A success answer must carry the verified amount as `Money`, or API cannot record it. */
function assertVerifiedAmount(result: unknown): void {
  const { status, verifiedAmount } = (result ?? {}) as { status?: unknown; verifiedAmount?: { amount?: unknown; unit?: unknown } };

  if (status !== "paid" && status !== "already-verified") return;
  if (!verifiedAmount || !Number.isSafeInteger(verifiedAmount.amount) || (verifiedAmount.unit !== "IRR" && verifiedAmount.unit !== "IRT")) {
    throw new Error(`${status} result must carry verifiedAmount as Money`);
  }
}

/** CMS stores each field of an answer, so each must have the type that the contract names. The message quotes no value. */
function assertVerifyReport(result: unknown): void {
  const parsed = VerifyReportSchema.safeParse(result);

  if (parsed.success) return;

  const fields = parsed.error.issues.map((issue) => `${issue.path.join(".") || "answer"} (${issue.code})`);

  throw new Error(`The answer breaks the contract: ${fields.join(", ")}`);
}

function assertErrorCode(thrown: unknown, code: string): void {
  if (!(thrown instanceof Error)) throw new Error(`expectError ${code}: got no Error`);

  const actual = (thrown as { code?: unknown }).code;

  if (actual !== code) throw new Error(`expectError ${code}: got ${typeof actual === "string" ? actual : "an Error without a text code"}`);
}

function collectStrings(value: unknown, out: string[] = []): string[] {
  if (typeof value === "string") out.push(value);
  else if (value !== null && typeof value === "object") for (const v of Object.values(value)) collectStrings(v, out);

  return out;
}

const inJson = (text: string): string => JSON.stringify(text).slice(1, -1);

/**
 * Whether `redacted` holds the secret as CMS would store it, in a string or as a key. JSON writes a line break or a
 * quote as an escape, so the secret is compared in the same form; twice, for a string that is a JSON body itself. A PEM
 * file ends with a line break, and an adapter may trim it, so the ends do not count.
 */
function holdsSecret(redacted: unknown, secret: string): boolean {
  const json = (JSON.stringify(redacted) as string | undefined) ?? "";
  const text = secret.trim();

  if (text === "") return false;

  return [text, inJson(text), inJson(inJson(text))].some((form) => json.includes(form));
}

function createReplayFetch(http: NonNullable<AdapterFixture["http"]>): typeof fetch {
  const queue = [...http];

  return (async (input: Request | string | URL, init?: RequestInit) => {
    const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
    const method = (init?.method ?? (input instanceof Request ? input.method : "GET")).toUpperCase();
    const next = queue.shift();

    if (!next) throw new Error(`Unexpected HTTP request: ${method} ${url}`);
    if (next.method.toUpperCase() !== method || next.url !== url) {
      throw new Error(`Unexpected HTTP request: ${method} ${url} (expected ${next.method.toUpperCase()} ${next.url})`);
    }

    const body = typeof next.response.body === "string" ? next.response.body : JSON.stringify(next.response.body);

    return new Response(body, { status: next.response.status });
  }) as typeof fetch;
}

export function runAdapterContract(t: typeof nodeTest, options: RunAdapterContractOptions): void {
  const { adapter, credentials, fixtures } = options;

  void t(`${adapter.descriptor.type}: descriptor is valid`, () => {
    defineAdapterDescriptor(adapter.descriptor);
  });

  void t(`${adapter.descriptor.type}: credentials schema accepts fixture credentials`, () => {
    const parsed = adapter.descriptor.credentials.safeParse(credentials);

    if (!parsed.success) throw new Error(`Credentials rejected: ${parsed.error.message}`);
  });

  void t(`${adapter.descriptor.type}: redact leaks no credential value`, () => {
    const parsed = adapter.descriptor.credentials.parse(credentials);
    const secrets = collectStrings(parsed).filter((s) => s.length > 0);
    const redacted = adapter.redact({ credentials: parsed, ...parsed });

    for (const secret of secrets) {
      if (holdsSecret(redacted, secret)) throw new Error("redact output contains a credential value");
    }
  });

  for (const fixture of fixtures) {
    void t(`${adapter.descriptor.type}: ${fixture.name}`, async () => {
      const replay = createReplayFetch(fixture.http ?? []);
      const ctx: Omit<AdapterContext, "signal"> & Partial<Pick<AdapterContext, "signal">> = {
        credentials: adapter.descriptor.credentials.parse(credentials),
        mode: "sandbox",
        attempt: { id: "contract-attempt" },
        amount: money(1000, adapter.descriptor.unit),
        callbackUrl: "https://example.invalid/callback",
        fetch: replay,
        logger,
        ...fixture.ctx,
      };

      if (fixture.expect && fixture.expectError) throw new Error("Fixture sets both expect and expectError");

      const invoke = async (signal: AbortSignal): Promise<unknown> => {
        if (fixture.call === "parseCallback") {
          const req = fixture.request ?? { url: ctx.callbackUrl };
          const init: RequestInit = { method: req.method ?? "GET" };

          if (req.headers) init.headers = req.headers;
          if (req.body !== undefined) init.body = req.body;

          return adapter.parseCallback(new Request(req.url, init));
        }

        const fn = adapter[fixture.call] as ((c: AdapterContext) => Promise<unknown>) | undefined;

        if (!fn) throw new Error(`Adapter does not implement "${fixture.call}"`);

        return fn({ signal, ...ctx });
      };
      const call = () => withDeadline(ADAPTER_DEADLINE_MS, invoke, (ms) => new AdapterDeadlineError(ms));

      if (fixture.expectError) {
        try {
          await call();
        } catch (error) {
          if (error instanceof AdapterDeadlineError) throw error;

          return assertErrorCode(error, fixture.expectError.code);
        }

        throw new Error(`expectError ${fixture.expectError.code}: call resolved`);
      }

      const result = await call();

      if (fixture.call === "verify" || fixture.call === "inquiry") {
        assertVerifiedAmount(result);
        assertVerifyReport(result);
      }

      for (const [path, expected] of Object.entries(fixture.expect ?? {})) {
        const actual = getPath(result, path);

        if (JSON.stringify(actual) !== JSON.stringify(expected)) {
          throw new Error(`expect ${path}: got ${JSON.stringify(actual)}, wanted ${JSON.stringify(expected)}`);
        }
      }
    });
  }
}
