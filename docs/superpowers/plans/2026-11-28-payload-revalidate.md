# Payload Revalidate Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Ship `@nexload-sdk/payload-revalidate` (Payload hooks that batch per transaction and POST signed cache-invalidation requests; a Next.js route handler that verifies them and calls `revalidateTag` / `revalidatePath`), plus the companion Persian search helpers in `@nexload-sdk/persian` and `@nexload-sdk/payload-fields`.

**Architecture:** Pure wire-format module shared by sender and receiver. The sender resolves public snapshots per hook call, collects targets in a per-request batch, waits until Payload clears `req.transactionID`, then dedupes, chunks and POSTs with timeout and retries. The receiver is a dependency-injected core (`createHandler`) wrapped by `createRevalidateHandler`, which binds `next/cache`.

**Tech Stack:** TypeScript 5.9, Payload 3.86 (peer `>=3.85.0 <4.0.0`), Next.js 16.2.12 (optional peer `>=16.0.0 <17`), `@nexload-sdk/logger`, `@nexload-sdk/bundler` (esbuild, ESM + CJS), `node:test`, `node:crypto`, `node:http`, `@payloadcms/db-sqlite` / `@payloadcms/db-postgres` 3.86.0 for integration tests.

**Spec:** `docs/superpowers/specs/2026-11-26-payload-revalidate-design.md` — read it before every phase. When this plan and the spec disagree, the spec wins; report the disagreement.

## How each phase is verified (for the executor)

Every phase ends with a **Phase gate**: a list of commands. The phase is done only when every command exits `0` and the listed output is present. Paste the last 20 lines of each command into your final report. Do not mark a phase done from memory.

Work on `main`. Do not create branches. Commit once per task with the message given. Do not edit `dist/`, `CHANGELOG.md` or any `version` field unless a task says so. Do not touch files outside the task's **Files** list, except `pnpm-lock.yaml` (changed by `pnpm install`).

## Global Constraints

- Package name `@nexload-sdk/payload-revalidate`, directory `packages/payload-revalidate`, initial `"version": "0.0.0"`.
- Exports: `.` (Node / Payload sender + wire helpers), `./next` (Next.js receiver), `./testing` (test revalidator). ESM + CJS: `createBundler()` default `isCJS = true`, so outputs are `dist/**/*.mjs` and `dist/**/*.cjs`.
- Peers: `payload` `">=3.85.0 <4.0.0"` (required), `next` `">=16.0.0 <17"` (optional, `peerDependenciesMeta.next.optional = true`). Dependency: `@nexload-sdk/logger` `"workspace:^"`.
- The root entry (`src/index.ts` and everything it imports) must never import `next` or `next/*`. Only `src/next/index.ts` imports `next/cache`.
- No runtime imports from `payload` in the root entry; use `import type` only. Payload utilities used by tests are imported in tests only.
- Logging only through `@nexload-sdk/logger`. No `console.*` anywhere in `src/`.
- Logger child bindings: `{ module: "payload-revalidate" }`. Event names (exact): `revalidate.batch.flushed`, `revalidate.request.sent`, `revalidate.request.retried`, `revalidate.request.failed`, `revalidate.batch.dropped`, `revalidate.request.rejected`, `revalidate.request.handled`. Field names: `collection`, `global`, `id`, `tagCount`, `pathCount`, `attempt`, `durationMs`, `outcome`, errors under `err`.
- Defaults: endpoint `"/api/revalidate"`, `timeoutMs` `3000`, `retries` `2` (3 attempts max), transaction wait cap `5000` ms, max targets per request `50`, max body `8192` bytes UTF-8, timestamp window `±60` s.
- Headers (exact, lowercase): `content-type: application/json`, `x-revalidate-timestamp`, `x-revalidate-signature`, `x-trace-id` (from `traceHeaders()`).
- Signature: base64url (no padding) HMAC-SHA256 over the UTF-8 string `` `${timestamp}.${rawBody}` ``. Timestamp is unix seconds as a decimal string.
- Wire body: `{ "tags"?: string[], "paths"?: { "path": string, "type"?: "layout" | "page" }[] }`. Paths percent-encoded; tags raw UTF-8.
- Retryable: network error, timeout (abort), HTTP `408`, `429`, `5xx`. Non-retryable: every other non-2xx, including `400`, `401`, `413`.
- Tests: `node --test` against built `dist/`, Node 22 compatible (CI uses Node 22). No `--experimental-*` flags, no module mocking.
- Lint must pass with the repo config (`@nexload-sdk/eslint-config`).

## Decisions this plan fixes (the spec left them to the builder)

- **Safe tag pattern:** `/^[\p{L}\p{M}\p{N}_\-.:/]{1,256}$/u`.
- **Safe path pattern (after encoding):** starts with `/`, length 1–1024, matches `/^\/[A-Za-z0-9\-._~%!$&'()*+,;=:@/]*$/`.
- **Path encoding on the sender:** `encodeURI(decodeURI(path))`. If `decodeURI` throws, or the result fails the safe path pattern, the target is dropped and a `warn` log is written (event `revalidate.request.rejected` is receiver-only; use message `"invalid revalidate target dropped"` with `outcome: "dropped"`). Invalid tags are dropped the same way. Hooks never throw for bad targets; `send()` throws `TypeError` for them.
- **Backoff:** attempt `n` (1-based retry) waits `200 * 2 ** (n - 1)` ms plus random jitter `0–100` ms.
- **Locales:** `const loc = req.payload.config.localization`. If `loc` is falsy: `locale = null`, `locales = []`. Else `locales = loc.localeCodes`, `locale = req.locale ?? loc.defaultLocale`.
- **Internal layout:** see File Structure. `src/next/handler.ts` is built as its own entry so tests can drive the receiver core with fake `revalidateTag` / `revalidatePath`; it is not listed in `exports`.
- **Fixtures:** the package has its own SQLite/Postgres fixture in `test/fixtures/config.mjs`; it does not import `payload-schema` fixtures. Postgres tests run only when `PAYLOAD_REVALIDATE_POSTGRES_URL` is set.
- **Draft/unpublish ambiguity:** runs whenever `previousDoc._status === "published"` and `doc._status === "draft"`, with the default or a custom `isPublic`.
- **Empty receiver batch** (zero tags and zero paths): `400`.

