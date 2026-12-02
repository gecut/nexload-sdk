# `runAfterCommit` Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.
> Executors with limited context: read the header, "Global Constraints", "Shared Contract" and your own task only. Do one task per run. If a step is impossible as written, stop and report why; do not improvise.

**Goal:** Add `afterCommitPlugin()` and `runAfterCommit(req, key, fn)` to `@nexload-sdk/payload-hooks` so side effects run only after the Payload transaction that produced them commits.

**Architecture:** The plugin's `onInit` wraps `payload.db.commitTransaction`, `rollbackTransaction` and `destroy` once per Payload instance. `runAfterCommit` stores callbacks in a per-instance registry keyed by the resolved transaction id and the caller's `key`. Commit runs them in order (errors logged, never thrown); rollback and failed commits drop them; calls without a transaction run on the next microtask.

**Tech Stack:** TypeScript, `@nexload-sdk/bundler` (esbuild, ESM + CJS), `node --test`, Payload 3.86, `@payloadcms/db-sqlite` and `@payloadcms/db-postgres` 3.86 (tests only), `@nexload-sdk/logger`.

**Spec:** [runAfterCommit design](../specs/2026-12-02-run-after-commit-design.md).

## Global Constraints

- Package: `packages/payload-hooks` (current version `3.0.0`, ESM `dist/index.mjs` + CJS `dist/index.cjs`). New exports come from the root entry `src/index.ts`; no new subpath.
- Peer `payload >=3.85.0 <4.0.0` (unchanged). Runtime dependency only `@nexload-sdk/logger` (unchanged). Test-only devDependencies: `@payloadcms/db-sqlite` `3.86.0`, `@payloadcms/db-postgres` `3.86.0`, `payload` `3.86.0` (pin it, replacing `catalog:`).
- Never use `console.*`. Before writing the log call, read `skills/logger/SKILL.md`. Default logger: lazily created `logger.child({ module: "payload-hooks" })` from `@nexload-sdk/logger`.
- Log event, exactly: `payload-hooks.after_commit.callback_failed` at `error` level with fields `{ event, key, err }`. Never log callback arguments or document data.
- Error message when the plugin is missing, exactly: `[payload-hooks] runAfterCommit requires afterCommitPlugin()`.
- Edit `src/`, never `dist/`. Code, comments, docs and commits in English.
- Executors do not commit; the director commits each task with the given message plus `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`.

## Shared Contract

```ts
// packages/payload-hooks/src/after-commit.ts
import type { Logger } from "@nexload-sdk/logger";
import type { Plugin, PayloadRequest } from "payload";

export type AfterCommitCallback = () => void | Promise<void>;
export type AfterCommitPluginOptions = { logger?: Pick<Logger, "error"> };

export function afterCommitPlugin(options?: AfterCommitPluginOptions): Plugin;
export function runAfterCommit(req: PayloadRequest, key: string, fn: AfterCommitCallback): void;
```

Behavior (from the spec, binding for every task):

| Situation | Behavior |
|---|---|
| Plugin not installed on `req.payload` | `runAfterCommit` throws `Error("[payload-hooks] runAfterCommit requires afterCommitPlugin()")` synchronously |
| `req.transactionID` falsy (no transaction) | `fn` runs on the next microtask via the safe runner |
| `req.transactionID` is a value or a `Promise` resolving to a truthy id | `fn` stored under that id and `key`; a later call with the same id and `key` replaces it (last wins), keeping the first registration's position |
| `req.transactionID` is a `Promise` resolving to a falsy value | `fn` runs on the next microtask via the safe runner |
| `req.transactionID` is a `Promise` that rejects | `fn` is dropped (the transaction never began) |
| Wrapped `commitTransaction(id)` resolves | stored callbacks for `id` are removed from the registry, then awaited one by one in registration order through the safe runner; the commit wrapper resolves after the last one |
| Wrapped `commitTransaction(id)` throws | callbacks for `id` are dropped; the original error is re-thrown |
| Wrapped `rollbackTransaction(id)` | callbacks for `id` are dropped, then the original rollback runs |
| Wrapped `destroy()` | the instance's registry is cleared, then the original destroy runs (only if the adapter has `destroy`) |
| Safe runner | `await fn()` inside `try`; on error log `payload-hooks.after_commit.callback_failed` with `key` and `err`; never rethrow |

