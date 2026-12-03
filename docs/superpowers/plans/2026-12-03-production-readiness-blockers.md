# Production Readiness Blockers Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Remove every blocker found in the 2026-12-03 final production audit of `nexload-sdk`, so the package set can be released and used in production.

**Architecture:** Each task fixes one finding inside the package that owns it. Shared mechanisms are reused instead of duplicated: logger state moves to one process-wide registry, and "after commit" behaviour in `payload-revalidate` and `auditPlugin` goes through the existing `runAfterCommit` primitive of `payload-hooks`. The last tasks add the missing CI coverage and one cross-package integration test that locks the whole composition.

**Tech Stack:** TypeScript, pnpm 10 workspaces, Turborepo, esbuild (`@nexload-sdk/bundler`), `node --test` (tests are `.mjs` files that import from `dist/`), Payload CMS `^3.85`, Next.js 16, pino 10, Changesets.

**Spec:** There is no separate spec. The "Audit Findings" section below is the spec. Read it fully before any task.

---

## Context for the executor (you have no other context)

You are working in the monorepo at `/Users/mm25zamanian/Codes/nexload-sdk`. You did not take part in the audit. Everything you need is in this file and in the repository.

**Read first, in this order:** `AGENTS.md`, `docs/architecture/PROJECT-KNOWLEDGE-BASE.md`, `docs/README.md` (section "Project Intent"), `docs/workflows/AGENT-GUIDELINES.md`.

**Repository layout**

- `packages/*` and `packages/healthcheck/*`: publishable packages. Source in `src/`, build output in `dist/` (generated, never edit).
- `tools/*`: internal bundler, ESLint config, TS config.
- Every package builds with `pnpm -C <dir> build` (`node esbuild.config.mjs`).
- Tests import the built `dist/` files. Every `test` script runs `pnpm build` first, so `pnpm -C <dir> test` is always enough.

**Packages touched by this plan**

| Package | Directory | Role |
| --- | --- | --- |
| `@nexload-sdk/logger` | `packages/logger` | One global pino-based logger. `configureLogger()` once, every module imports `logger`. |
| `@nexload-sdk/payload-operations` | `packages/payload-operations` | Typed custom Payload endpoints (`createPayloadEndpoints`) with a Zod contract. |
| `@nexload-sdk/payload-hooks` | `packages/payload-hooks` | `auditPlugin`, `afterCommitPlugin()` and `runAfterCommit(req, key, fn)`. |
| `@nexload-sdk/payload-revalidate` | `packages/payload-revalidate` | Payload hooks that POST cache revalidation batches to a Next.js receiver. Never published (version `0.0.0`). |
| `@nexload-sdk/payload-preset` | `packages/payload-preset` | `nexloadPreset()` returns the default plugin list (Persian, logger, fields, audit). |
| `@nexload-sdk/healthcheck-next` | `packages/healthcheck/next` | Next.js health and metrics route handlers with optional protection. |
| `@nexload-sdk/seo` | `packages/seo` | SEO contracts, Next.js helpers, Payload plugin. Never published (version `0.0.0`). |

**State at audit time (commit `df14481`, branch `main`, 41 commits ahead of `origin/main`):** `pnpm build`, `pnpm lint` and `pnpm test` all pass. Do not treat a pre-existing lint warning as your regression.

---

## Audit Findings (the spec)

Ordered by priority. "Verified" says how the finding was proven.

**F1 (P0): logger configuration is not shared between module instances.**
`packages/logger/src/config.ts` keeps `configured` and `fallbackLogger` in module-level variables. When the package is loaded twice in one process, the second copy ignores `configureLogger()`. It then logs with `service: "unknown"`, without the custom `redact.paths`, with the default level and to stdout. This happens (a) when the ESM build and the CJS build are both loaded, and (b) in Next.js, where `instrumentation.ts` is a separate server bundle from route handlers and Server Components. The README tells users to call `configureLogger()` in `instrumentation.ts`, so the documented setup is broken. Verified with a real `next build` + `next start`: the instrumentation log had `service: "shop-web"`, the route handler and RSC logs had `service: "unknown"`. Verified separately with `dist/index.mjs` + `dist/index.cjs` in one process: a field listed in custom `redact.paths` was printed in clear text by the second instance. The log context already avoids this problem with `Symbol.for("@nexload-sdk/logger/context")` on `globalThis` (`src/context.node.ts`).

**F2 (P0): `payload-operations` swallows internal errors without logging.**
`packages/payload-operations/src/server/execute-operation.ts` converts a throwing handler, a throwing access function, an output that fails its schema and an invalid defined error into a `500 INTERNAL_SERVER_ERROR` response. Nothing is logged and there is no error callback. A failing operation is invisible in production. Verified by reading the whole `src/server/` directory: there is no logger call. The house pattern for an endpoint that answers 500 is `req.payload.logger.error({ err, event, ... }, message)` (see `packages/payload-fields/src/plugin.ts`, slug endpoint).

**F3 (P1, security): `healthcheck-next` IP allow-list trusts the client-controlled part of `X-Forwarded-For`.**
`getRequestIp` in `packages/healthcheck/next/src/index.ts` takes the first entry of the header. A reverse proxy that appends (the nginx default `$proxy_add_x_forwarded_for`) keeps what the client sent as the first entry, so `X-Forwarded-For: 10.0.0.1` passes `allowIps` / `allowCidrs`. Verified by reading the code.

**F4 (P1): CI does not run most test suites.**
`.github/workflows/test.yml` lists packages by hand. It never runs the tests of `persian`, `seo`, `payload-editor` and all seven `healthcheck*` packages, never runs `test:tz` (`persian`, `payload-fields`), `seo` `test:integration`, or the `seo` Postgres test (`SEO_POSTGRES_URL`).