## Review Focus

1. **Missing env vars** — `createRevalidator({ url: undefined })` with `enabled !== false` must throw `TypeError` at creation, not fail silently per save; `createRevalidateHandler({ secret: undefined })` must throw. (Tasks 2.1, 4.1.)
2. **Already-encoded paths** — `/shop/%D9%85%DB%8C%D8%B2` and `/shop/میز` must produce the same wire path, never `%25D9…`. (Task 1.2.)
3. **Web down during a save** — a receiver that refuses connections or hangs must not delay `payload.update()` beyond normal time and must not make it throw. (Task 3.3.)
4. **Publish after a renamed draft** — Payload may pass the latest *draft* as `previousDoc`, so the old public slug can be missed. v1 does not fix this; README must state it under Limitations. (Task 5.1.)
5. **Clock skew / replay** — a signature with a timestamp 61 s old or 61 s in the future is rejected with `401`; a malformed timestamp (`"abc"`, `"1.5"`) is `401`, not a crash. (Task 1.1, 4.1.)

---

## File Structure

```
packages/payload-revalidate/
  package.json, tsconfig.json, esbuild.config.mjs, eslint.config.mjs, README.md
  src/index.ts            public root exports
  src/types.ts            PathTarget, Rules, Ctx, RevalidatorOptions, Revalidator, Targets
  src/wire.ts             constants, sign/verify, target validation + normalization, chunking
  src/sender.ts           createSender: dedupe, chunk, POST, timeout, retries, logs
  src/visibility.ts       defaultIsPublic, resolveSnapshots
  src/batch.ts            createBatcher: per-request batch, transaction waiter, flush, cap
  src/revalidator.ts      createRevalidator + internal createRevalidatorWith(transport)
  src/testing.ts          createTestRevalidator
  src/next/handler.ts     createHandler(options, deps) receiver core
  src/next/index.ts       createRevalidateHandler (binds next/cache)
  test/*.test.mjs         unit + contract tests
  test/fixtures/config.mjs
  test/integration/sqlite.test.mjs, test/integration/postgres.test.mjs
packages/persian/src/text/index.ts (+ search helpers), packages/persian/test/search.test.mjs
packages/payload-fields/src/search/index.ts, packages/payload-fields/test/search-key.test.mjs,
packages/payload-fields/test/integration/search-key*.test.mjs
docs/packages/PAYLOAD-SUITE.md, docs/architecture/PROJECT-KNOWLEDGE-BASE.md,
.github/workflows/test.yml, .changeset/*.md
```

---

## Phase 1 — Package scaffold and wire format

### Task 1.1: Scaffold + signing

**Files:**
- Create: `packages/payload-revalidate/{package.json,tsconfig.json,esbuild.config.mjs,eslint.config.mjs}`, `src/index.ts`, `src/wire.ts`, `test/wire.test.mjs`

**Interfaces — Produces (from `src/wire.ts`, re-exported by `src/index.ts`):**
```ts
export const REVALIDATE_ENDPOINT = "/api/revalidate";
export const MAX_TARGETS = 50;
export const MAX_BODY_BYTES = 8192;
export const TIMESTAMP_WINDOW_SECONDS = 60;
export const TIMESTAMP_HEADER = "x-revalidate-timestamp";
export const SIGNATURE_HEADER = "x-revalidate-signature";
export function signRevalidateRequest(input: { body: string; secret: string; timestamp?: number }): { timestamp: string; signature: string };
export function verifyRevalidateRequest(input: {
  body: string; timestamp: string | null; signature: string | null;
  secret: string | readonly string[]; now?: number; // unix seconds, default Date.now()/1000 floored
}): boolean;
```

`package.json` copies the shape of `packages/payload-hooks/package.json` with: name/description/keywords for revalidation; `exports` for `.`, `./next`, `./testing` (types/import/require/default), `"./package.json"`; scripts `build`, `lint: "eslint src"`, `test: "pnpm build && node --test test/*.test.mjs"`, `test:sqlite: "pnpm build && node --test test/integration/sqlite.test.mjs"`, `test:postgres: "pnpm build && node --test test/integration/postgres.test.mjs"`; `engines.node ">=20.9.0"`; `sideEffects: false`; peers per Global Constraints; devDependencies: bundler, eslint-config, typescript-config, `@types/node`, `eslint`, `typescript` (catalog), `payload` `3.86.0`, `@payloadcms/db-sqlite` `3.86.0`, `@payloadcms/db-postgres` `3.86.0`, `next` `16.2.12`. `esbuild.config.mjs`: `createBundler(["src/index.ts","src/wire.ts","src/visibility.ts","src/next/index.ts","src/next/handler.ts","src/testing.ts"])` (create placeholder modules `export {};` for entries a later task fills, so the build works now). `wire`, `visibility` and `next/handler` are test-only entries and are never listed in `exports`. `tsconfig.json` like `packages/payload-schema/tsconfig.json`.

