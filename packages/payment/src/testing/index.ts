import type { test as nodeTest } from "node:test";

import { logger } from "@nexload-sdk/logger";
import { money } from "@nexload-sdk/persian";

import type { AdapterContext, PaymentAdapter } from "../adapter/types.js";

import { defineAdapterDescriptor } from "../adapter/define.js";

export type AdapterFixture = {
  name: string;
  call: "request" | "verify" | "inquiry" | "parseCallback";
  ctx: Partial<AdapterContext>;
  /** Request handed to `parseCallback` fixtures. */
  request?: { url: string; method?: string; headers?: Record<string, string>; body?: string };
  http?: Array<{ method: string; url: string; response: { status: number; body: unknown } }>;
  expect: Record<string, unknown>;
};

export type RunAdapterContractOptions = {
  adapter: PaymentAdapter;
  credentials: unknown;
  fixtures: AdapterFixture[];
};

function getPath(value: unknown, path: string): unknown {
  return path.split(".").reduce<unknown>((acc, key) => (acc === null || typeof acc !== "object" ? undefined : (acc as Record<string, unknown>)[key]), value);
}

function collectStrings(value: unknown, out: string[] = []): string[] {
  if (typeof value === "string") out.push(value);
  else if (value !== null && typeof value === "object") for (const v of Object.values(value)) collectStrings(v, out);

  return out;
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
    const redacted = JSON.stringify(adapter.redact({ credentials: parsed, ...parsed }));

    for (const secret of secrets) {
      if (redacted.includes(secret)) throw new Error("redact output contains a credential value");
    }
  });

  for (const fixture of fixtures) {
    void t(`${adapter.descriptor.type}: ${fixture.name}`, async () => {
      const replay = createReplayFetch(fixture.http ?? []);
      const ctx: AdapterContext = {
        credentials: adapter.descriptor.credentials.parse(credentials),
        mode: "sandbox",
        attempt: { id: "contract-attempt" },
        amount: money(1000, adapter.descriptor.unit),
        callbackUrl: "https://example.invalid/callback",
        fetch: replay,
        signal: AbortSignal.timeout(5000),
        logger,
        ...fixture.ctx,
      };
      let result: unknown;

      if (fixture.call === "parseCallback") {
        const req = fixture.request ?? { url: ctx.callbackUrl };
        const init: RequestInit = { method: req.method ?? "GET" };

        if (req.headers) init.headers = req.headers;
        if (req.body !== undefined) init.body = req.body;
        result = await adapter.parseCallback(new Request(req.url, init));
      } else {
        const fn = adapter[fixture.call] as ((c: AdapterContext) => Promise<unknown>) | undefined;

        if (!fn) throw new Error(`Adapter does not implement "${fixture.call}"`);
        result = await fn(ctx);
      }

      for (const [path, expected] of Object.entries(fixture.expect)) {
        const actual = getPath(result, path);

        if (JSON.stringify(actual) !== JSON.stringify(expected)) {
          throw new Error(`expect ${path}: got ${JSON.stringify(actual)}, wanted ${JSON.stringify(expected)}`);
        }
      }
    });
  }
}
