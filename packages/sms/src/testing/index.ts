import type { test as nodeTest } from "node:test";

import { logger } from "@nexload-sdk/logger";
import { withDeadline } from "@nexload-sdk/plugin-kit/api";

import type { SmsAdapter, SmsAdapterContext, SmsTemplateShape } from "../adapter/types.js";

import { defineSmsAdapterDescriptor } from "../adapter/define.js";
import { isSmsError } from "../core/errors.js";

export type SmsAdapterFixture = {
  name: string;
  /** Overrides the default context: template `contract` with one token `token`, receptor `09120000000`, tokens `{ token: "1234" }`, the runner's mapping. */
  ctx?: Partial<Omit<SmsAdapterContext, "credentials" | "fetch" | "signal" | "logger">>;
  /** Expected HTTP calls, in order. `body`, when set, must equal the request body string exactly. Every call must be made. */
  http?: Array<{ method: string; url: string; body?: string; response: { status: number; body: unknown } }>;
  /** Dot paths into the `SendResult`. Mutually exclusive with `expectError`. */
  expect?: Record<string, unknown>;
  /** Passes only if `send` rejects with an `SmsError` of this code. */
  expectError?: { code: string };
};

export type RunSmsAdapterContractOptions = { adapter: SmsAdapter; credentials: unknown; mapping: unknown; fixtures: SmsAdapterFixture[] };

const ADAPTER_DEADLINE_MS = 5000;

/** The adapter call did not settle in time. Not an adapter answer, so no `expectError` fixture may absorb it. */
class AdapterDeadlineError extends Error {
  constructor(ms: number) {
    super(`Adapter did not answer within ${ms} ms`);
    this.name = "AdapterDeadlineError";
  }
}

const DEFAULT_TEMPLATE: SmsTemplateShape = { name: "contract", tokens: ["token"], optional: [] };

function getPath(value: unknown, path: string): unknown {
  return path.split(".").reduce<unknown>((acc, key) => (acc === null || typeof acc !== "object" ? undefined : (acc as Record<string, unknown>)[key]), value);
}

function collectStrings(value: unknown, out: string[] = []): string[] {
  if (typeof value === "string") out.push(value);
  else if (value !== null && typeof value === "object") for (const v of Object.values(value)) collectStrings(v, out);

  return out;
}

function createReplayFetch(http: NonNullable<SmsAdapterFixture["http"]>): { fetch: typeof fetch; remaining: () => number } {
  const queue = [...http];

  const replay = (async (input: Request | string | URL, init?: RequestInit) => {
    const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
    const method = (init?.method ?? (input instanceof Request ? input.method : "GET")).toUpperCase();
    const next = queue.shift();

    if (!next) throw new Error(`Unexpected HTTP request: ${method} ${url}`);
    if (next.method.toUpperCase() !== method || next.url !== url) {
      throw new Error(`Unexpected HTTP request: ${method} ${url} (expected ${next.method.toUpperCase()} ${next.url})`);
    }
    if (next.body !== undefined && !(typeof init?.body === "string" && init.body === next.body)) {
      throw new Error(`Unexpected HTTP body for ${method} ${url}`);
    }

    const body = typeof next.response.body === "string" ? next.response.body : JSON.stringify(next.response.body);

    return new Response(body, { status: next.response.status });
  }) as typeof fetch;

  return { fetch: replay, remaining: () => queue.length };
}

export function runSmsAdapterContract(t: typeof nodeTest, options: RunSmsAdapterContractOptions): void {
  const { adapter, credentials, mapping, fixtures } = options;
  const type = adapter.descriptor.type;

  void t(`${type}: descriptor is valid`, () => {
    defineSmsAdapterDescriptor(adapter.descriptor);
  });

  void t(`${type}: credentials schema accepts fixture credentials`, () => {
    const parsed = adapter.descriptor.credentials.safeParse(credentials);

    if (!parsed.success) throw new Error(`Credentials rejected: ${parsed.error.message}`);
  });

  void t(`${type}: mapping schema accepts fixture mapping`, () => {
    const parsed = adapter.descriptor.mapping.safeParse(mapping);

    if (!parsed.success) throw new Error(`Mapping rejected: ${parsed.error.message}`);
  });

  void t(`${type}: redact leaks no credential value`, () => {
    const parsed = adapter.descriptor.credentials.parse(credentials);
    const secrets = collectStrings(parsed).filter((s) => s.length > 0);
    const redacted = JSON.stringify(adapter.redact({ credentials: parsed, ...parsed }));

    for (const secret of secrets) {
      if (redacted.includes(secret)) throw new Error("redact output contains a credential value");
    }
  });

  for (const fixture of fixtures) {
    void t(`${type}: ${fixture.name}`, async () => {
      if (fixture.expect && fixture.expectError) throw new Error("Fixture sets both expect and expectError");

      const replay = createReplayFetch(fixture.http ?? []);
      const ctx: Omit<SmsAdapterContext, "signal"> = {
        credentials: adapter.descriptor.credentials.parse(credentials),
        mapping: adapter.descriptor.mapping.parse(fixture.ctx?.mapping ?? mapping),
        template: DEFAULT_TEMPLATE,
        receptor: "09120000000",
        tokens: { token: "1234" },
        ...fixture.ctx,
        fetch: replay.fetch,
        logger,
      };
      const send = () =>
        withDeadline(
          ADAPTER_DEADLINE_MS,
          (signal) => adapter.send({ ...ctx, signal }),
          (ms) => new AdapterDeadlineError(ms),
        );

      if (fixture.expectError) {
        let thrown: unknown;

        try {
          await send();
        } catch (error) {
          if (error instanceof AdapterDeadlineError) throw error;

          thrown = error;
        }

        if (thrown === undefined) throw new Error(`expectError ${fixture.expectError.code}: call resolved`);
        if (!isSmsError(thrown) || thrown.code !== fixture.expectError.code) {
          throw new Error(`expectError ${fixture.expectError.code}: got ${isSmsError(thrown) ? thrown.code : "non-SmsError"}`);
        }
        if (replay.remaining() > 0) throw new Error("Expected HTTP request was not made");

        return;
      }

      const result = await send();

      const status: string = result.status;

      if (status !== "sent" && status !== "failed") throw new Error("result status must be sent or failed");
      if (result.status === "failed" && (typeof result.failureCode !== "string" || result.failureCode === "")) throw new Error("failed result must carry a failureCode");

      for (const [path, expected] of Object.entries(fixture.expect ?? {})) {
        const actual = getPath(result, path);

        if (JSON.stringify(actual) !== JSON.stringify(expected)) {
          throw new Error(`expect ${path}: got ${JSON.stringify(actual)}, wanted ${JSON.stringify(expected)}`);
        }
      }

      if (replay.remaining() > 0) throw new Error("Expected HTTP request was not made");
    });
  }
}