- [ ] **Step 1: Write failing tests** in `test/wire.test.mjs` importing `../dist/index.mjs`:
  - `sign then verify round-trips` with body `JSON.stringify({ tags: ["product:fa:میز"] })`, secret `"s3cret"`, timestamp `1700000000`, `now: 1700000000` → `true`; signature matches `/^[A-Za-z0-9_-]+$/` (no `=`).
  - `known vector`: `signRevalidateRequest({ body: "{}", secret: "k", timestamp: 1 }).signature` equals `createHmac("sha256","k").update("1.{}").digest("base64url")`.
  - `rejects tampered body`, `rejects wrong secret`, `accepts any key of a secret array` (`["old","new"]`, signed with `"new"`).
  - `rejects timestamp outside ±60 s`: `now = ts + 61` → false; `now = ts - 61` → false; `now = ts + 60` → true.
  - `rejects malformed input without throwing`: timestamp `"abc"`, `"1.5"`, `null`; signature `null`, `""` → all `false`.
  - CJS: `require("../dist/index.cjs").signRevalidateRequest` is a function (use `createRequire`).
- [ ] **Step 2:** `pnpm install && pnpm -C packages/payload-revalidate test` → FAIL (missing exports).
- [ ] **Step 3:** Implement in `src/wire.ts`. Timestamp valid only if it matches `/^\d{1,12}$/`. Compare with `timingSafeEqual` after equal-length check, over every secret key.
- [ ] **Step 4:** `pnpm -C packages/payload-revalidate test` → PASS.
- [ ] **Step 5:** `git add packages/payload-revalidate pnpm-lock.yaml && git commit -m "feat(payload-revalidate): scaffold package with signed wire format"`

### Task 1.2: Target validation, normalization and chunking

**Files:** Modify `src/wire.ts`, `src/index.ts`; Create `src/types.ts`; Test `test/targets.test.mjs`

**Interfaces — Produces:**
```ts
// src/types.ts
export type PathTarget = string | { path: string; type?: "layout" | "page" };
export type WirePath = { path: string; type?: "layout" | "page" };
export type Targets = { tags?: string[]; paths?: PathTarget[] };
export type WireBatch = { tags: string[]; paths: WirePath[] };
// src/wire.ts (internal; none of these are exported from src/index.ts)
export function isSafeTag(tag: string): boolean;
export function isSafePath(path: string): boolean;            // checks an already-encoded path
export function normalizePath(target: PathTarget): WirePath | null; // null = invalid
export function normalizeTargets(targets: Targets): { batch: WireBatch; invalid: string[] }; // deduped
export function chunkBatch(batch: WireBatch): WireBatch[];    // each ≤ MAX_TARGETS and ≤ MAX_BODY_BYTES as JSON
```
Dedup key: tag string; path `${type ?? ""}|${path}`. Output order = first-seen order. `chunkBatch` is greedy, tags first then paths; every chunk always has both keys (`{"tags":[],"paths":[]}`) so the measured bytes equal the sent bytes.

- [ ] **Step 1: Write failing tests** importing internals from `../dist/wire.mjs` (a bundler entry, not listed in `exports`; never re-export internals from `src/index.ts`). Tests:
  - `isSafeTag`: accepts `"products"`, `"product:fa:میز"`, `"product:fa:۱۲۳"`, `"a/b.c-d_e"`; rejects `""`, `"a b"`, `"a\nb"`, `"\u0000"`, `"a‌b"` (ZWNJ is a format char, not `\p{L}`), 257 × `"a"`.
  - `normalizePath`: `"/shop/میز"` → `{ path: "/shop/%D9%85%DB%8C%D8%B2" }`; `"/shop/%D9%85%DB%8C%D8%B2"` → same; `{ path: "/blog", type: "layout" }` keeps type; `"shop"` (no leading slash) → null; `"/%E0%A4%A"` (malformed) → null; `"/a b"` → `{ path: "/a%20b" }`.
  - `normalizeTargets` dedupes `["a","a"]` and `["/x", {path:"/x"}]` to one each, keeps `{path:"/x",type:"page"}` separate from `"/x"`, and lists invalid inputs in `invalid`.
  - `chunkBatch`: 120 tags → chunks of 50, 50, 20; 40 tags of 200 Persian chars each → every chunk `Buffer.byteLength(JSON.stringify(chunk)) <= 8192` and union equals input; empty batch → `[]`.
- [ ] **Step 2:** run → FAIL. **Step 3:** implement. **Step 4:** run → PASS.
- [ ] **Step 5:** `git commit -m "feat(payload-revalidate): validate, normalize and chunk targets"`

**Phase 1 gate:**
- `pnpm -C packages/payload-revalidate build` → exit 0, `dist/index.mjs`, `dist/index.cjs`, `dist/index.d.ts`, `dist/wire.mjs` exist.
- `pnpm -C packages/payload-revalidate test` → all pass, 0 failures.
- `pnpm -C packages/payload-revalidate lint` → exit 0.
- `grep -rn "console\.\|from \"next" packages/payload-revalidate/src --include=*.ts | grep -v "src/next/"` → no output.

---

## Phase 2 — Sender (`send`, delivery, logging)

### Task 2.1: `createSender` and `createRevalidator().send`

**Files:** Create `src/sender.ts`, `src/revalidator.ts`; Modify `src/types.ts`, `src/index.ts`; Test `test/sender.test.mjs`

