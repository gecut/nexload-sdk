# Testing and evidence

Lint-enforced: see [rule-index.md](rule-index.md) for ST-10. Tests sit beside the file they test and repeat its full name: `pricing.service.test.ts`, `pricing.service.integration.test.ts`; end-to-end flows go in the app's `e2e/` as `<flow>.e2e.test.ts`.

### TS-01 · Lint and typecheck clean, without weakening checks

New or changed code passes `@nexload-sdk/eslint-config` and `@nexload-sdk/typescript-config` with zero errors. Never disable a rule, loosen a schema or update a baseline to go green; a justified exception sits on its own line with a reason.

```ts
// bad
/* eslint-disable */
// good
// eslint-disable-next-line @typescript-eslint/no-unsafe-assignment -- legacy-sdk types parse() as any; narrowed below
const raw = legacySdk.parse(body);
```

### TS-02 · Start with a failing test through the public API

Start every change with a test that fails through the public export, not internals. For a bug, reproduce it first with the cheapest decisive check.

```ts
// bad
import { roundMinor } from "../src/money/round";
// good: fails before the fix
expect(formatPrice(12.345, { fractionDigits: 2 })).toBe("12.35");
```

### TS-03 · Fake only the external boundary

Never mock the unit under test. Replace only the external client with a deterministic in-memory fake and assert URL, method, body, signal and call order exactly. For logs use `createTestLogger` from `@nexload-sdk/logger/testing`.

```ts
// bad
vi.mock("./send-order");
// good
await sendOrder(order, { fetch: fetchFake });
expect(calls[0]?.url).toBe("https://api.example.com/orders");
```

### TS-04 · Cover unhappy paths with exact assertions (recommended)

Cover every path the change reaches: missing, array, null, duplicate, concurrent, cleanup and boundary values, and failure paths. Assert exact values, one contract per test.

```ts
// bad
expect(res.status < 500).toBe(true);
// good
it("sends no SMS when create fails", async () => {
  await expect(createOrder(invalidOrder)).rejects.toThrow();
  expect(sms.sent).toHaveLength(0);
});
```

### TS-05 · Deterministic tests through injected seams (recommended)

Inject the clock, runtime and filesystem root through a public seam; never read live machine state in a test.

```ts
// bad
formatRelativeTime(date); // depends on Date.now()
// good
formatRelativeTime(date, { now: new Date("2025-01-01T00:00:00Z") });
```

### TS-06 · No done claim without running the checks

Before "done", run build, lint, typecheck and tests of each touched package on the current revision and read the output. Report each check as passed, failed, skipped or unavailable; an unavailable check means unverified.

Bad: "Tests passed yesterday" after today's edit. Good: `pnpm vitest run pricing.service.test.ts` gives `12 passed`; `test:postgres` skipped (no database).

### TS-07 · Evidence must match the size of the claim

A build proves compilation; a unit test proves only its own contract. Integration needs real runtime output; a new export needs an import from the packed tarball in a clean consumer.

Bad: "`tsc` passed, so the feature works." Good: `curl -sI localhost:3000/old-path` returns `308` with `Location`.