**F5 (P1): `payload-revalidate` uses a second, weaker "after commit" mechanism.**
`packages/payload-revalidate/src/batch.ts` polls `req.transactionID` every 10 ms and drops the batch when the transaction is still open after 5000 ms (`revalidate.batch.dropped`). A slow bulk operation therefore leaves the storefront cache stale. It also sends revalidation after a rollback. `payload-hooks` now has the exact primitive (`runAfterCommit`), but `payload-revalidate` does not use it, and `nexloadPreset()` does not install `afterCommitPlugin()`.

**F6 (P2): `auditPlugin` writes audit entries before the transaction commits.**
`packages/payload-hooks/src/audit-plugin.ts` logs in `afterChange` / `afterDelete`. A later rollback leaves a "document created" entry for a document that does not exist.

**F7 (P2): package metadata gaps.**
No `LICENSE` file exists in the repository or in any tarball. `payload-fields`, `payload-hooks`, `payload-preset`, `payload-revalidate` and `seo` have no `license` field (the other packages say `MIT`). `payload-preset` depends on `payload-fields`, which has peers `@payloadcms/ui`, `react`, `react-dom`, but the preset does not declare them. The six `healthcheck-*` adapters pin `@nexload-sdk/healthcheck` with `workspace:*` (exact version on publish) while all other packages use `workspace:^`.

**F8 (P2): no test composes the packages together.**
Each package is tested alone. Nothing proves that `nexloadPreset` + `afterCommitPlugin` + `@payloadcms/plugin-redirects` + `nexloadSeo` + revalidate hooks + `payload-fields` fields work in one Payload config. The audit ran such a config by hand on SQLite and it worked; the test in Task 9 keeps it working.

**Checked and found healthy (do not "fix"):** `seo` publication hooks and URL policy, `payload-revalidate` wire format, signature check and receiver, `runAfterCommit` registry logic, `persianPlugin`, `payloadFieldsPlugin` money normalization, tarball contents (every `exports` target exists, every runtime import is a declared dependency or peer).

---

## Global Constraints