**Interfaces — Produces:**
```ts
// src/types.ts
import type { Logger } from "@nexload-sdk/logger";
export type RevalidatorOptions = {
  url: string | undefined; secret?: string; enabled?: boolean; logger?: Logger;
  endpoint?: string; timeoutMs?: number; retries?: number;
};
export type Transport = (batch: WireBatch) => Promise<void>; // throws on final failure
// src/sender.ts
export function createSender(o: Required<Pick<RevalidatorOptions,"url"|"endpoint"|"timeoutMs"|"retries">> & { secret?: string; logger: Logger }): Transport;
// src/revalidator.ts
export type Revalidator = {
  hooks: …; globalHooks: …;          // Phase 3
  send(targets: Targets): Promise<void>;
  flush(): Promise<void>;
};
export function createRevalidator(options: RevalidatorOptions): Revalidator;
export function createRevalidatorWith(options: RevalidatorOptions, transport: Transport): Revalidator; // internal, not exported from index
```
Behaviour: `createRevalidator` throws `TypeError("payload-revalidate: url is required")` when `enabled !== false` and `url` is empty/undefined. `enabled: false` → one `debug` log at creation; `send`/`flush` resolve immediately; hooks (Phase 3) are no-ops. `send` normalizes (throws `TypeError` listing invalid targets), chunks, and calls transport per chunk sequentially; it rejects with the transport error. The transport POSTs `fetch(url + endpoint)` with `AbortSignal.timeout(timeoutMs)`, headers per Global Constraints (signature only when `secret` set), retries per Decisions, logs `revalidate.request.sent` (info, `attempt`, `durationMs`, `outcome: "ok"`, `tagCount`, `pathCount`), `revalidate.request.retried` (warn), `revalidate.request.failed` (error, `err`). Final failure throws `Error` with `status` property (number or `undefined` for network errors).

- [ ] **Step 1: Write failing tests** with a `node:http` server on port `0` recording requests; logger from `@nexload-sdk/logger/testing` `createTestLogger()` (add `@nexload-sdk/logger` is already a dependency):
  - `sends signed JSON`: `secret: "k"`; server receives method POST, path `/api/revalidate`, `content-type` `application/json`, body parses to `{ tags: ["products"], paths: [{ path: "/shop/%D9%85%DB%8C%D8%B2" }] }` from `send({ tags: ["products","products"], paths: ["/shop/میز"] })`, and `verifyRevalidateRequest` on received body/headers with `"k"` is `true`.
  - `unsigned when no secret`: no `x-revalidate-signature` header; `x-revalidate-timestamp` present.
  - `retries 503 then succeeds`: server answers 503, 503, 200 → 3 requests, resolves; logs contain two `revalidate.request.retried`.
  - `does not retry 401`: one request, rejects, error `.status === 401`; log `revalidate.request.failed`.
  - `times out`: server never answers, `timeoutMs: 100`, `retries: 0` → rejects within 1000 ms.
  - `chunks 120 tags` into 3 requests.
  - `throws on missing url`: `createRevalidator({ url: undefined })` throws `TypeError`; `createRevalidator({ url: undefined, enabled: false })` does not, and its `send` resolves without any request.
  - `send rejects invalid target`: `send({ tags: ["a b"] })` rejects `TypeError`, zero requests.
  - `x-trace-id forwarded`: inside `withLogContext({ traceId: "trace-12345678" }, …)` the request carries `x-trace-id: trace-12345678`.
- [ ] **Step 2:** FAIL. **Step 3:** implement. **Step 4:** PASS.
- [ ] **Step 5:** `git commit -m "feat(payload-revalidate): add sender with timeout, retries and signing"`

**Phase 2 gate:** same four commands as Phase 1 gate, all green; `node -e "import('./packages/payload-revalidate/dist/index.mjs').then(m=>console.log(Object.keys(m).sort().join(',')))"` prints a list that includes `createRevalidator,signRevalidateRequest,verifyRevalidateRequest` and does NOT include `createRevalidatorWith` or `createSender`.

---

## Phase 3 — Hooks, visibility and per-transaction batching

### Task 3.1: Visibility resolution

**Files:** Modify `src/visibility.ts` (placeholder from Task 1.1); Test `test/visibility.test.mjs` (import `../dist/visibility.mjs`)

**Interfaces — Produces:**
```ts
export function defaultIsPublic(doc: Record<string, unknown>): boolean; // doc.deletedAt == null && doc._status !== "draft"
export type MainReader = () => Promise<Record<string, unknown> | null>; // reads main row in the same req
export function resolveSnapshots<D extends Record<string, unknown>>(input: {
  operation: "create" | "update" | "delete";
  doc: D; previousDoc: D | undefined; isPublic: (doc: D) => boolean; readMain: MainReader;
}): Promise<D[]>;
```
Rules (spec table): delete → `[doc]` if `isPublic(doc)` else `[]`. create/update: if `previousDoc` is `{}` or has no keys → treat as `undefined`. Ambiguous case (`previousDoc?._status === "published" && doc._status === "draft"`): `main = await readMain()`; if `main?._status === "published"` → `[]`; else → `isPublic(previousDoc) ? [previousDoc] : []`. Otherwise: `next = isPublic(doc)`, `prev = previousDoc ? isPublic(previousDoc) : false`; result = `[...(next ? [doc] : []), ...(prev ? [previousDoc] : [])]`.

- [ ] **Step 1: Write failing tests**, one per spec table row: draft save on new doc → `[]`; autosave over live (readMain returns `{_status:"published"}`) → `[]` and readMain called once; unpublish (readMain returns `{_status:"draft"}`) → `[previousDoc]`; create published → `[doc]`; create with `previousDoc: {}` → `[doc]`; update public→public with slug change → `[doc, previousDoc]`; trash (`doc.deletedAt` set, previous public) → `[previousDoc]`; restore from trash → `[doc]`; hard delete public → `[doc]`; collection without drafts (no `_status`) → public; custom `isPublic: d => d.isActive === true` flip true→false → `[previousDoc]`; readMain NOT called in any non-ambiguous case.
- [ ] **Steps 2–4:** FAIL → implement → PASS.
- [ ] **Step 5:** `git commit -m "feat(payload-revalidate): resolve public snapshots per change"`