Registry: module-level `WeakMap<Payload, { pending: Map<string | number, Map<string, AfterCommitCallback>>; logger: Pick<Logger, "error"> }>`. Installation is idempotent per Payload instance: a second install (two plugin entries, re-init) does not wrap twice.

`afterCommitPlugin` returns `(config) => ({ ...config, onInit: async (payload) => { install(payload, logger); await config.onInit?.(payload); } })` — install first so writes made inside the consumer's `onInit` are covered.

## Review Focus

1. `req.transactionID` is a `Promise` (Payload sets it lazily): the callback must still wait for commit. Test: Task 1, "promise transaction id waits for commit".
2. The plugin listed twice, or `onInit` run twice: commit must not run a callback twice. Test: Task 1, "installs once per payload instance".
3. A consumer's own `onInit` must still run, after installation. Test: Task 1, "preserves the consumer onInit".
4. A callback that calls `runAfterCommit` again while being flushed (transaction already gone) must run, not vanish. Test: Task 1, "nested registration during flush runs".
5. Two Payload instances in one process must not share pending callbacks. Test: Task 1, "isolates payload instances".

---

### Task 1: Core plugin and `runAfterCommit` (unit, fake adapter)

**Files:**
- Create: `packages/payload-hooks/src/after-commit.ts`
- Modify: `packages/payload-hooks/src/index.ts` (add `export * from "./after-commit";`)
- Test: `packages/payload-hooks/test/after-commit.test.mjs`

**Interfaces:**
- Produces: everything in "Shared Contract".

- [ ] **Step 1: Write the failing tests** in `test/after-commit.test.mjs` (import from `../dist/index.mjs`, use `createTestLogger` from `@nexload-sdk/logger/testing` as `test/audit-plugin.test.mjs` does). Use a fake Payload built per test:

```js
function fakePayload() {
  const calls = [];
  const db = {
    commitTransaction: async (id) => { calls.push(["commit", await id]); },
    rollbackTransaction: async (id) => { calls.push(["rollback", await id]); },
    destroy: async () => { calls.push(["destroy"]); },
  };
  return { payload: { db }, calls };
}
async function init(payload, options) {
  const config = afterCommitPlugin(options)({});
  await config.onInit(payload);
}
const tick = () => new Promise((resolve) => setImmediate(resolve));
```