- Work on `main`. No feature branches. No destructive git commands. Do not revert unrelated or untracked work (`IDEAS-TEMP.md`, `docs/research/**` are the owner's files; never stage them).
- Stage files by explicit path. Never `git add .` or `git add -A`.
- Edit `src/` only, never `dist/`.
- Never run `changeset version`, `changeset publish` or `pnpm cublish`. Never edit `CHANGELOG.md` or a `version` field. Add one new file under `.changeset/` per task that changes a published package (format below).
- Before touching any log call or catch block, load the `logger` skill (`skills/logger/SKILL.md`) and follow its Decision flow. Never use `console.*` in package source.
- enola is mandatory: ask enola (`impact_analysis` / `enola impact <symbol>`) before changing a symbol. The SessionStart hook pins the baseline; never re-pin a baseline you did not pin. After each task with a code change run `enola --generate` then `enola check` and report the exit code. Never commit `.enola/`.
- When behaviour changes, update the package `README.md` and the matching file in `docs/packages/` in the same commit.
- Commit messages follow Conventional Commits with the package as scope, for example `fix(logger): ...`.
- A task is done only after its package `test` script and `pnpm lint` passed and you read the output.

**Changeset file format** (file name is free, for example `.changeset/logger-shared-state.md`):

```markdown
---
"@nexload-sdk/logger": patch
---

One or two sentences that say what changed for the consumer.
```

## Review Focus

1. Two logger copies with different installed versions share the registry. The stored shape must stay small and plain (Task 1 test "state key holds only logger and config").
2. A request with `X-Forwarded-For` shorter than `trustedProxyHops` must be denied, not matched against a neighbour entry (Task 3 test).
3. A fake or partial `req.payload` without `logger` must not make an operation throw while reporting a failure (Task 2 test "missing payload logger").
4. A revalidation registered in a transaction that rolls back must send nothing and must not block `flush()` (Task 5 test).
5. An audit entry for a write with no transaction must still be written when `afterCommitPlugin` is installed (Task 6 test).

---

### Task 1: Share logger state across module instances (F1)

**Files:**
- Modify: `packages/logger/src/config.ts`
- Create: `packages/logger/test/shared-state.test.mjs`
- Modify: `packages/logger/test/config.test.mjs` and any other test in `packages/logger/test/` that relied on a fresh import being unconfigured
- Modify: `packages/logger/README.md`, `docs/packages/CORE-PRIMITIVES.md`
- Create: `.changeset/logger-shared-state.md` (`patch`)

**Interfaces:**
- Produces: no public API change. Internal contract: `globalThis[Symbol.for("@nexload-sdk/logger/state")]` is an object `{ configured?: { logger, config }, fallbackLogger? }`.

- [ ] **Step 1: Write the failing test** in `packages/logger/test/shared-state.test.mjs`

```js
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { test } from "node:test";

const STATE_KEY = Symbol.for("@nexload-sdk/logger/state");
const require = createRequire(import.meta.url);

function capture() {
  const lines = [];

  return { lines, destination: { write: (line) => lines.push(JSON.parse(line)) } };
}

test("configuration made in one module instance is used by every other instance", async () => {
  delete globalThis[STATE_KEY];
  const first = await import("../dist/index.mjs?shared-a");
  const second = await import("../dist/index.mjs?shared-b");
  const cjs = require("../dist/index.cjs");
  const { lines, destination } = capture();

  first.configureLogger({ service: "shop-web", level: "info", redact: { paths: ["nationalCode"] }, destination });
  second.logger.info({ nationalCode: "0012345678" }, "from second esm instance");
  cjs.logger.info({ nationalCode: "0012345678" }, "from cjs instance");

  assert.equal(lines.length, 2);
  for (const line of lines) {
    assert.equal(line.service, "shop-web");
    assert.equal(line.nationalCode, "[REDACTED]");
  }
  assert.equal(second.getPayloadLoggerConfig().options.base.service, "shop-web");
});

test("state key holds only logger and config", async () => {
  delete globalThis[STATE_KEY];
  const { configureLogger } = await import("../dist/index.mjs?shared-c");

  configureLogger({ service: "svc", destination: capture().destination });
  for (const key of Object.keys(globalThis[STATE_KEY])) {
    assert.ok(["configured", "fallbackLogger"].includes(key), `unexpected state key ${key}`);
  }
  assert.ok(globalThis[STATE_KEY].configured.logger);
  assert.ok(globalThis[STATE_KEY].configured.config);
});

test("a second configureLogger call from another instance is ignored without force", async () => {
  delete globalThis[STATE_KEY];
  const first = await import("../dist/index.mjs?shared-d");
  const second = await import("../dist/index.mjs?shared-e");
  const { lines, destination } = capture();

  first.configureLogger({ service: "one", destination });
  second.configureLogger({ service: "two", destination });
  second.logger.error("after ignored reconfigure");

  assert.equal(lines.at(-1).service, "one");
});
```

- [ ] **Step 2: Run it and confirm it fails**

Run: `pnpm -C packages/logger build && node --test packages/logger/test/shared-state.test.mjs`
Expected: FAIL, the first test receives `service: "unknown"` or zero captured lines.

- [ ] **Step 3: Move the state in `packages/logger/src/config.ts` to a `globalThis` registry**

Replace the module-level `let configured` and `let fallbackLogger` with one object read from `globalThis[Symbol.for("@nexload-sdk/logger/state")]` (create it with `??=`). Follow the existing pattern in `src/context.node.ts`. `configuredProxy` stays module-local (the proxy is stateless). `configureLogger`, `getActiveLogger` and `getPayloadLoggerConfig` read and write only that object. Keep every exported signature unchanged. `src/config.ts` is also bundled into the browser entry; `globalThis` works there, so no browser-specific code is needed.

- [ ] **Step 4: Repair tests that assumed per-import isolation**

Existing tests import `../dist/index.mjs?some-suffix` to get an unconfigured logger. State is now process-wide, so such a test must start with `delete globalThis[Symbol.for("@nexload-sdk/logger/state")];`. Add that line where needed; do not weaken any assertion. `node --test` runs each file in its own process, so only cases inside one file affect each other.

- [ ] **Step 5: Run the whole logger suite**

Run: `pnpm -C packages/logger test`
Expected: all tests pass, including `shared-state.test.mjs` and `browser-entry.test.mjs`.

- [ ] **Step 6: Run the dependents**

Run: `pnpm -C packages/payload-hooks test && pnpm -C packages/payload-preset test && pnpm -C packages/payload-revalidate test`
Expected: PASS.

- [ ] **Step 7: Update docs**

In `packages/logger/README.md`, section "Next.js instrumentation", add one short paragraph: configuration is stored process-wide, so one `configureLogger()` call in `instrumentation.ts` also applies to route handlers, Server Components and every other copy of the package in the same process. Add the same fact in one line to the logger part of `docs/packages/CORE-PRIMITIVES.md`.

- [ ] **Step 8: Lint, enola, commit**

Run: `pnpm -C packages/logger lint`, `enola --generate && enola check`.

```bash
git add packages/logger/src/config.ts packages/logger/test packages/logger/README.md docs/packages/CORE-PRIMITIVES.md .changeset/logger-shared-state.md
git commit -m "fix(logger): share configuration across module instances"
```

---

### Task 2: Log internal failures in `payload-operations` (F2)

**Files:**
- Modify: `packages/payload-operations/src/server/execute-operation.ts`
- Create: `packages/payload-operations/tests/unit/failure-logging.test.mjs`
- Modify: `packages/payload-operations/README.md`, `docs/packages/PAYLOAD-SUITE.md`
- Create: `.changeset/payload-operations-failure-logging.md` (`patch`)

**Interfaces:**
- Produces: one log record per request that ends in `INTERNAL_SERVER_ERROR`, written with `req.payload.logger.error(fields, "Operation failed")`, where `fields` is exactly `{ err, event: "payload_operations.operation.failed", operation: <operation name>, outcome: "failure" }`. `err` is the original thrown value (the `cause`), not the generic 500 wrapper. No new dependency and no new option.

- [ ] **Step 1: Write the failing tests** in `packages/payload-operations/tests/unit/failure-logging.test.mjs`

Copy `createFakeRequest` and the import block from `tests/unit/request-body.test.mjs`, and add a `logger` parameter that is placed at `req.payload.logger`. Use this contract and helper:

```js
const operations = defineCMSOperations({
  greet: operation({
    input: z.object({ name: z.string() }),
    output: z.object({ message: z.string() }),
    errors: { NAME_TAKEN: { message: "Name is taken", status: 409 } },
  }),
});

function setup(handler, access = () => true) {
  const calls = [];
  const logger = { error: (fields, message) => calls.push({ fields, message }) };
  const endpoints = createPayloadEndpoints({
    operations,
    handlers: { greet: handler },
    access: { default: access },
  });
  const post = endpoints.find((endpoint) => endpoint.method === "post");

  return { calls, logger, post };
}
```

Check the exact `errors` definition shape against `tests/unit/contract.test.mjs` before you rely on it. Tests, each sending body `{ name: "a" }` unless stated:

1. `handler that throws is logged once with the original error`: handler throws `new Error("boom")`. Assert response status `500`, `calls.length === 1`, `calls[0].message === "Operation failed"`, `calls[0].fields.event === "payload_operations.operation.failed"`, `calls[0].fields.operation === "greet"`, `calls[0].fields.outcome === "failure"`, `calls[0].fields.err.message === "boom"`.
2. `output that fails its schema is logged`: handler returns `{ message: 1 }`. Assert status `500` and `calls.length === 1`.
3. `access function that throws is logged`: access throws. Assert status `500` and `calls.length === 1`.
4. `input validation failure is not logged`: body `{}`. Assert status `400` and `calls.length === 0`.
5. `denied access is not logged`: access returns `false`. Assert status `401` and `calls.length === 0`.
6. `defined error is not logged`: handler does `throw errors.NAME_TAKEN()` using the `errors` argument it receives. Assert status `409` and `calls.length === 0`.
7. `missing payload logger`: same as test 1 but `req.payload` has no `logger`. Assert status `500` and that the call resolves.
8. `logger that throws does not change the response`: `logger.error` throws. Assert status `500`.

- [ ] **Step 2: Run and confirm failure**

Run: `pnpm -C packages/payload-operations build && node --test packages/payload-operations/tests/unit/failure-logging.test.mjs`
Expected: tests 1, 2 and 3 FAIL with `calls.length` 0.

- [ ] **Step 3: Implement**

Load the `logger` skill first. In `execute-operation.ts` add one private function `reportInternalError(options: ExecuteOperationOptions, error: CMSOperationError): void`. It does nothing unless `error.code === "INTERNAL_SERVER_ERROR"`. It reads `options.req.payload` defensively (`logger` may be missing), calls `logger.error` with the fields from the Interfaces block using `error.cause ?? error` as `err`, and wraps the call in `try/catch` so logging can never change the response. Call it at the two places where a response is built from an internal error: the output-encode `catch` and the outer `catch` after `normalizeHandlerError`. Do not log 4xx responses.

- [ ] **Step 4: Run the package tests**

Run: `pnpm -C packages/payload-operations test && pnpm -C packages/payload-operations test:types && pnpm -C packages/payload-operations test:sqlite`
Expected: PASS. The test "dist/errors/index.js bundles for platform browser" must still pass (no `payload` or logger import leaked into `./errors` or `./client`).

- [ ] **Step 5: Docs**

In `packages/payload-operations/README.md` add a short "Observability" section: unexpected failures answer `500 INTERNAL_SERVER_ERROR` and are logged through `req.payload.logger` with event `payload_operations.operation.failed`; with `payloadLoggerPlugin()` / `nexloadPreset()` this is the `@nexload-sdk/logger` output. Mirror it in one line in `docs/packages/PAYLOAD-SUITE.md`.

- [ ] **Step 6: Lint, enola, commit**

```bash
git add packages/payload-operations/src/server/execute-operation.ts packages/payload-operations/tests/unit/failure-logging.test.mjs packages/payload-operations/README.md docs/packages/PAYLOAD-SUITE.md .changeset/payload-operations-failure-logging.md
git commit -m "fix(payload-operations): log internal operation failures"
```

---

### Task 3: Stop `X-Forwarded-For` spoofing in `healthcheck-next` (F3)

**Files:**
- Modify: `packages/healthcheck/next/src/index.ts`
- Modify: `packages/healthcheck/next/test/route.test.mjs`
- Modify: `packages/healthcheck/next/README.md`, `docs/packages/HEALTHCHECK-SUITE.md`
- Create: `.changeset/healthcheck-next-proxy-hops.md` (`minor`, state the behaviour change)

**Interfaces:**
- Produces: `NextHealthRouteProtection.trustedProxyHops?: number` (default `1`). The client IP is the entry at index `entries.length - trustedProxyHops` of the comma-separated header. Fewer entries than hops means no IP, which denies the request.

- [ ] **Step 1: Write failing tests** in `route.test.mjs` (same style as the existing "IP protection denies requests without a trusted proxy address")

Helper: `const request = (xff) => new Request("https://example.com/api/diagnostics", { headers: { "x-forwarded-for": xff } });` and a route with `protect: { allowCidrs: ["10.0.0.0/8"], trustProxy: true }`.

1. `a spoofed first entry does not pass the allow-list`: `request("10.0.0.1, 203.0.113.9")` gives `401`.
2. `the address appended by the proxy is used`: `request("203.0.113.9, 10.0.0.7")` gives a status that is not `401`.
3. `trustedProxyHops: 2 selects the second entry from the right`: with `trustedProxyHops: 2`, `request("10.0.0.7, 198.51.100.1")` is not `401`, and `request("198.51.100.1")` is `401` (fewer entries than hops).
4. `invalid trustedProxyHops is rejected at creation`: values `0`, `1.5` and `-1` make `createNextHealthRoute` throw an error whose message matches `/trustedProxyHops/`.

- [ ] **Step 2: Run and confirm failure**

Run: `node --test packages/healthcheck/next/test/route.test.mjs` (build first: `pnpm -C packages/healthcheck/next build`)
Expected: tests 1, 3 and 4 FAIL.

- [ ] **Step 3: Implement**

Add the option to `NextHealthRouteProtection`. In `validateProtection` reject a value that is not an integer `>= 1` with `invalidConfig("trustedProxyHops must be an integer >= 1.")`. In `getRequestIp` split on `,`, trim, drop empty entries and return the entry at `length - hops`, or `null`.

- [ ] **Step 4: Run tests**

Run: `pnpm -C packages/healthcheck/next build && pnpm -C packages/healthcheck/next test`
Expected: PASS.

- [ ] **Step 5: Docs**

In the README protection section document `trustedProxyHops`, state that the right-most entry is used by default because the entries to its left are supplied by the client, and give the two-proxy example (`CDN -> nginx -> app` uses `2`). Mirror one line in `docs/packages/HEALTHCHECK-SUITE.md`.

- [ ] **Step 6: Lint, enola, commit**

```bash
git add packages/healthcheck/next .changeset/healthcheck-next-proxy-hops.md docs/packages/HEALTHCHECK-SUITE.md
git commit -m "fix(healthcheck-next): read the client address from the trusted end of the proxy header"
```

(`packages/healthcheck/next/dist` is git-ignored, so staging the directory is safe.)

---

### Task 4: Expose `isAfterCommitInstalled` and make `payload-revalidate` commit-exact (F5)

**Files:**
- Modify: `packages/payload-hooks/src/after-commit.ts`
- Modify: `packages/payload-hooks/test/after-commit.test.mjs`
- Modify: `packages/payload-revalidate/package.json` (add dependency `"@nexload-sdk/payload-hooks": "workspace:^"`, then run `pnpm install`)
- Modify: `packages/payload-revalidate/src/batch.ts`
- Modify: `packages/payload-revalidate/test/hooks.test.mjs`
- Modify: `packages/payload-hooks/README.md`, `packages/payload-revalidate/README.md`, `docs/packages/PAYLOAD-SUITE.md`
- Create: `.changeset/payload-hooks-is-after-commit-installed.md` (`minor`), `.changeset/payload-revalidate-after-commit.md` (`minor`)

**Interfaces:**
- Produces (payload-hooks): `export function isAfterCommitInstalled(payload: Payload): boolean`, true after `afterCommitPlugin()` ran `onInit` for that Payload instance.
- Consumes (payload-revalidate): `isAfterCommitInstalled`, and the existing `runAfterCommit(req: PayloadRequest, key: string, fn: () => void | Promise<void>): void`. Facts about `runAfterCommit` you must rely on: with no `req.transactionID` it runs `fn` on a microtask; with a transaction it runs `fn` once after the adapter committed, inside `db.commitTransaction`, and awaits it; on rollback `fn` is discarded; a second call with the same `key` in the same transaction replaces the first.

**Behaviour to build in `createBatcher` (`batch.ts`):** when a new batch entry is created for a request that has a truthy `req.transactionID` and `isAfterCommitInstalled(req.payload)` is true, do not start the polling waiter. Register `runAfterCommit(req, key, callback)` instead, where `key` is unique per batcher and entry (`payload-revalidate:<batcher sequence>:<entry sequence>`) and `callback` starts `doFlush(entry)` without awaiting it, so the database commit never waits for the HTTP send. Such an entry is not added to `pendingEntries` and its `waiter` is an already resolved promise, so `flush()` only waits for in-flight sends. Merging further hook calls of the same transaction into the entry is unchanged. Without the plugin, behaviour is exactly as before (polling and the 5000 ms cap). Requests without a transaction are unchanged in both modes.

- [ ] **Step 1: Failing test for `isAfterCommitInstalled`** in `packages/payload-hooks/test/after-commit.test.mjs`

Reuse the file's existing fake-payload helper. Assert `isAfterCommitInstalled(payload) === false` before and `=== true` after `await afterCommitPlugin()({}).onInit(payload)`.

Run: `pnpm -C packages/payload-hooks test` and confirm the new test FAILS (export missing). Implement the function next to `runAfterCommit` (it is `registries.has(payload)`). Run again: PASS.

- [ ] **Step 2: Failing tests in `packages/payload-revalidate/test/hooks.test.mjs`**

Add this helper (imports `afterCommitPlugin` from `@nexload-sdk/payload-hooks`):

```js
async function makeCommitAwarePayload() {
  const payload = {
    config: { localization: false },
    db: {
      findOne: async () => null,
      findGlobal: async () => null,
      commitTransaction: async () => {},
      rollbackTransaction: async () => {},
    },
  };

  await afterCommitPlugin()({}).onInit(payload);

  return payload;
}
```

Each test builds `createTestLogger()`, `createTestRevalidator({ logger })`, hooks for `"products"` with `tags: ({ doc }) => ["p:" + doc.slug]`, and calls `afterChange[0]({ doc: { id: 1, slug: "a" }, previousDoc: {}, operation: "create", req, collection: { slug: "products" } })` with `req = makeReq({ transactionID: "tx-1", payload })`.

1. `with afterCommitPlugin the batch is sent on commit`: after the hook and a 50 ms wait `calls.length === 0`; after `await payload.db.commitTransaction("tx-1")` and `await revalidator.flush()`, `calls` deep-equals `[{ tags: ["p:a"], paths: [] }]`.
2. `with afterCommitPlugin a rollback sends nothing and does not block flush`: after `await payload.db.rollbackTransaction("tx-1")`, `await revalidator.flush()` returns in under 500 ms, `calls.length === 0`, and no captured log entry has `event === "revalidate.batch.dropped"`.
3. `with afterCommitPlugin a transaction longer than the wait cap still sends`: wait 5200 ms before the commit, then flush; `calls.length === 1` and no `revalidate.batch.dropped` entry. (The file already has a ~5 s test; this duration is accepted.)
4. `with afterCommitPlugin two hooks in one transaction send one merged batch`: two hook calls with slugs `"a"` and `"b"` on the same `req`, one commit, `calls` deep-equals `[{ tags: ["p:a", "p:b"], paths: [] }]`.
Run: `pnpm -C packages/payload-revalidate test`. Expected: tests 1 to 4 FAIL (1 and 4 because nothing clears `req.transactionID`, so the poller never flushes).

- [ ] **Step 3: Implement the behaviour described above in `batch.ts`**

- [ ] **Step 4: Run all revalidate suites**

Run: `pnpm -C packages/payload-revalidate test && pnpm -C packages/payload-revalidate test:sqlite`
Expected: PASS, including every pre-existing polling test (they use a payload without the plugin).
If `PAYLOAD_REVALIDATE_POSTGRES_URL` is set in your environment also run `test:postgres`; if it is not set, say in your report that the Postgres suite was not run.

- [ ] **Step 5: Docs**

`packages/payload-revalidate/README.md`: add a section "Exact commit timing with `afterCommitPlugin`" (install `afterCommitPlugin()` from `@nexload-sdk/payload-hooks`, or use `nexloadPreset()` after Task 6; then batches are sent exactly on commit, never after a rollback, and the 5-second cap does not apply). Reword the existing "5-second transaction wait cap" limitation and the `revalidate.batch.dropped` log row so they say "only without `afterCommitPlugin`". `packages/payload-hooks/README.md`: document `isAfterCommitInstalled`. Mirror both in `docs/packages/PAYLOAD-SUITE.md`.

- [ ] **Step 6: Lint, enola, commit**

Run `pnpm -C packages/payload-hooks lint && pnpm -C packages/payload-revalidate lint`, `enola --generate && enola check`. `payload-revalidate -> payload-hooks` is a new, intended dependency edge; report it, do not treat it as a regression.

```bash
git add packages/payload-hooks/src/after-commit.ts packages/payload-hooks/test/after-commit.test.mjs packages/payload-hooks/README.md packages/payload-revalidate/package.json packages/payload-revalidate/src/batch.ts packages/payload-revalidate/test/hooks.test.mjs packages/payload-revalidate/README.md docs/packages/PAYLOAD-SUITE.md pnpm-lock.yaml .changeset/payload-hooks-is-after-commit-installed.md .changeset/payload-revalidate-after-commit.md
git commit -m "feat(payload-revalidate): send batches exactly on commit when afterCommitPlugin is installed"
```

---

### Task 5: Write audit entries after commit (F6)

**Files:**
- Modify: `packages/payload-hooks/src/audit-plugin.ts`
- Modify: `packages/payload-hooks/test/audit-plugin.test.mjs`
- Modify: `packages/payload-hooks/README.md`, `docs/packages/PAYLOAD-SUITE.md`
- Create: `.changeset/payload-hooks-audit-after-commit.md` (`patch`)

**Interfaces:**
- Consumes: `isAfterCommitInstalled(payload)` and `runAfterCommit(req, key, fn)` from Task 4 (same package, import from `./after-commit`).
- Produces: no API change. `afterChange` and `afterDelete` audit entries are emitted through `runAfterCommit` when `req.payload` exists and the plugin is installed for it; otherwise they are emitted immediately as today. `afterOperation` entries (auth, read) stay immediate.

- [ ] **Step 1: Failing tests** in `audit-plugin.test.mjs`

Use the file's `setup()` and `args()` helpers. Build a commit-aware fake payload exactly like `makeCommitAwarePayload` in Task 4 (without `config`), and pass `req: { payload, transactionID: "tx-1", user: { id: 7 } }`.

1. `with afterCommitPlugin a change entry is written only after commit`: call the collection's `afterChange` hook with `operation: "create"`, `doc: { id: 1 }`; `entries.length === 0`; after `await payload.db.commitTransaction("tx-1")`, `entries.length === 1` and `entries[0].event === "payload.document.created"` and `entries[0].userId === 7`.
2. `with afterCommitPlugin a rolled back change writes no entry`: after `rollbackTransaction("tx-1")`, `entries.length === 0`.
3. `with afterCommitPlugin two changes of one document in one transaction write two entries`: two hook calls, one commit, `entries.length === 2`.
4. `with afterCommitPlugin and no transaction the entry is still written`: `req` without `transactionID`; after `await new Promise((resolve) => setImmediate(resolve))`, `entries.length === 1`.
5. Same as 1 and 2 for `afterDelete` with event `payload.document.deleted`.

Run: `pnpm -C packages/payload-hooks test`. Expected: tests 1, 2 and 5 FAIL.

- [ ] **Step 2: Implement**

Add one private function `emit(req: unknown, write: () => void): void` in `audit-plugin.ts`. It calls `runAfterCommit` with a key from a module-level counter (`nexload-audit:<n>`, so entries never replace each other) when the plugin is installed for `req.payload`, and calls `write()` directly otherwise. Use it in `createAfterChangeHook` and `createAfterDeleteHook`. Keep the existing `try/catch` so auditing can never break a Payload operation, and keep the hooks synchronous in what they return.

- [ ] **Step 3: Run all hook suites**

Run: `pnpm -C packages/payload-hooks test && pnpm -C packages/payload-hooks test:integration`
Expected: PASS.

- [ ] **Step 4: Docs, lint, enola, commit**

README: in the `auditPlugin` section state that with `afterCommitPlugin()` installed, change and delete entries are written after the transaction commits and are not written for a rolled back write.

```bash
git add packages/payload-hooks/src/audit-plugin.ts packages/payload-hooks/test/audit-plugin.test.mjs packages/payload-hooks/README.md docs/packages/PAYLOAD-SUITE.md .changeset/payload-hooks-audit-after-commit.md
git commit -m "fix(payload-hooks): write audit entries after the transaction commits"
```

---

### Task 6: Install `afterCommitPlugin` from the preset and declare its peers (F5, F7)

**Files:**
- Modify: `packages/payload-preset/src/index.ts`
- Modify: `packages/payload-preset/package.json`
- Modify: `packages/payload-preset/test/preset.test.mjs`
- Modify: `packages/payload-preset/README.md`, `docs/packages/PAYLOAD-SUITE.md`
- Create: `.changeset/payload-preset-after-commit.md` (`minor`)

**Interfaces:**
- Produces: `NexloadPresetOptions.afterCommit?: boolean` (default enabled). Plugin order returned by `nexloadPreset()`: `persianPlugin`, `payloadLoggerPlugin`, `afterCommitPlugin`, `payloadFieldsPlugin`, `auditPlugin`.

- [ ] **Step 1: Failing tests** in `preset.test.mjs` (follow the file's existing way of counting and identifying plugins)

1. `nexloadPreset() returns five plugins by default`.
2. `afterCommit: false leaves the after-commit plugin out` (four plugins).
3. `the default preset installs after-commit on init`: apply every returned plugin in order to `{ collections: [] }`, call the resulting `onInit` with a fake payload `{ db: { commitTransaction: async () => {}, rollbackTransaction: async () => {} } }`, then assert `isAfterCommitInstalled(payload) === true` (import from `@nexload-sdk/payload-hooks`).

Run: `pnpm -C packages/payload-preset test`. Expected: FAIL.

- [ ] **Step 2: Implement** the option in `src/index.ts` (`if (options.afterCommit !== false) plugins.push(afterCommitPlugin());` at the position given above).

- [ ] **Step 3: Declare the peers the preset already needs**

In `packages/payload-preset/package.json` add to `peerDependencies`, with the same ranges as `packages/payload-fields/package.json`: `"@payloadcms/ui": ">=3.85.0 <4.0.0"`, `"react": "^19.0.1 || ^19.1.2 || ^19.2.1"`, `"react-dom": "^19.0.1 || ^19.1.2 || ^19.2.1"`. Add the same three to `devDependencies` with the versions `payload-fields` uses. Run `pnpm install`.

- [ ] **Step 4: Run**

Run: `pnpm -C packages/payload-preset test && pnpm -C packages/payload-preset test:sqlite`
Expected: PASS.

- [ ] **Step 5: Docs, lint, enola, commit**

README: add the `afterCommit` option to the options table and state what it enables (exact revalidation timing, audit after commit, `runAfterCommit` in app code).

```bash
git add packages/payload-preset/src/index.ts packages/payload-preset/package.json packages/payload-preset/test/preset.test.mjs packages/payload-preset/README.md docs/packages/PAYLOAD-SUITE.md pnpm-lock.yaml .changeset/payload-preset-after-commit.md
git commit -m "feat(payload-preset): install afterCommitPlugin by default and declare admin peers"
```

---

### Task 7: Package metadata (F7)

**Files:**
- Create: `LICENSE` (repository root)
- Modify: `package.json` of `packages/payload-fields`, `packages/payload-hooks`, `packages/payload-preset`, `packages/payload-revalidate`, `packages/seo`
- Modify: `package.json` of `packages/healthcheck/{bun,next,node,otel,payload,prometheus}`
- Create: `.changeset/package-metadata.md` (`patch` for the five packages that gain `license` and the six healthcheck adapters)

- [ ] **Step 1: Root license.** Create `LICENSE` with the standard MIT text. Copyright line: `Copyright (c) 2025-2026 S. MohammadMahdi Zamanian` (the `author.name` in `packages/logger/package.json`). If any existing package states a licence other than MIT, stop and report instead of guessing.

- [ ] **Step 2: Manifest fields.** In the five manifests add `"license": "MIT"` and a `repository` block copied from `packages/logger/package.json` with `directory` set to the package's own path.

- [ ] **Step 3: Healthcheck ranges.** In the six adapter manifests change `"@nexload-sdk/healthcheck": "workspace:*"` to `"workspace:^"`, and in `packages/healthcheck/next` also `"@nexload-sdk/healthcheck-prometheus": "workspace:^"`. Run `pnpm install`.

- [ ] **Step 4: Verify with a pack.**

Run from the repository root:

```bash
mkdir -p /tmp/nexload-pack && for d in packages/*/ packages/healthcheck/*/; do [ -f "${d}package.json" ] && (cd "$d" && pnpm pack --pack-destination /tmp/nexload-pack >/dev/null); done; ls /tmp/nexload-pack | wc -l
```

Expected: `17`. Unpack `nexload-sdk-healthcheck-next-*.tgz` and confirm `package/package.json` has `"@nexload-sdk/healthcheck": "^5.0.0"`; unpack `nexload-sdk-seo-*.tgz` and confirm `"license": "MIT"`. Delete `/tmp/nexload-pack` afterwards.

- [ ] **Step 5: Build, commit**

Run: `pnpm build`. Expected: all tasks successful.

```bash
git add LICENSE packages/payload-fields/package.json packages/payload-hooks/package.json packages/payload-preset/package.json packages/payload-revalidate/package.json packages/seo/package.json packages/healthcheck/bun/package.json packages/healthcheck/next/package.json packages/healthcheck/node/package.json packages/healthcheck/otel/package.json packages/healthcheck/payload/package.json packages/healthcheck/prometheus/package.json pnpm-lock.yaml .changeset/package-metadata.md
git commit -m "chore(release): add license metadata and caret ranges for healthcheck adapters"
```

---

### Task 8: Cross-package composition test (F8)

**Files:**
- Create: `packages/payload-preset/test/integration/composition.sqlite.test.mjs`
- Modify: `packages/payload-preset/package.json` (devDependencies: `@nexload-sdk/seo` and `@nexload-sdk/payload-revalidate` as `workspace:^`, `@payloadcms/plugin-seo` and `@payloadcms/plugin-redirects` with the versions used in `packages/seo/package.json`; then `pnpm install`)

**Interfaces:**
- Consumes: everything from Tasks 1 to 6. The existing `test:sqlite` script (`node --test 'test/integration/*.test.mjs'`) picks the new file up; no script change.

- [ ] **Step 1: Write the test.** Use `packages/payload-preset/test/integration/sqlite.test.mjs` for the temp-directory, `getPayload` and teardown pattern. The config below was run by hand during the audit and works:

```js
const { revalidator, calls } = createTestRevalidator();
const committed = [];
const revalidateHooks = revalidator.hooks("posts", {
  tags: ({ doc }) => ["posts", `post:${doc.id}`],
  paths: ({ doc }) => [`/posts/${doc.slug}`],
});
const posts = {
  slug: "posts",
  access: { read: () => true },
  versions: { drafts: true },
  fields: [
    { name: "title", type: "text" },
    ...slugField(),
    moneyField({ name: "price", currency: "IRT" }),
    jalaliDateField({ name: "eventAt" }),
    searchKeyField({ name: "searchKey", sources: ["title"] }),
  ],
  hooks: {
    afterChange: [
      ...revalidateHooks.afterChange,
      ({ doc, req }) => {
        runAfterCommit(req, `probe:${doc.id}`, () => { committed.push(doc.id); });

        return doc;
      },
    ],
    afterDelete: revalidateHooks.afterDelete,
  },
};
const config = await buildConfig({
  secret: "composition-secret-0000000000000000000000",
  db: sqliteAdapter({ client: { url: `file:${path.join(directory, "db.sqlite")}` }, transactionOptions: {} }),
  collections: [posts, { slug: "users", auth: true, fields: [] }],
  plugins: [
    ...nexloadPreset({ audit: { logger: auditCapture.logger } }),
    redirectsPlugin({ collections: ["posts"] }),
    nexloadSeo({
      siteUrl: "https://shop.example",
      settingsAccess: { update: () => true },
      collections: { posts: { path: (doc) => `/posts/${doc.slug}`, freshness: ["title"] } },
      redirects: true,
    }),
  ],
});
```

`auditCapture` is `createTestLogger()` from `@nexload-sdk/logger/testing`. Imports: `slugField`, `moneyField`, `jalaliDateField`, `searchKeyField` from `@nexload-sdk/payload-fields`; `runAfterCommit` from `@nexload-sdk/payload-hooks`; `createTestRevalidator` from `@nexload-sdk/payload-revalidate/testing`; `nexloadSeo` from `@nexload-sdk/seo/payload`; `nexloadPreset` from `../../dist/index.js`.

Steps and assertions inside one `test("preset, after-commit, seo, revalidate and fields compose on SQLite", ...)`:

1. `config.i18n.fallbackLanguage === "fa"` and `config.admin.timezones.defaultTimezone === "Asia/Tehran"`.
2. `created = await payload.create({ collection: "posts", data: { title: "کتاب خوب", price: "۱۲٬۰۰۰", _status: "published" } })`: `created.slug === "کتاب-خوب"`, `created.price === 12000`, `created.searchKey === "کتاب خوب"`, `typeof created.publishedAt === "string"`.
3. `updated = await payload.update({ collection: "posts", id: created.id, data: { title: "کتاب بهتر", _status: "published" } })`: `updated.slug === "کتاب-بهتر"`, `updated.contentUpdatedAt !== created.contentUpdatedAt`.
4. `(await payload.find({ collection: "redirects" })).docs.map((doc) => doc.from)` deep-equals `["/posts/کتاب-خوب"]`.
5. `await payload.delete({ collection: "posts", id: created.id }); await revalidator.flush();` then `calls.length === 3`, `calls[1].paths` deep-equals `[{ path: "/posts/%DA%A9%D8%AA%D8%A7%D8%A8-%D8%A8%D9%87%D8%AA%D8%B1" }, { path: "/posts/%DA%A9%D8%AA%D8%A7%D8%A8-%D8%AE%D9%88%D8%A8" }]`, every call has `tags` deep-equal to `["posts", `post:${created.id}`]`.
6. `committed` deep-equals `[created.id, created.id]`.
7. `auditCapture.entries.map((entry) => entry.event)` contains, in order, `payload.document.created` (posts), `payload.document.created` (redirects), `payload.document.updated`, `payload.document.deleted`.
8. Failed write case: `await assert.rejects(payload.create({ collection: "posts", data: { title: "x", price: "not-a-number", _status: "published" } }))`, then `await revalidator.flush()`; `calls.length` is still `3` and no new audit entry with `collection: "posts"` was added.

If an assertion fails, the default is that a package has a real integration bug: stop, report the observed value, and do not edit the assertion to match. Step 2's `slug` value comes from `slugField()` auto-generation from `title`; if `slugField()` in this version needs an explicit source option to do that, set the option, not the expectation.

- [ ] **Step 2: Run**

Run: `pnpm build && pnpm -C packages/payload-preset test:sqlite`
Expected: PASS.

- [ ] **Step 3: Commit**

```bash
git add packages/payload-preset/test/integration/composition.sqlite.test.mjs packages/payload-preset/package.json pnpm-lock.yaml
git commit -m "test(payload-preset): cover the composed plugin stack on SQLite"
```

---

### Task 9: Make CI run every suite (F4)

**Files:**
- Modify: `.github/workflows/test.yml`
- Modify: `docs/workflows/BUILD-AND-RELEASE.md` (state which suites CI runs)

- [ ] **Step 1: Edit the `unit` job.** Directly after the "Lint packages" step add:

```yaml
      - name: Test all packages
        run: pnpm test
```

Remove the per-package steps that only repeat a plain `test` script (`Test payload-schema`, `Test payload-operations`, `Test logger`, `Test payload-hooks`, `Test payload-fields`, `Test payload-preset`, `Test payload-revalidate`). Keep every `test:types`, `test:sqlite` and `test:integration` step. Add:

```yaml
      - name: Test persian in a non-Tehran time zone
        run: pnpm -C packages/persian test:tz

      - name: Test payload-fields in a non-Tehran time zone
        run: pnpm -C packages/payload-fields test:tz

      - name: Test seo integration
        run: pnpm -C packages/seo test:integration
```

- [ ] **Step 2: Edit the `postgres` job.** Add `SEO_POSTGRES_URL: postgres://postgres:postgres@127.0.0.1:5432/postgres` to `env`, add `--filter=@nexload-sdk/seo...` to the build command, and add:

```yaml
      - name: Test seo Postgres integration
        run: pnpm -C packages/seo test:integration
```

- [ ] **Step 3: Prove locally what CI will run.**

Run: `pnpm build && pnpm lint && pnpm test && pnpm -C packages/persian test:tz && pnpm -C packages/payload-fields test:tz && pnpm -C packages/seo test:integration`
Expected: every command exits `0`. `seo test:integration` builds a Next.js fixture and can take several minutes. Read the output; report the test counts.

- [ ] **Step 4: Commit**

```bash
git add .github/workflows/test.yml docs/workflows/BUILD-AND-RELEASE.md
git commit -m "ci: run every package suite, time zone suites and seo integration"
```

---

### Task 10: Final verification and report

- [ ] **Step 1:** From the repository root run `pnpm build`, `pnpm lint`, `pnpm test`. All must exit `0`.
- [ ] **Step 2:** Run every extra suite: `test:types` (`payload-schema`, `payload-operations`, `payload-editor` runs it inside `test`), `test:sqlite` (`payload-schema`, `payload-operations`, `payload-fields`, `payload-preset`, `payload-revalidate`), `test:integration` (`payload-hooks`, `seo`).
- [ ] **Step 3:** Run `enola --generate` and `enola check`. Report the exit code and every finding. A finding that no policy enforced is a report for the owner, not a reason to revert.
- [ ] **Step 4:** Run `git status --short`. Only the owner's untracked files that existed before (`IDEAS-TEMP.md`, `docs/research/**`, `docs/superpowers/plans/2026-12-02-run-after-commit-director-prompt.md`) may remain. `ls .changeset` must show the new files named in tasks 1 to 7 (eight files).
- [ ] **Step 5:** Write the final report: one line per finding F1 to F8 with the commit hash that closed it, the commands run with pass counts, suites that could not run (for example Postgres without a database URL), and the enola result. Do not publish, do not push, do not run `changeset version`.