### Task 3.2: Batcher and `hooks()` / `globalHooks()` / `flush()`

**Files:** Create `src/batch.ts`; Modify `src/revalidator.ts`, `src/types.ts`, `src/index.ts`; Create `src/testing.ts`; Test `test/hooks.test.mjs`, `test/testing.test.mjs`

**Interfaces — Produces:**
```ts
// src/types.ts
import type { CollectionSlug, GlobalSlug, DataFromCollectionSlug, DataFromGlobalSlug, PayloadRequest, TypedLocale,
  CollectionAfterChangeHook, CollectionAfterDeleteHook, GlobalAfterChangeHook } from "payload";
export type Ctx<D> = { doc: D; previousDoc?: D; locale: TypedLocale | null; locales: TypedLocale[];
  operation: "create" | "update" | "delete"; req: PayloadRequest };
export type Rules<D> = { tags?: string[] | ((ctx: Ctx<D>) => string[]);
  paths?: PathTarget[] | ((ctx: Ctx<D>) => PathTarget[]); isPublic?: (doc: D) => boolean };
// Revalidator additions
hooks<S extends CollectionSlug>(slug: S, rules: Rules<DataFromCollectionSlug<S>>): {
  afterChange: CollectionAfterChangeHook[]; afterDelete: CollectionAfterDeleteHook[] };
globalHooks<S extends GlobalSlug>(slug: S, rules: Rules<DataFromGlobalSlug<S>>): { afterChange: GlobalAfterChangeHook[] };
// src/batch.ts
export function createBatcher(o: { transport: Transport; logger: Logger; waitCapMs: number }): {
  add(req: PayloadRequest, batch: WireBatch, meta: { collection?: string; global?: string; id?: string | number }): void;
  flush(): Promise<void>; // never throws
};
// src/testing.ts
export function createTestRevalidator(options?: Partial<RevalidatorOptions>): {
  revalidator: Revalidator; calls: WireBatch[]; clear(): void };
```
Hook behaviour (every hook returns `doc` unchanged — afterChange must return the doc; afterDelete returns `doc`):
1. If `enabled === false`, or `req.context?.skipRevalidate === true`, or `collection.slug !== slug` (resp. `global.slug`) → return.
2. `resolveSnapshots` with `readMain` = `req.payload.db.findOne({ collection: slug, where: { id: { equals: doc.id } }, req })` for collections, `req.payload.db.findGlobal({ slug, req })` for globals.
3. Run rules once per snapshot with `Ctx` (`previousDoc` normalized; `locale`/`locales` per Decisions); union; `normalizeTargets`; drop invalid with warn log; if empty, return.
4. `batcher.add(req, batch, meta)`. Any error in steps 2–4 is caught and logged (`error`, `err`) — never thrown into the save. The hook never awaits the network.

Batcher (keyed by `req` in a `WeakMap`): first `add` for a `req` creates `{ targets, waiter }`; later adds for the same `req` merge into it until it flushes. Waiter: let `t0 = req.transactionID`. If falsy → flush on `queueMicrotask`. If it is a Promise → `id = await t0` (catch → treat as cleared). Poll every `10` ms until `req.transactionID !== t0 && req.transactionID !== id` (i.e. cleared or replaced), then flush. If `waitCapMs` (5000) elapses first → drop the batch, `warn` log `revalidate.batch.dropped`. Flush: remove the entry from the map first, then `chunkBatch` + transport each chunk; log `revalidate.batch.flushed` (info, `tagCount`, `pathCount`, `collection`/`global`, `id`); transport errors are logged, not thrown. `flush()` loops `await Promise.allSettled([...pending waiters and in-flight sends])` until none remain, bounded by `waitCapMs` overall; on cap, `warn` and return.

`createTestRevalidator`: `createRevalidatorWith({ url: "http://test.invalid", ...options }, async (b) => { calls.push(b) })`; `calls` records each chunk.

- [ ] **Step 1: Write failing tests** with fake args (`req = { transactionID: undefined, context: {}, payload: { config: { localization: false }, db: { findOne: async () => null } } }`, `collection: { slug: "products" }`):
  - `no transaction flushes on microtask`: call `afterChange[0]` → `calls.length === 0` synchronously; after `await revalidator.flush()` → 1 call with tags from rules.
  - `waits for transaction`: `req.transactionID = "tx1"`; call hook; after 50 ms `calls.length === 0`; `delete req.transactionID`; `await flush()` → 1 call.
  - `Promise transactionID`: `req.transactionID = Promise.resolve("tx2")`, then assign `"tx2"` on next tick, then delete → 1 call.
  - `two hooks same req → one batch` with union of tags (deduped).
  - `two reqs → two batches`.
  - `wait cap drops` (no option for the cap; use the real 5000 ms): test keeps `transactionID` set, `await flush()` returns in `>= 4900` and `< 7000` ms, `calls.length === 0`, test logger has `revalidate.batch.dropped`. (This is also the "flush from inside an open transaction returns after the cap" test.)
  - `skipRevalidate` → no call; `slug mismatch` (`collection.slug: "pages"`) → no call, rules not invoked.
  - `rules throwing` → hook returns doc, no throw, error logged.
  - `hook returns doc` for afterChange and afterDelete.
  - `rename sends old and new`: rules `({ doc }) => ["p:" + doc.slug]`, previous `{slug:"a",_status:"published"}`, doc `{slug:"b",_status:"published"}` → tags `["p:b","p:a"]`.
  - `locales`: localization `{ localeCodes: ["fa","en"], defaultLocale: "fa" }`, `req.locale` undefined → ctx `locale === "fa"`, `locales` deep-equals `["fa","en"]`; localization false → `null`, `[]`.
  - `enabled false`: hooks return doc, no call, rules not invoked.
  - `globalHooks` same flush path with `global: { slug: "settings" }`.
  - `testing.test.mjs`: `createTestRevalidator()` works without `url`; `clear()` empties `calls`; `send()` records a call.