Tests and their assertions:
  - `"runs callbacks after commit in registration order"`: register keys `a`, `b` on `req = { payload, transactionID: "tx1" }`; before commit `ran` is `[]`; after `await payload.db.commitTransaction("tx1")` `ran` deep-equals `["a", "b"]` and `calls` contains `["commit", "tx1"]`.
  - `"drops callbacks on rollback"`: register, `await payload.db.rollbackTransaction("tx1")`, then commit `tx1` → `ran` is `[]`.
  - `"same key in one transaction: last wins, first position kept"`: register `a` (pushes `"a1"`), `b`, `a` again (pushes `"a2"`); commit → `ran` deep-equals `["a2", "b"]`.
  - `"same key in different transactions runs for each"`: `a` on `tx1` and `tx2`; commit both → `ran.length === 2`.
  - `"no transaction runs on the next microtask"`: `req.transactionID` `undefined`; synchronously after the call `ran` is `[]`; after `await tick()` `ran` deep-equals `["a"]`.
  - `"promise transaction id waits for commit"`: `req.transactionID = Promise.resolve("tx1")`; after `await tick()` `ran` is `[]`; after commit `["a"]`.
  - `"promise resolving to null runs immediately"`: `Promise.resolve(null)` → after `await tick()` `["a"]`.
  - `"rejected transaction promise drops the callback"`: `Promise.reject(new Error("x"))` (attach a no-op catch in the test to avoid unhandled rejection noise) → after `await tick()` and a commit of any id, `ran` is `[]`.
  - `"commit failure drops callbacks and rethrows"`: make the fake commit throw `new Error("commit failed")` before init; register; `await assert.rejects(payload.db.commitTransaction("tx1"), /commit failed/)`; `ran` is `[]` and stays `[]` after `await tick()`.
  - `"failing callback is logged and others still run"`: callbacks `a` throws `new Error("boom")`, `b` pushes; commit resolves; `ran` deep-equals `["b"]`; the test logger has exactly one record with `event === "payload-hooks.after_commit.callback_failed"` and `key === "a"`.
  - `"throws when the plugin is not installed"`: `assert.throws(() => runAfterCommit({ payload: { db: {} }, transactionID: "tx1" }, "a", () => {}), { message: "[payload-hooks] runAfterCommit requires afterCommitPlugin()" })`.
  - `"installs once per payload instance"`: call `init` twice on the same payload; register `a`; commit → `ran` deep-equals `["a"]` (not twice) and `calls.filter(([c]) => c === "commit").length === 1`.
  - `"preserves the consumer onInit"`: `afterCommitPlugin()({ onInit: async (p) => { runAfterCommit({ payload: p, transactionID: "tx1" }, "seed", ...) } })` then `onInit(payload)` does not throw and commit `tx1` runs `seed`.
  - `"nested registration during flush runs"`: callback `a` calls `runAfterCommit({ payload, transactionID: undefined }, "b", push("b"))`; commit; `await tick()`; `ran` deep-equals `["a", "b"]`.
  - `"isolates payload instances"`: two fake payloads, same id `tx1`, register on the first only; commit `tx1` on the second → nothing ran; commit on the first → ran.
  - `"destroy clears pending callbacks"`: register, `await payload.db.destroy()`, commit → `ran` is `[]`; `calls` contains `["destroy"]`.
- [ ] **Step 2:** `pnpm -C packages/payload-hooks test` → new tests FAIL (exports missing).
- [ ] **Step 3: Implement** `src/after-commit.ts` per "Shared Contract". Resolve ids with `const key = await id` inside the wrappers. For a `Promise` transaction id in `runAfterCommit`, attach `.then(store, drop)` immediately (synchronously inside the call) so it settles before the commit wrapper's own `await id`. Remove a transaction's entry from `pending` before awaiting the original commit. Insertion order of a `Map` gives "first position kept" when you `set` an existing key.
- [ ] **Step 4:** `pnpm -C packages/payload-hooks test` → all tests PASS (old audit tests too). `pnpm -C packages/payload-hooks lint` → clean.
- [ ] **Step 5:** Commit message: `feat(payload-hooks): add afterCommitPlugin and runAfterCommit`.

### Task 2: Real Payload integration (SQLite, PostgreSQL behind an env URL)

**Files:**
- Modify: `packages/payload-hooks/package.json` (devDependencies from Global Constraints; scripts `"test": "pnpm build && node --test test/*.test.mjs"` stays; add `"test:integration": "pnpm build && node --test test/integration/*.test.mjs"`), `pnpm-lock.yaml` (via `pnpm install` from the repo root only)
- Create: `packages/payload-hooks/test/integration/fixture.mjs`, `packages/payload-hooks/test/integration/sqlite.test.mjs`, `packages/payload-hooks/test/integration/postgres.test.mjs`

**Interfaces:**
- Consumes: `afterCommitPlugin`, `runAfterCommit` from `../../dist/index.mjs`.