- [ ] **Steps 2–4:** FAIL → implement → PASS.
- [ ] **Step 5:** `git commit -m "feat(payload-revalidate): add per-transaction batched hooks and test revalidator"`

### Task 3.3: Database integration (SQLite required, Postgres optional)

**Files:** Create `test/fixtures/config.mjs`, `test/integration/sqlite.test.mjs`, `test/integration/postgres.test.mjs`, `test/integration/cases.mjs`

Fixture: `buildConfig({ secret: "payload-revalidate-integration-secret-0000000000", db, collections: [products, pages], globals: [settings] })`. `products`: `versions: { drafts: { autosave: true } }`, `trash: true`, fields `title` (text), `slug` (text). `pages`: no drafts, fields `slug`. `settings` global: `versions: { drafts: true }`, field `title`. Each collection/global wires `revalidator.hooks(...)` / `globalHooks(...)` with tags `p:${slug}` / `page:${slug}` / `settings`. The revalidator `url` points to a `node:http` server on port `0` that, for every request, records the body and reads `await payload.findByID({ collection: "products", id, draft: false })` **without `req`** (independent of the transaction), storing the title it saw. `cases.mjs` exports `runCases(payload, server)` used by both DB tests (pattern: `packages/payload-schema/tests/integration/*.test.mjs`).

- [ ] **Step 1: Write the cases** (each awaits `revalidator.flush()` before asserting):
  - `committed data visible`: create published `{title:"A",slug:"a"}` → exactly 1 request, tags include `p:a`, title seen by server `"A"`.
  - `rollback`: `req = await createLocalReq({}, payload)`; `await initTransaction(req)`; assert `req.transactionID` truthy — if falsy on this adapter, `t.skip("adapter has no transactions")` for this and the next case; update title `"B"` with `req`; `await killTransaction(req)` → server saw title `"A"`.
  - `nested writes one batch`: same manual transaction, two updates of two docs, `commitTransaction(req)` → exactly 1 request containing both docs' tags.
  - `rename`: publish slug `a` → update slug `b` → request tags include `p:a` and `p:b`.
  - `draft save over live sends nothing`: `payload.update({ ..., data: { title: "x" }, draft: true })` → 0 requests. Same with `autosave: true`.
  - `unpublish`: `payload.update({ ..., data: { _status: "draft" } })` → tags of the previous doc.
  - `trash`: `payload.update({ ..., data: { deletedAt: new Date().toISOString() } })` (or `payload.delete({ trash: true })` if available in 3.86) → previous tags sent.
  - `hard delete` → tags sent.
  - `skipRevalidate`: `context: { skipRevalidate: true }` → 0 requests.
  - `web down does not block saves`: point a second revalidator at `http://127.0.0.1:1` (refused) — use a dedicated `pages` hook with `retries: 0` — `payload.create` resolves without throwing and in `< 2000` ms; `flush()` resolves.
  - `global`: update `settings` published → 1 request with tag `settings`.
- [ ] **Step 2:** `pnpm -C packages/payload-revalidate test:sqlite` → FAIL first if hooks are wired wrong, then fix code (not tests) until PASS.
- [ ] **Step 3:** `postgres.test.mjs` runs the same cases, `{ skip: !process.env.PAYLOAD_REVALIDATE_POSTGRES_URL }`, unique `schemaName` per run.
- [ ] **Step 4:** `git commit -m "test(payload-revalidate): add SQLite and Postgres transaction integration tests"`

**Phase 3 gate:**
- `pnpm -C packages/payload-revalidate test` → 0 failures.
- `pnpm -C packages/payload-revalidate test:sqlite` → 0 failures (skips allowed only with the exact reason `adapter has no transactions`).
- `pnpm -C packages/payload-revalidate test:postgres` → exits 0 (skipped without env).
- `pnpm -C packages/payload-revalidate lint` → exit 0.

---

## Phase 4 — Receiver (`./next`) and wire contract

### Task 4.1: Receiver core and Next binding

**Files:** Modify `src/next/handler.ts`, `src/next/index.ts`; Test `test/receiver.test.mjs`, `test/contract.test.mjs`

**Interfaces — Produces:**
```ts
// src/next/handler.ts
export type ReceiverOptions =
  ({ secret: string | readonly string[]; allowUnsigned?: never } | { allowUnsigned: true; secret?: never })
  & { logger?: Logger };
export type CacheDeps = { revalidateTag(tag: string): void; revalidatePath(path: string, type?: "layout" | "page"): void };
export function createHandler(options: ReceiverOptions, deps: CacheDeps): (request: Request) => Promise<Response>;
// src/next/index.ts
export type { ReceiverOptions } from "./handler";
export function createRevalidateHandler(options: ReceiverOptions): (request: Request) => Promise<Response>;
// binds deps to next/cache: revalidateTag(tag, "max"), revalidatePath(path, type)
```
Creation errors (`TypeError`): neither option, `secret: undefined`, `secret: ""`, `secret: []`, any empty string in the array, both `secret` and `allowUnsigned`. Request order (stop at the first failure, zero cache calls on any failure): method ≠ `POST` → `405`; `content-type` not starting with `application/json` → `415`; `content-length` header > 8192 → `413`; read body bytes, > 8192 → `413`; signed mode: `verifyRevalidateRequest` false → `401`; JSON parse error or schema mismatch (`tags` must be array of strings if present, `paths` array of `{path: string, type?: "layout"|"page"}`, no other top-level keys required) → `400`; zero targets or > 50 → `400`; any tag fails `isSafeTag` or path fails `isSafePath` → `400`. Then call deps for every tag, then every path; respond `200` JSON `{ revalidated: { tags, paths } }`. Error responses: JSON `{ error: "<reason>" }`. Logs: `revalidate.request.rejected` (warn, `outcome` = reason, status) and `revalidate.request.handled` (info, `tagCount`, `pathCount`), both with `traceId: resolveTraceId(request.headers)` bound via `logger.child`.

- [ ] **Step 1: Write failing tests** in `test/receiver.test.mjs` importing `../dist/next/handler.mjs`, deps recording calls:
  - creation errors for each case above; `createRevalidateHandler` from `../dist/next/index.mjs` also throws for `{ secret: undefined }` (proves the real entry loads `next/cache` in plain Node).
  - `405` for GET, `415` for `text/plain`, `413` for 8193-byte body (Persian chars, measured in bytes, not `.length`), `401` bad signature, `401` stale timestamp (`now - 61`), `400` invalid JSON, `400` empty batch, `400` 51 targets.
  - `one invalid target → zero cache calls`: `{ tags: ["ok", "bad tag"] }` → `400`, deps called 0 times.
  - `allowUnsigned` accepts an unsigned request → `200`, deps called.
  - `200` body equals `{ revalidated: { tags: [...], paths: [...] } }`.
- [ ] **Step 2: Write `test/contract.test.mjs`** (sender → receiver): an `http` server that converts the Node request into a WHATWG `Request` and passes it to `createHandler({ secret: ["old","k"] }, deps)`; `createRevalidator({ url, secret: "k" }).send({ tags: ["product:fa:میز"], paths: ["/shop/میز"] })` → deps received tag `"product:fa:میز"` and path `"/shop/%D9%85%DB%8C%D8%B2"`; and `send` with 120 tags yields 3 handled requests with 120 tag calls total.
- [ ] **Steps 3–4:** FAIL → implement → PASS.
- [ ] **Step 5:** `git commit -m "feat(payload-revalidate): add Next.js receiver with signature and target checks"`

**Phase 4 gate:**
- `pnpm -C packages/payload-revalidate test && pnpm -C packages/payload-revalidate test:sqlite && pnpm -C packages/payload-revalidate lint` → all exit 0.
- `grep -rln "next/cache\|from \"next" packages/payload-revalidate/dist/index.mjs packages/payload-revalidate/dist/index.cjs` → no output.
- `node -e "require('./packages/payload-revalidate/dist/next/index.cjs')"` → exit 0.

---

## Phase 5 — Documentation, CI and changeset

### Task 5.1: README, guide, knowledge base, CI, changeset

**Files:** Create `packages/payload-revalidate/README.md`, `.changeset/payload-revalidate-initial.md`; Modify `docs/packages/PAYLOAD-SUITE.md`, `docs/architecture/PROJECT-KNOWLEDGE-BASE.md`, `.github/workflows/test.yml`