- [ ] **Step 1:** Add devDependencies and run `pnpm install` from the repo root.
- [ ] **Step 2: Write `fixture.mjs`** exporting `createAfterCommitConfig({ db, logger, failAfterRegister = false })` that returns `buildConfig({ secret: "x".repeat(32), db, collections: [orders], plugins: [afterCommitPlugin({ logger })] })` plus a shared `ran` array. Collection `orders`: fields `title` (text), `status` (text). Hooks: `afterChange: [({ doc, req }) => runAfterCommit(req, \`order:${doc.id}\`, () => { ran.push(\`${doc.id}:${doc.status}\`); })]`, then, when `failAfterRegister` is true, a second `afterChange` hook that throws `new Error("later hook failed")` if `doc.status === "fail"`. Model DB setup and temp-dir cleanup on `packages/payload-revalidate/test/integration/sqlite.test.mjs`.
- [ ] **Step 3: Write `sqlite.test.mjs`** (SQLite with `transactionOptions: {}`), sequential `t.test` cases:
  - `"runs after a committed create"`: `create` order status `new` → `ran` deep-equals `["<id>:new"]` once the call resolves.
  - `"skips a rolled-back update"`: fixture with `failAfterRegister: true`; update status `fail` rejects with `/later hook failed/`; `ran` gains nothing; stored status unchanged.
  - `"dedupes within one transaction"`: inside a custom endpoint-free flow: `const req = await createLocalReq({}, payload)`; `await initTransaction(req)`; two `payload.update` calls on the same order with `req` (statuses `a` then `b`); `await commitTransaction(req)` → `ran` gains exactly one entry `"<id>:b"`. (`createLocalReq`, `initTransaction`, `commitTransaction` are exported by `payload`.)
  - `"rollback of a shared transaction drops all"`: same setup, then `await killTransaction(req)` → `ran` gains nothing.
  - `"runs immediately without transactions"`: a second Payload instance on SQLite WITHOUT `transactionOptions`; `create` → after `await new Promise((r) => setImmediate(r))` `ran` gains one entry.
- [ ] **Step 4: Write `postgres.test.mjs`** gated with `{ skip: !process.env.PAYLOAD_HOOKS_POSTGRES_URL }` using `postgresAdapter({ pool: { connectionString } })` and a fresh `schemaName`; cases: committed create runs, rolled-back update skipped.
- [ ] **Step 5:** `pnpm -C packages/payload-hooks test:integration` → SQLite PASS, Postgres SKIP. If a local PostgreSQL is reachable, also run with `PAYLOAD_HOOKS_POSTGRES_URL=postgres://…` → PASS.
- [ ] **Step 6:** Commit message: `test(payload-hooks): verify runAfterCommit against real Payload transactions`.

### Task 3: Documentation and release note

**Files:**
- Modify: `packages/payload-hooks/README.md` (new "Run side effects after commit" section under Usage; API entries under "Root entry"; "Caveats" bullets), `docs/packages/PAYLOAD-SUITE.md` (section E: mention `afterCommitPlugin` / `runAfterCommit`), `apps/docs/src/content/docs/packages/payload-hooks/guides.mdx` and `api.mdx` (same content, mirroring the existing page structure)
- Create: `.changeset/payload-hooks-after-commit.md`
- Regenerate: `apps/docs/public/**`, `apps/docs/src/generated/api-catalog.json` via the generators

- [ ] **Step 1: README content** (describe only implemented behavior): install the plugin once; `runAfterCommit(req, key, fn)` example with an SMS enqueue; the behavior table from "Shared Contract" in prose; keep callbacks short (enqueue, do not send); "Caveats" must state, verbatim in meaning: (a) callbacks live in memory: a crash between commit and the callback loses it (not durable; use an outbox for guaranteed delivery); (b) Payload's Drizzle adapters (3.86) swallow a failed `COMMIT`, so in that rare case callbacks still run; (c) `key` dedupes only within one transaction; (d) the commit call waits for callbacks, so slow callbacks slow the save.
- [ ] **Step 2: Changeset** `.changeset/payload-hooks-after-commit.md`:

```md
---
"@nexload-sdk/payload-hooks": minor
---

Add `afterCommitPlugin()` and `runAfterCommit(req, key, fn)` to run side effects only after the Payload transaction commits.
```

- [ ] **Step 3:** `pnpm -C apps/docs content:api:write` and `pnpm -C apps/docs content:llms:write`.
- [ ] **Step 4: Verify** (foreground): `pnpm build`, `pnpm lint`, `pnpm test` from the repo root; `pnpm -C apps/docs test`; `pnpm -C apps/docs content:api`; `pnpm -C apps/docs content:llms`; `pnpm -C apps/docs build`. All pass.
- [ ] **Step 5:** Commit message: `docs(payload-hooks): document runAfterCommit and its guarantees`.

## Director gate (after Task 3)

`enola --generate` then `enola check`; review the whole diff (`codex review --base <commit before Task 1>`); report unenforced enola findings to the owner.