README sections (spec §Docs, only implemented behaviour): Install; Runtime constraints (Node sender in Payload, Next.js Node runtime receiver, `next` optional peer only for `./next`); Sender setup (`createRevalidator` options + defaults table); Collection example composing with an existing hook; Locale-scoped tags example (`locales.map(...)`); Global example; Visibility table (copy the spec table); `isPublic` override and `localizeStatus` caveat; `skipRevalidate` + bulk job pattern with `await revalidator.send(...)`; `flush()` usage and **never call `flush()` from a hook**; Receiver (signed and `allowUnsigned`); Security: blocking `/api/revalidate` at Traefik, Nginx and Caddy with one snippet each, plus a `curl` check that a public POST returns 403/404; Shared tag map pattern (`as const` object in a contracts package); Wire format; Logging events; Testing (`createTestRevalidator`); Limitations (Review Focus #4, `localizeStatus`, no durable delivery, no multi-target fan-out).

PAYLOAD-SUITE.md: add a `payload-revalidate` section matching the existing sections' structure. KB: add the package to the area table and the inventory tree. CI: in `.github/workflows/test.yml` add steps `pnpm -C packages/payload-revalidate test` and `pnpm -C packages/payload-revalidate test:sqlite` after the payload-preset steps, and `pnpm -C packages/payload-revalidate test:postgres` in the Postgres job with `PAYLOAD_REVALIDATE_POSTGRES_URL` set the same way as `PAYLOAD_SCHEMA_POSTGRES_URL`. Changeset: `"@nexload-sdk/payload-revalidate": minor` — "Initial release: …".

- [ ] **Step 1:** write the files. **Step 2:** verify every code identifier mentioned in README exists in `src/` (`grep` each). **Step 3:** `git commit -m "docs(payload-revalidate): document setup, security and limitations"`

**Phase 5 gate:**
- `pnpm build && pnpm lint` → exit 0.
- `pnpm -C packages/payload-revalidate test` → 0 failures.
- `grep -c "payload-revalidate" docs/architecture/PROJECT-KNOWLEDGE-BASE.md docs/packages/PAYLOAD-SUITE.md .github/workflows/test.yml` → each ≥ 1.
- README contains the headings `Security` and `Limitations` and the strings `Traefik`, `Nginx`, `Caddy`.

---

## Phase 6 — Companion: Persian search

### Task 6.1: `@nexload-sdk/persian/text` search helpers

**Files:** Modify `packages/persian/src/text/index.ts`; Test `packages/persian/test/search.test.mjs`; Modify `packages/persian/README.md`, `docs/packages/CORE-PRIMITIVES.md`; Create `.changeset/persian-search.md`

**Interfaces — Produces (exported from `@nexload-sdk/persian/text` and the root):**
```ts
export function toSearchKey(input: string | number | null | undefined): string; // fixed
export function escapeLikePattern(value: string): string;
export function toSearchQuery(input: string | number | null | undefined, options?: { maxTokens?: number }): string; // default 8
export function toSearchIndexText(...values: Array<string | number | null | undefined>): string;
```
`toSearchKey` fix: after diacritic removal and ZWNJ → space, collapse `\s+` to one space and trim, then lowercase.

- [ ] **Step 1: Write failing tests:**
  - `toSearchKey("میز ‌ تحریر") === "میز تحریر"`; `toSearchKey("‌") === ""`; `toSearchKey("كيف") === "کیف"`; `toSearchKey("۱۲۳") === "123"`; `toSearchKey("١٢٣") === "123"`.
  - `escapeLikePattern("50%_off\\x") === "50\\%\\_off\\\\x"`; `escapeLikePattern("abc") === "abc"`.
  - `toSearchQuery("  ") === ""`; `toSearchQuery("میز میز تحریر") === "میز تحریر"`; `toSearchQuery("100%")  === "100\\%"`; 10 distinct words → 8 tokens; `{ maxTokens: 2 }` → 2.
  - `toSearchIndexText("می‌توان") === "می توان میتوان"`; `toSearchIndexText("كتاب", null, "۱۲") === "کتاب 12"`.
- [ ] **Steps 2–4:** `pnpm -C packages/persian test` FAIL → implement → PASS (existing `text.test.mjs` must still pass; if it asserts the old buggy output, update only that assertion and say so in the report).
- [ ] **Step 5:** README + CORE-PRIMITIVES section; changeset `"@nexload-sdk/persian": minor` stating that stored search keys built with the old `toSearchKey` output must be rebuilt, and that the literal-wildcard guarantee is Postgres-only.
- [ ] **Step 6:** `git commit -m "feat(persian): add search query, index text and LIKE escape helpers"`

### Task 6.2: `searchKeyField` in `@nexload-sdk/payload-fields`

**Files:** Create `packages/payload-fields/src/search/index.ts`; Modify `packages/payload-fields/src/index.ts`, `packages/payload-fields/package.json` (subpath `./search`, devDependency `@payloadcms/db-postgres` `3.86.0`, script `test:postgres`), `packages/payload-fields/esbuild.config.mjs` (entry), `packages/payload-fields/README.md`, `docs/packages/PAYLOAD-SUITE.md`; Test `packages/payload-fields/test/search-key.test.mjs`, `test/integration/search-key.sqlite.test.mjs`, `test/integration/search-key.postgres.test.mjs`; Create `.changeset/payload-fields-search-key.md`

**Interfaces:**
- Consumes: `toSearchIndexText` from `@nexload-sdk/persian/text` (Task 6.1).
- Produces: `export function searchKeyField(o: { name: string; sources: string[]; localized?: boolean }): TextField;` — `type: "text"`, `index: true`, `localized: o.localized`, `admin: { hidden: true, readOnly: true }`, `hooks.beforeChange: [({ data, originalDoc }) => toSearchIndexText(...o.sources.map(s => data?.[s] ?? originalDoc?.[s]))]` (always overwrites the incoming value).

- [ ] **Step 1: Write failing tests:** unit — field shape (`index`, `admin.hidden`, `admin.readOnly`), hook output for `{ data: { title: "كتاب" }, originalDoc: { sku: "۱۲" } }` → `"کتاب 12"`, client value `{ searchKey: "hack" }` ignored. SQLite integration (reuse the structure of `test/integration/sqlite.test.mjs`): create with title, partial update of another field keeps `searchKey`, client-supplied `searchKey` overwritten, `where: { searchKey: { like: toSearchQuery("كتاب") } }` finds the row. Postgres integration (`skip: !process.env.PAYLOAD_FIELDS_POSTGRES_URL`): rows `"50% off"` and `"50 off"`; `like: toSearchQuery("50%")` returns only `"50% off"`.
- [ ] **Steps 2–4:** FAIL → implement → PASS for `pnpm -C packages/payload-fields test` and `test:sqlite`.
- [ ] **Step 5:** README section (field, query usage, `pg_trgm` + GIN migration snippet, backfill expand/migrate/verify steps, SQLite caveat); PAYLOAD-SUITE section; changeset `"@nexload-sdk/payload-fields": minor`; add the Postgres step to the CI Postgres job with `PAYLOAD_FIELDS_POSTGRES_URL`.
- [ ] **Step 6:** `git commit -m "feat(payload-fields): add searchKeyField for Persian search keys"`

**Phase 6 gate:**
- `pnpm -C packages/persian test` → 0 failures.
- `pnpm -C packages/payload-fields test && pnpm -C packages/payload-fields test:sqlite` → 0 failures.
- `pnpm build && pnpm lint` → exit 0.

---

## Final gate (whole plan)

- `pnpm build && pnpm lint && pnpm test` → exit 0.
- `pnpm -C packages/payload-revalidate test:sqlite && pnpm -C packages/payload-fields test:sqlite` → exit 0.
- `enola --generate && enola check` → exit 0 or findings reported to the user verbatim.
- `git status --short` shows no stray files from this plan outside the Files lists.
