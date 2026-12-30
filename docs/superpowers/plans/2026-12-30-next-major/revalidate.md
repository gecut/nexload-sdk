# Revalidate unit (payload-revalidate) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A removed document leaves the site on the next request (for prebuilt pages see the table in Task 7), no committed change is lost in silence, and a slow or restarting web app never holds up a save.

**Architecture:** The wire body gets an optional `expire` list, a subset of `tags`, that an old receiver ignores. Hooks and `enqueue()` collect targets in one object per transaction (`transactionValue`), and the commit hands it to one outgoing lane per revalidator. The lane sends one request at a time, merges what arrives meanwhile, and retries for a bounded time.

**Tech Stack:** TypeScript 6, Payload 3.97, Next.js 16.5.3, `@nexload-sdk/payload-hooks` 4, `node:test` with mock timers, esbuild through `@nexload-sdk/bundler`.

**Spec:** `docs/superpowers/specs/2026-12-30-next-major-design.md` (sections 4, 5 `payload-revalidate`, 6, 7, 8)

## Global Constraints

- Work only in `/home/user/wt/revalidate` on `unit/revalidate`. Change only `packages/payload-revalidate`, its docs and its skill. A defect in another package goes into the report.
- Payload peer `>=3.95.0 <4.0.0`, developed on 3.97.0. Next peer `>=16.4.5 <17.0.0`, developed on 16.5.3. `engines.node` stays `^22.23.5 || ^24.22.3 || >=26.13.1`. ESM only. Relative imports in `src` end in `.js`. The root entry never imports `next`.
- R1: a deadline is an owned `setTimeout`, cleared in `finally`; no `AbortSignal.timeout`. R2: every in-memory registry and queue has a documented bound. R5: a partial or failed result is never reported as success, and a log call never throws. R6: no SQL parameters, credentials or document data in logs.
- R7: CMS and web deploy separately. A wire change is additive, and both directions with version 1.1.0 stay tested.
- Limits stay as they are: `MAX_TARGETS` 50, `MAX_BODY_BYTES` 8192, `TIMESTAMP_WINDOW_SECONDS` 60. A body without expired tags stays byte-identical to the body of 1.1.0.
- Test scripts do not build. `HEAVY=/tmp/claude-0/s/201295697200/scratchpad/bin/heavy`. Unit: `$HEAVY pnpm exec turbo run test --filter=@nexload-sdk/payload-revalidate --concurrency=2`; `test:sqlite` and `test:postgres` the same way. Never nest `heavy`. Set a long timeout.
- Postgres: `PAYLOAD_REVALIDATE_POSTGRES_URL=postgres://postgres@127.0.0.1:55432/nx_revalidate`. Each run creates its own schema and drops it.
- A test that boots Payload sets `typescript: { autoGenerate: false }` and prints a plain line before the boot, like `announceBoot` in `packages/payload-hooks/test/integration/fixture.mjs`.
- Before a log call or catch block, load `/home/user/wt/revalidate/skills/logger/SKILL.md`. No `console.*`.
- Never skip, weaken or delete a test. Every fix has a test that failed first. Rerun a failed timing test alone before you judge it. A new test of a time uses the mock clock, not the wall clock.
- Do not commit `apps/docs/src/generated` or `apps/docs/public`. Do not edit `pnpm-lock.yaml`, `turbo.json` or the workflows; the Postgres variable is already there. No push, no publish, no edit of a `version` or a `CHANGELOG.md`. enola is not installed here.
- Commit only the paths of the task, with Conventional Commits. End each message with a blank line and exactly:
  `Co-Authored-By: Claude Opus 5.6 <noreply@anthropic.com>`
  `Claude-Session: https://claude.ai/code/session_0173SjJuyR3n6bYveCaP8ZU7`
- Public repository: comments and messages state the behaviour. No names of real shops, people or hosts. Plain, short English.

## Review Focus

1. A product is unpublished, nobody opens its page, and then a variant of it is saved: the page must stay gone, although the second save asks only for `"max"` on the same tag. (Task 1)
2. One side is rolled back to 1.1.0 while the other runs the new version: requests still succeed. (Task 1)
3. A deleted document has a numeric ID and no slug: its ID tag expires, and a shared tag does not. (Task 2)
4. One transaction changes 5,000 documents: every target is sent, none is dropped by the bound of the lane. (Task 6)
5. The web app accepts connections and never answers: a save returns at once, and `flush()` returns `false` at its deadline. (Task 6)

## Findings map

| Finding | Task |
| --- | --- |
| revalidate-max-profile-serves-removed-content (and consumer-4) | 1 receiver, 2 sender |
| revalidate-lookup-failure-loses-save | 3 |
| revalidate-restore-version-wrong-order | 3 |
| revalidate-version-lookup-mutates-req | 3 |
| revalidate-autosave-extra-reads | 3 |
| revalidate-draft-save-of-unpublished-doc-purges | 4 |
| revalidate-custom-ispublic-skips-old-slug | 4 |
| revalidate-localized-restore | 4 |
| revalidate-published-version-pruned | 4 (warning), 7 (README) |
| revalidate-select-strips-rule-input | 4 (warning), 7 (`forceSelect`) |
| revalidate-relationship-depth-mismatch | 4 (test), 7 (README, `Ctx` comment) |
| revalidate-no-transactional-enqueue | 5 |
| revalidate-batch-keyed-by-req-object | 5 |
| critic-after-commit-key-collision, revalidate part | 5 |
| revalidate-bulk-writes-no-coalescing | 6 |
| revalidate-retry-window-shorter-than-restart | 6 |
| revalidate-dynamic-path-without-type | 2 |
| revalidate-path-query-hash-encoded | 2 (tests), 7 (README) |
| consumer-10, trace IDs | 6: the trace ID of a change survives the merge of batches |

| Test gap | Task |
| --- | --- |
| `next/index.ts`: which profile, real cache functions, loader that throws after an unpublish, first and second visitor | 1 (scratch proof here; the committed app is its own unit) |
| `handler.ts`: malformed shapes, stream that fails in the body | 1 |
| `wire.ts`: `?`, `#`, lone surrogate, dynamic pattern | 2 |
| lookup failure in a real transaction, restore order, request unchanged | 3 |
| draft saves of an unpublished document, custom `isPublic` with drafts, localized restore, `select`, relation depth, pruned version, global unpublish and global draft save | 4 |
| suites with `afterCommitPlugin` | 2 (harness), used by all later tasks |
| two request objects in one transaction, two loaded copies, garbage collection of a request | 5 |
| many commits with a slow receiver, 408, 429, connection refused, number of attempts, total time | 6 |

## Deferred

- **A receiver option `profile`** (consumer-4). Additive. No defect needs it: `expire` in the rules decides per tag, and the verifier of the main finding says it is not needed. The consumer can name its price tags in `expire`.
- **`getTraceId` on `createRevalidator`** (consumer-10). The verifier rejects it: `withLogContext({ traceId })` already does this. The accepted pattern of trace IDs belongs to the logger; report it.
- **An exported `relationId()` helper** (relationship depth). Additive; the verifier rejects it. The README shows the one line.
- **Rejecting a raw `?` or `#` in a path.** The verifier marks it as a design choice: it would break a slug that contains them. The README says that query strings are not supported.
- **A read of the live row before the write** (published version pruned). The verifier accepts the warning and the README text. `hooks()` would get a third key that a consumer who spreads two keys loses in silence.

## Decisions

- **What "the document's own tags" means.** After a delete, an unpublish or a trash, a tag expires when it names the `id` or `slug` of the last public document. After a rename, a tag expires when it names the old slug or the `id`: tags with only the `id` are the advised form for localized slugs, and the old URL is a removed page. A publish over a draft and a restore write the slugs of all locales, so there the hook compares the stored slugs of all locales, and a change in another locale expires the `id` tags. The cost is a wait of the pages with an `id` tag at each rename. For a global, the tag that names the global's slug. A tag names a value when the value stands between separators (`: / . _ -`) or at an end of the tag, so `product:12` names `12` and `product:121` does not. A tag such as `catalog` stays on `"max"`. A wrong match (`tenant:1:catalog` when document `1` goes) costs a wait at once and, because the receiver remembers the tag, a wait at each later change of that tag. For a prebuilt page of the second row of the table in Task 7 it can cost more: the page keeps its build content.
- **`Rules.expire` adds tags, it never replaces the default**, so a rule for prices cannot switch off the expiry of a removed document.
- **The receiver remembers expired tags** (the last 1,000 tags, no time limit). In Next.js a later `"max"` on the same tag moves its expiry one year ahead, so an entry from before the expiry would be served again. While a tag is remembered, `"max"` for it is sent as `{ expire: 0 }`. The default cache is one for the process, so all handlers of `createRevalidateHandler` share one memory under `globalThis`. A time limit would be wrong: the cache keeps an old entry until the `revalidate` time of that entry (7 days with `weeks`, 30 days with `max`, longer with an own profile), and a read after the expiry does not replace it, because a cached function that throws for a removed document stores nothing.
- **An `expire` entry that is not in `tags` is a `400`**, because it would not count against `MAX_TARGETS`.
- **The commit callback only hands targets to the lane.** It is synchronous and does not use `background`: with a hanging web app more than 100 background callbacks would make commits wait. `revalidator.flush()` waits for the lane; `flushAfterCommit()` does not.
- **One lane, one request at a time.** Each target has its own age and number of attempts, so one bad request holds up the others for 60 s at most and traffic never extends the life of an old target.
- **`retryForMs`, default 60,000**, belongs to hooks and `enqueue()`. `send()` keeps `retries` alone, because its caller waits. The finding's verifier asked for documentation only; the design asks for retries that survive a restart, and it wins.
- **Without a transaction a failed lookup is still only logged.** The data is already saved, so a failed save would be the wrong answer.

## File Structure

| Path under `packages/payload-revalidate` | Responsibility |
| --- | --- |
| `src/wire.ts` | limits, signature, normalizing, chunks |
| `src/next/handler.ts`, `src/next/index.ts` | receiver; binding to `next/cache.js` |
| `src/next/expired-tags.ts` | new: bounded memory of expired tags, one for the process |
| `src/own-tags.ts` | new: which tags name a document that is gone |
| `src/target-set.ts` | new: tags, expired tags, paths, metadata and trace IDs that merge |
| `src/lookups.ts` | new: reads of the main row and of published versions, for collections and globals |
| `src/visibility.ts` | which public snapshots a write affects |
| `src/localized.ts` | new: flattens a raw all-locales document |
| `src/batch.ts` | one target set per transaction; polling without the plugin |
| `src/lane.ts` | new: merges, sends, retries, bounds |
| `src/sender.ts` | one signed POST with an owned deadline; backoff |
| `src/revalidator.ts` | public factory and hooks |
| `test/clock.mjs` | new: advances the mock clock and lets promises run |
| `test/next-cache.test.mjs` | new: the exported handler with the real `next/cache.js` and the real default cache |
| `test/fixtures/v1.1.0/` | new: recorded requests and the frozen receiver of 1.1.0 |

`src/lane.ts` and `src/revalidator.ts` become entry points in `esbuild.config.mjs`, like `wire.ts` and `visibility.ts`: built for the tests, not in `exports`.

---

### Task 1: The receiver expires tags, and both versions understand each other

**Files:**
- Create: `src/next/expired-tags.ts`, `test/fixtures/v1.1.0/{requests.json,handler.mjs,README.md}`, `test/compat.test.mjs`, `test/next-cache.test.mjs`
- Modify: `src/types.ts` (`WireBatch`), `src/wire.ts` (`chunkBatch`), `src/next/handler.ts`, `src/next/index.ts`
- Test: `test/receiver.test.mjs`, `test/targets.test.mjs`

**Interfaces:**
- Produces:

```ts
// types.ts
export type WireBatch = { tags: string[]; paths: WirePath[]; /** Tags to expire at once; each is also in `tags`. Absent when empty. */ expire?: string[] };
// next/handler.ts
export type TagMode = "max" | { expire: 0 };
export type CacheDeps = { revalidateTag(tag: string, mode: TagMode): void; revalidatePath(path: string, type?: "layout" | "page"): void };
// next/expired-tags.ts
export const MAX_EXPIRED_TAGS = 1000;
export type ExpiredTags = { add(tag: string): void; has(tag: string): boolean };
export function createExpiredTags(tags?: Set<string>): ExpiredTags;
export function processExpiredTags(): ExpiredTags;   // the one of the process, for next/cache.js
```

- [ ] **Step 1: Record version 1.1.0 before any edit**

The published package is installed under `/tmp/claude-0/s/201295697200/scratchpad/research/verify-next/app/node_modules/@nexload-sdk/payload-revalidate`. Copy its `dist/next/handler.mjs` to `test/fixtures/v1.1.0/handler.mjs` without the source map line. With its `createRevalidator`, a local HTTP server and the secret `fixture-secret`, record `requests.json` as `[{ name, targets, requests: [{ body, timestamp, signature }] }]`, where `targets` is the input of `send()`: `tags`, `persian-tag` (`product:fa:میز`), `paths` (`/shop/میز`, and `/shop/[slug]` with type `page`), and 120 tags, which give three requests. `README.md` says in three lines what the files are and that nobody edits them.

- [ ] **Step 2: Write the failing tests**

`compat.test.mjs`, with `t.mock.timers.enable({ apis: ["Date"], now: timestamp * 1000 })` for the recorded requests:

```js
test("a request of 1.1.0 gives max for each tag", …);
// status 200; calls === tags.map((tag) => [tag, "max"]); the paths arrive as recorded
test("the receiver of 1.1.0 accepts a body with expire and revalidates all of its tags", …);
// body {"tags":["catalog","product:a"],"paths":[],"expire":["product:a"]}, signed with signRevalidateRequest
// status 200; old calls === ["catalog", "product:a"]
test("a body without expired tags is the body of 1.1.0", …);   // chunkBatch(normalizeTargets(targets).batch).map((chunk) => JSON.stringify(chunk)) equals the recorded bodies
```

`receiver.test.mjs`:

```js
test("expire goes to the cache as { expire: 0 }, the other tags as max, each tag once", …);
// tags ["catalog","product:a","product:a"], expire ["product:a"] → [["catalog","max"],["product:a",{expire:0}]]
// response { revalidated: { tags, paths, expire: ["product:a"] } }; log field expireCount === 1
test("a later max does not bring an expired tag back", …);
// request 1 expires product:a; request 2 has only tags ["product:a","catalog"] → product:a gets { expire: 0 }, catalog gets "max"
test("the memory of expired tags has no time limit", …);         // mock Date, 400 days
test("the memory of expired tags holds the last 1000 tags", …);  // tag 0 is forgotten after 1001 tags
for (const expire of ["product:a", [1], ["other"], {}]) // → 400 { error: "invalid_expire" }, zero cache calls
for (const [body, reason] of [['{"tags":"a"}', "invalid_tags"], ['{"tags":[1]}', "invalid_tags"], ['{"paths":[{}]}', "invalid_paths"],
  ['{"paths":[{"path":"/a","type":"x"}]}', "invalid_paths"], ['[]', "invalid_payload"], ['null', "invalid_payload"]]) // → 400, zero cache calls
test("a body stream that fails gives 400 unreadable_body and one warning", …);
```

`next-cache.test.mjs`, in a real work store of Next.js, with a new handler for each request and a mock `performance.now`:

```js
test("the handler gives next/cache.js the mode of each tag, and the paths", …);
for (const profile of ["days", "weeks", "max", "never"]) // expire, wait up to the revalidate time, "max": the old entry stays a miss
```

`targets.test.mjs`:

```js
test("chunkBatch keeps expire with its tags", …);
// 120 tags, all in expire, 40 Persian tags of 200 characters: every chunk is within both limits,
// each chunk.expire equals the tags of that chunk that expire, and a chunk without one has no `expire` key
```

- [ ] **Step 3: Run** the unit suite. Expected: the new tests of `expire`, of the memory and of the broken stream fail. The recorded requests pass.

- [ ] **Step 4: Implement**

`parseWirePayload` returns `expire` and checks that each entry is a string and is in `tags`. `createHandler` takes the memory as its third argument, because it belongs to the cache behind `deps`; without one it creates its own. `createRevalidateHandler` passes the memory of the process. `chunkBatch` measures the real body, including `expire`; measure each target once and keep a running size, because Task 6 makes large batches normal. `next/index.ts` passes the mode through: `revalidateTag: (tag, mode) => revalidateTag(tag, mode)`. A read error of the body gives `reject(400, "unreadable_body")` with `err` in the one warning.

- [ ] **Step 5: Run** the unit suite and the lint. Expected: `# fail 0`, `# cancelled 0`.

- [ ] **Step 6: Prove it on Next.js 16.5.3**

In `/tmp/claude-0/s/201295697200/scratchpad/revalidate/app`: a throwaway app with `cacheComponents: true`, `next` 16.5.3, React 19.3.1, the packed tarballs of this package, `logger` and `payload-hooks`, and `turbopack.root` set to the app. An origin server on localhost holds the data. `getItem(slug)` uses `"use cache"` with a profile `revalidate: 300`, `cacheTag("catalog", "item:" + slug)`, and throws when the origin answers 404; the page turns that into `notFound()`. One `next build` and one `next start`, both through `$HEAVY`; `review/revalidate/next-e2e.mjs` in the scratchpad shows the shape. Post signed bodies and assert, on the first read after the `200`:

| Case | Expected |
| --- | --- |
| price change with `max` | old price once, then the new one |
| removed item, `expire` | missing on the first read, and on ten more |
| removed item, `expire`, then `max` for the same tag in a second request, no read between | missing on the first read |
| the same two requests against the receiver of 1.1.0 | the item is still shown: this proves that the case can fail |
| list with the shared tag on `max` | shown once from the cache, then without the item |
| Persian slug | missing on the first read |
| slug from `generateStaticParams`, `partialPrefetching` unset, and then `true` | record both; Task 7 documents them |

Keep the script and its output in the scratch folder, stop the servers, and put the table with the measured values into the report. Commit no app.

- [ ] **Step 7: Commit** `test(payload-revalidate): record the requests and the receiver of 1.1.0`, then `fix(payload-revalidate): expire tags at once when the sender asks for it`

---

### Task 2: The sender expires what is gone

**Files:**
- Create: `src/own-tags.ts`, `src/target-set.ts`, `test/expire.test.mjs`
- Modify: `src/types.ts`, `src/wire.ts` (`normalizeTargets`, `normalizePath`), `src/revalidator.ts`, `src/batch.ts` (merge), `test/fixtures/config.mjs`, `test/integration/{cases,sqlite.test,postgres.test}.mjs`
- Test: `test/targets.test.mjs`, `test/contract.test.mjs`

**Interfaces:**
- Consumes: `WireBatch.expire`, `chunkBatch` from Task 1.
- Produces:

```ts
// types.ts
export type Targets = { tags?: string[]; paths?: PathTarget[]; /** Tags to expire at once. They need not be in `tags`. */ expire?: string[] };
export type Ctx<D> = { /* as before */ /** True when no version of the document is public after this write. */ removed: boolean };
export type Rules<D> = { /* as before */ /** More tags to expire at once, next to the tags that name a removed document. */ expire?: string[] | ((ctx: Ctx<D>) => string[]) };
// own-tags.ts
export function tagNames(tag: string, value: string | number): boolean;
export function goneNames(input: { snapshots: Record<string, unknown>[]; doc: Record<string, unknown>; removed: boolean; globalSlug?: string }): (string | number)[];
// target-set.ts
export type TargetSet = { tags: Set<string>; expire: Set<string>; paths: Map<string, WirePath>; meta: BatchMeta };
export function createTargetSet(batch: WireBatch, meta: BatchMeta): TargetSet;
export function mergeTargets(into: TargetSet, batch: WireBatch, meta: BatchMeta): void; // expire wins; meta keeps what is equal
export function toWireBatch(set: TargetSet): WireBatch;                                // `expire` only when not empty
```

- [ ] **Step 1: Make the integration suites run in both modes and clean up**

`createFixtureConfig` takes `plugins`. Both suites run `runCases` twice: without a plugin, and with `afterCommitPlugin()`; the cases know the mode as `commitAware`. In the plugin mode `"rollback sees original data"` asserts `server.requests.length === 0`. The Postgres suite ends with `DROP SCHEMA IF EXISTS "<schema>" CASCADE` through `payload.db.pool` before `destroy()`, also when a case failed. Prove the cleanup: `select count(*) from information_schema.schemata where schema_name like 'payload_revalidate_%'` is 0 after the suite. Drop the schemas that are left in `nx_revalidate`. Commit this alone.

- [ ] **Step 2: Write the failing tests**

`expire.test.mjs`, with `createTestRevalidator()` and the request stub of `hooks.test.mjs` (move the stub to `test/fake-request.mjs` and import it in both files):

```js
assert.equal(tagNames("product:12", 12), true);   assert.equal(tagNames("product:121", 12), false);
assert.equal(tagNames("product:fa:میز", "میز"), true); assert.equal(tagNames("catalog", ""), false);

// rules: tags ({ doc, previousDoc }) => ["catalog", `id:${doc.id}`, ...slugs of doc and previousDoc as `product:${slug}`]
test("a delete expires the tags that name the document", …);   // { tags: ["catalog","id:1","product:a"], paths: [], expire: ["id:1","product:a"] }
test("an unpublish and a trash do the same", …);
test("a rename expires the tags that name the old slug or the document", …); // expire: ["id:1", "product:old"]
test("an ordinary update has no expire key", …);
test("a deleted document without a slug expires its ID tag", …); // tags ["reviews","review:7"], expire ["review:7"]
test("an unpublished global expires the tag with its slug", …); // tags ["content","global:site-settings"], expire ["global:site-settings"]
test("rules.expire adds to the default and need not repeat a tag", …); // expire: ({ doc }) => [`price:${doc.id}`]; it is also in tags
test("ctx.removed is true for a delete, false for a rename", …);
test("send({ expire }) puts the tag into both lists", …);      // { tags: ["product:a"], paths: [], expire: ["product:a"] }
test("expire wins when two hooks of one transaction name one tag", …); // both orders
test("an invalid expire tag is dropped with one warning in a hook and rejects send()", …);
```

`targets.test.mjs` and `contract.test.mjs`. The present assertions that accept a dynamic pattern without a type pin a call that does nothing, so they change to the type `page`:

```js
for (const path of ["/shop/[slug]", "/blog/[...slug]", "/docs/[[...slug]]"]) assert.equal(normalizePath(path), null);
assert.deepEqual(normalizePath({ path: "/shop/[slug]", type: "page" }), { path: "/shop/[slug]", type: "page" });
assert.deepEqual(normalizePath("/a[1]"), { path: "/a[1]" });               // no dynamic segment
assert.deepEqual(normalizePath("/search?q=1"), { path: "/search%3Fq=1" });
assert.deepEqual(normalizePath("/a#b"), { path: "/a%23b" });
assert.equal(normalizePath("/a\uD800"), null);
```

One receiver test: a request of an old sender with `/shop/[slug]` and no type still gets `200`, and its tags are revalidated.

Integration, both modes and both databases: `"hard delete"`, `"trash"` and `"unpublish"` also assert `body.expire` equals the slug tag, and `"rename"` that it equals the old slug tag only.

- [ ] **Step 3: Run** the unit suite. Expected: FAIL, `expire` is undefined.

- [ ] **Step 4: Implement**

`removed` is `operation === "delete" || !snapshots.includes(doc)`. `goneNames` gives `id` and `slug` of each snapshot when `removed`, only strings and numbers that are not empty; for a global its slug; otherwise the slugs of the older snapshots that differ from `doc.slug`. The dynamic check is `/\/\[[^/]+\](?=\/|$)/`, the strict pattern of Next.js, in `normalizePath` only, so the receiver never rejects a whole batch of an older sender. `batch.ts` uses `TargetSet` in place of its own merge functions.

- [ ] **Step 5: Run** unit, SQLite and Postgres suites and the lint. Expected: `# fail 0`, `# cancelled 0`.

- [ ] **Step 6: Commit** `test(payload-revalidate): run the suites with afterCommitPlugin and drop the Postgres schema`, then `fix(payload-revalidate): expire the tags of removed and renamed documents`

---

### Task 3: Lookups that fail loudly and leave the request alone

**Files:**
- Create: `src/lookups.ts`, `test/lookups.test.mjs`
- Modify: `src/revalidator.ts`, `src/visibility.ts` (reader types), `test/fixtures/config.mjs`, `test/integration/cases.mjs`

**Interfaces:**
- Produces:

```ts
// visibility.ts
export type MainReader = () => Promise<Record<string, unknown> | null>;
export type PublishedVersionsReader = (needed: 1 | 2) => Promise<Record<string, unknown>[]>; // 1 on an unpublish, 2 on a publish
// lookups.ts
export class LookupError extends Error {}                    // `cause` is the original error
export type Lookups = { readMain: MainReader; readPublishedVersions: PublishedVersionsReader };
export function collectionLookups(input: { req: PayloadRequest; collection: SanitizedCollectionConfig; id: string | number }): Lookups;
export function globalLookups(input: { req: PayloadRequest; global: SanitizedGlobalConfig }): Lookups;
```

- [ ] **Step 1: Write the failing tests**

`lookups.test.mjs`, with recorded calls of a stub:

```js
// readMain passes select { _status: true, updatedAt: true } to db.findOne and to db.findGlobal
// findVersions and findGlobalVersions get pagination: false, limit: needed, sort: "-updatedAt", depth: 0
test("a version lookup leaves the request as it was", …);
// the stub does what createLocalReq does: sets fallbackLocale, locale, context and query.depth on the req it gets
// after the call: req.fallbackLocale, req.locale, req.query.depth and the identity of req.context are unchanged
test("a rollback inside the lookup still clears the transaction of the request", …); // the stub deletes transactionID; it is gone on the real req
test("without a transaction a failed lookup is logged and the hook returns the document", …); // one revalidate.hook.failed
test("a rule that throws never fails the save", …);           // with transactionID set: resolves, one revalidate.hook.failed
```

Integration, both databases, both modes. `failOnce` replaces `payload.db.findVersions` for the one call whose `where` asks for `version._status`:

```js
test("a failed version lookup fails the save", …);
// live document, draft save, then failOnce and publish:
// await assert.rejects(payload.update(…), /lookup failed/); stored title is the old one; no request; the next update works
test("restoring a version sends the tags of the version that was live", …);
// publish va, vb, vc, save a draft, restore va → tags include p:va and p:vc, not p:vb; expire is ["p:vc"]
test("one autosave costs one read of the main row and no version read of ours", …); // count db.findOne calls with our select
test("a publish over a draft keeps query.depth, fallbackLocale and context for the next hook", …); // articles, a hook after ours records them
```

- [ ] **Step 2: Run** unit and SQLite suites. Expected: the save resolves, `p:vb` is sent, `query.depth` is 0.

- [ ] **Step 3: Implement**

The version lookup gets `isolateObjectProperty(req, ["fallbackLocale", "locale", "query", "context"])` from `payload`, then `query` on the wrapper becomes a shallow copy. `transactionID` is not in the list. Every read wraps its error in `LookupError`. The hook notes `Boolean(req.transactionID)` before it starts. When a `LookupError` arrives and there was a transaction, it throws `error.cause` and logs nothing, because Payload reports it; every other error is logged as today. The collection hook and the global hook share this in one function.

- [ ] **Step 4: Run** unit, SQLite and Postgres suites and the lint. Expected: `# fail 0`, `# cancelled 0`.

- [ ] **Step 5: Commit** `fix(payload-revalidate): fail the save when a lookup in its transaction fails`

---

### Task 4: The right snapshots

**Files:**
- Create: `src/localized.ts`, `test/localized.test.mjs`
- Modify: `src/visibility.ts`, `src/revalidator.ts`, `src/lookups.ts`, `test/fixtures/config.mjs`, `test/integration/cases.mjs`
- Test: `test/visibility.test.mjs`, `test/hooks.test.mjs`

**Interfaces:**
- Consumes: `Lookups` from Task 3.
- Produces: `flattenLocales<D extends Record<string, unknown>>(doc: D, fields: FlattenedField[], locale: string): D` in `localized.ts`. `resolveSnapshots` keeps its signature and its result.

- [ ] **Step 1: Write the failing tests**

`visibility.test.mjs`:

```js
test("a draft save of an unpublished document affects nothing", …);
// main { _status: "draft", updatedAt: T1 }, doc updatedAt T2, previousDoc draft → []; the versions are not read
test("an unpublish has the time of the main row and gives the last published version", …); // equal updatedAt, one as Date and one as ISO string
test("without updatedAt an unpublish is still found", …);
test("a draft previousDoc is never the public version, whatever isPublic says", …);
// isPublic: (d) => d.isActive === true; doc published slug new, previousDoc draft slug new, versions [new, old] → [doc, old]
test("a published previousDoc that a flag hides gives no snapshot", …);
```

`localized.test.mjs`: `{ slug: { fa: "a", en: "b" }, title: "t" }` with `slug` localized and locale `en` gives `slug: "b"` and keeps `title`; a missing locale gives `undefined`; a value that is already a string stays; the input object is not changed.

Integration, both databases, both modes. New fixture collections: `flags` (drafts, `isActive`, the `isPublic` of the README), `few` (drafts, `maxPerDoc: 3`), `items` with a relation `cat` to `cats`:

```js
test("autosaves after an unpublish send nothing", …);            // unpublish: one request; two draft saves and one autosave: none
test("a renamed draft of a flag-based collection sends the old slug", …); // tags f:new and f:old, expire ["f:old"]
test("restoring a localized version sends the slug that was live", …);    // a:lold and a:lnew, no "[object"
test("a pruned published version gives one warning", …);         // revalidate.version.pruned with collection and id; a first publish of a new document gives none
test("a write with select gives a warning when _status is missing", …);   // revalidate.document.stripped; with forceSelect none
test("a write with select gives the same warning when only slug is missing", …); // products without drafts; the old slug still expires
test("a rule that handles both shapes of a relation sends both categories", …); // typeof cat === "object" ? cat.id : cat → cat:1 and cat:2
test("globals: a draft save over a live version sends nothing, an unpublish expires settings, a draft save after it sends nothing", …);
```

- [ ] **Step 2: Run** the unit and SQLite suites. Expected: extra requests after the unpublish, `f:old` and `a:lnew` missing, no warnings.

- [ ] **Step 3: Implement**

In the draft branch return `[]` when both `updatedAt` values exist and differ as times. In the published branch look at `previousDoc._status === "draft"` before `isPublic(previousDoc)`. `flattenLocales` runs on `previousDoc` of a collection when `req.context.isRestoringVersion` is `true`, localization is on and `req.locale` is not `"all"`; it covers top-level fields of `collection.flattenedFields`. When a lookup gives fewer versions than `needed` and `maxPerDoc` is above 0, count with `payload.db.countVersions` or `countGlobalVersions`, and warn when the count has reached `maxPerDoc`: "No older published version is stored. If the document was public under other values, its old pages keep their cache". The `select` warning needs drafts in the config and `doc._status === undefined`; its message names `forceSelect`. The same warning, with or without drafts, for a `doc` without `slug` when `previousDoc` has one. Such a write keeps expiring the old slug (Task 2): with `select: { title: true }` the hook cannot tell an edit of the title from a rename, an unpublish or a trash, so comparing slugs only when `doc` has one would keep a removed page public.

- [ ] **Step 4: Run** unit, SQLite and Postgres suites and the lint. Expected: `# fail 0`, `# cancelled 0`.

- [ ] **Step 5: Commit** `fix(payload-revalidate): revalidate what was public before the write`

---

### Task 5: One batch per transaction, and `enqueue()`

**Files:**
- Create: `test/batch.test.mjs`, `test/clock.mjs`, `test/import-copy.mjs`
- Modify: `src/batch.ts`, `src/revalidator.ts`, `src/types.ts`, `esbuild.config.mjs` (entry `src/revalidator.ts`), `test/integration/cases.mjs`
- Test: `test/hooks.test.mjs`

**Interfaces:**
- Consumes: `transactionValue`, `runAfterCommit`, `isAfterCommitInstalled` of `@nexload-sdk/payload-hooks`; `TargetSet` from Task 2.
- Produces:

```ts
// types.ts, in Revalidator
/**
 * Adds targets to the batch of the current transaction, for example after a raw SQL write. Returns at once and never
 * throws. Invalid targets are dropped with a warning. Does nothing when `req.context.skipRevalidate` is `true`.
 */
enqueue(req: PayloadRequest, targets: Targets): void;
// test/clock.mjs
export async function advance(t, ms, step = 10): Promise<void>; // tick(step), then one setImmediate, until ms have passed
```

- [ ] **Step 1: Write the failing tests**

`batch.test.mjs`, with `afterCommitPlugin()` on the stub adapter of `hooks.test.mjs`:

```js
test("twenty request objects of one transaction give one batch", …);       // calls.length === 1, 20 tags
test("two loaded copies in one transaction both send their batch", …);     // importCopy("second"); both tags arrive
test("two revalidators in one transaction each send their own batch", …);
test("a hook that runs after the commit started still sends", …);          // a callback of runAfterCommit calls the hook with the same req
test("enqueue joins the batch of the hooks", …);                           // hook p:a, enqueue tags [products], commit → one call with both
test("enqueue does not hold up the commit", …);                            // the transport never answers; commitTransaction resolves
test("a rolled-back enqueue sends nothing", …);
test("enqueue without a transaction sends at once", …);
test("enqueue drops an invalid target with revalidate.target.dropped and keeps the rest", …);
test("enqueue does nothing with skipRevalidate and with enabled: false", …);
test("a request can be collected after its commit and after its rollback", …); // WeakRef, gc through v8.setFlagsFromString("--expose-gc")
test("without the plugin a second request object loses its batch after the cap, with a warning", …); // mock clock; revalidate.batch.dropped once
```

In `hooks.test.mjs` replace the wall clock of the two cap tests. Use `t.mock.timers.enable({ apis: ["setTimeout", "Date"] })` and a transport that never answers through `createRevalidatorWith`. Keep every present assertion and add the exact times:

```js
// "wait cap drops batch …": pending at 4,999 ms; at 5,000 ms flush resolves, revalidate.flush.timeout is logged, no batch.dropped;
//                           10 ms later revalidate.batch.dropped is logged once, and nothing was sent
// "F2: flush() bounds unawaited send()": pending at 4,999 ms, resolved at 5,000 ms, one warning
```

Integration, both databases, plugin mode: a raw SQL update of a product through the session of the transaction, with `enqueue(req, { tags: ["p:raw"] })`, sends one request after the commit, in which the receiver sees the new title; with `killTransaction` it sends none.

- [ ] **Step 2: Run** the unit suite. Expected: 20 calls instead of 1, the second copy replaces the first, `enqueue` is not a function.

- [ ] **Step 3: Implement**

Each batcher has one `const BATCH = Symbol("@nexload-sdk/payload-revalidate/batch")`. With a `transactionID` and the plugin:

```ts
const shared = transactionValue(req, BATCH, () => createTargetSet(empty, meta));
if (shared) { mergeTargets(shared, batch, meta); runAfterCommit(req, BATCH, () => start(shared)); }
else runAfterCommit(req, Symbol("…/late"), () => start(own));
```

`start` begins the send and returns nothing. In the second branch keep the present fallback for a `transactionID` promise that rejects: start once then. Remove `batcherSequence` and `entrySequence`. With `enabled: false`, `enqueue()` does nothing. Without a `transactionID`, or without the plugin, the present path by request object stays; it drops a batch when `Date.now() > deadline`, so a flush with the same deadline ends first. `flush()` starts with one `setImmediate` turn, so a callback that is already scheduled counts.

- [ ] **Step 4: Run** unit, SQLite and Postgres suites and the lint, then `test` and `test:sqlite` of `@nexload-sdk/payload-preset`. Expected: `# fail 0`, `# cancelled 0`. Run the two cap tests twenty times while another suite loads the machine: no failure.

- [ ] **Step 5: Commit** `fix(payload-revalidate): keep one batch per transaction in every copy`, then `feat(payload-revalidate): add targets to the transaction with enqueue`

---

### Task 6: One outgoing lane that merges, retries and ends

**Files:**
- Create: `src/lane.ts`, `test/lane.test.mjs`
- Modify: `src/sender.ts`, `src/types.ts`, `src/target-set.ts`, `src/batch.ts`, `src/revalidator.ts`, `src/testing.ts`, `esbuild.config.mjs` (entry `src/lane.ts`), `test/fixtures/config.mjs` (`retryForMs: 0` for the receiver that is down)
- Test: `test/sender.test.mjs`, `test/hooks.test.mjs`, `test/testing.test.mjs`

**Interfaces:**
- Consumes: `TargetSet`, `chunkBatch`, `advance`.
- Produces:

```ts
// types.ts
export type RevalidatorOptions = { /* as before */
  /** How long hooks and `enqueue()` keep trying to deliver, in milliseconds, after `retries` are used up. Default: `60_000`. */
  retryForMs?: number };
/** Resolves to `true` when nothing waits and nothing was given up meanwhile, to `false` otherwise. */
flush(options?: { timeoutMs?: number }): Promise<boolean>;          // in Revalidator, default 5_000
export type SendOutcome = { status: "sent" } | { status: "retry" | "failed"; error: unknown };
export type Transport = (batch: WireBatch, meta: BatchMeta, context: { attempt: number; canRetry: () => boolean }) => Promise<SendOutcome>;
// sender.ts
export const MAX_BACKOFF_MS = 5_000;
export function backoffMs(attempt: number): number;                 // min(200 * 2 ** (attempt - 1), 5_000) + 0..100
// target-set.ts: TargetSet gets traceIds: Set<string>, at most 10
// lane.ts
export const MAX_WAITING_TARGETS = 50_000;
export interface Lane { push(set: TargetSet): void; idle(): Promise<void>; readonly givenUp: number }
export function createLane(options: { transport: Transport; logger: Logger; retries: number; retryForMs: number; maxWaiting?: number }): Lane;
```

- [ ] **Step 1: Write the failing tests**

`lane.test.mjs`, on the mock clock:

```js
test("300 batches during one slow request become one more request", …);
// 22 distinct tags, the transport takes 200 ms: calls.length === 2, never two at a time, all 22 tags arrive
test("the first batch leaves in the same turn as the push", …);
test("a web app that is down for 30 s gets everything", …);         // batches at 0, 10 and 20 s; after 30 s all tags arrive; no failed entry
test("the lane gives up after 60 s, once, and keeps no timer", …);  // one revalidate.batch.flushed with outcome "failed"; size of the resources before === after; idle() resolves
test("a target that arrives late has its own 60 s", …);             // pushed at 50 s; the web app is back at 100 s; it arrives, the first one does not
test("a permanent error is not retried and the other chunks go on", …);
test("the chunk that fails goes to the end", …);                    // 120 tags, chunk 1 answers retry → the next request has tags 51 to 100
test("expire survives a merge with a chunk that failed", …);        // both orders
test("above the bound the oldest targets are dropped with a warning", …); // maxWaiting 10, 12 pushed behind a blocked request → revalidate.batch.dropped, reason "queue_full", tagCount 2
test("5,000 documents of one transaction all arrive", …);           // 10,002 distinct tags in one push: no drop, 201 requests, one at a time
test("a request carries the trace ID of its change, and a merged one lists all", …);
// getLogContext().traceId in the transport; revalidate.batch.flushed has traceIds for more than one
test("the lane does not run in the context of the request that started it", …); // no foreign log binding in the second request
test("a transport that throws counts as failed", …);
```

`sender.test.mjs`, on a local server:

```js
for (const status of [408, 429, 500]) // retries: 1 → 2 requests, then the rejection has this status
test("a refused connection is retried `retries` times", …);         // free port, retries: 2: two revalidate.request.retried, one failed; rejects
test("the deadline leaves no timer and no listener", …);            // process.getActiveResourcesInfo() "Timeout" count before === after, for success, failure and timeout
assert.throws(() => createRevalidator({ url, retryForMs }), TypeError); // NaN, -1, Infinity
assert.ok(backoffMs(20) <= 5_100);
```

`hooks.test.mjs`, with a server that accepts and never answers and the plugin on the stub adapter:

```js
test("a hanging web app holds up neither the commit nor the next save", …); // commitTransaction resolves; one open request for ten commits
assert.equal(await revalidator.flush({ timeoutMs: 50 }), false);            // one revalidate.flush.timeout
test("flush gives true when all is delivered and false when a batch was given up meanwhile", …);
```

- [ ] **Step 2: Run** the unit suite. Expected: 300 calls, no delivery after 30 s, `flush()` gives `undefined`.

- [ ] **Step 3: Implement**

The lane holds `Map<key, { target, expires, meta, traceIds, since, attempts }>`, with the key `t|tag` or `p|type|path`. `push` merges: a key that waits moves to the end with the new `since` and `attempts: 0`, and `expires` stays `true` once it is `true`. So the oldest targets, which the bound drops first, are those that nothing asked for again. A push into an idle lane starts the loop in the same turn. One round takes all that waits, splits it with `chunkBatch`, and sends the chunks one after another. `attempts` of a target goes up before its chunk is sent.

1. `sent` and `failed` end the targets of the chunk. `failed` adds to `givenUp`.
2. `retry` gives up the targets with `attempts > retries` and `now - since >= retryForMs`. It puts the rest back behind everything else, returns the chunks not yet sent to the front, and ends the round. The lane then waits `backoffMs(consecutive retries)`.

`canRetry()` is true while a target of the chunk would be kept. The sender logs `revalidate.request.retried` when it returns `retry` and `revalidate.request.failed` when it returns `failed`; a retryable error with `canRetry() === false` is `failed`. One `revalidate.batch.flushed` per round for what was delivered (`info`, `ok`) and one for what was given up (`error`, `failed`, first error).

The loop runs in `AsyncLocalStorage.snapshot()` from `createRevalidator`, each chunk inside `withLogContext({ traceId })` with the first trace ID of its targets, when it has one. The batcher takes the trace ID from `getLogContext()` in `add`. The deadline of a POST is an `AbortController` with an owned `setTimeout`, cleared in `finally` after the body is cancelled; a failed cancel does not change the result. `send()` keeps its own loop over `retries` and does not use the lane. With `enabled: false`, `flush()` gives `true`. Remove the second flush loop from `revalidator.ts`: one `flush` waits for polling entries, the lane and unawaited `send()` calls, and logs at most one timeout.

- [ ] **Step 4: Run** unit, SQLite and Postgres suites and the lint, then `test` and `test:sqlite` of `@nexload-sdk/payload-preset`. Expected: `# fail 0`, `# cancelled 0`.

- [ ] **Step 5: Commit** `feat(payload-revalidate): send merged batches one at a time and retry for a minute`

---

### Task 7: Final proof, documentation, skill and changesets

**Files:**
- Modify: `packages/payload-revalidate/README.md`, `docs/packages/PAYLOAD-SUITE.md` (section G and its table row), `apps/docs/src/content/docs/packages/payload-revalidate/{index,guides,api,optimization,agents}.mdx`, `apps/docs/examples/payload-revalidate.ts`, `skills/payload-revalidate/**`, `src/types.ts` (comments only)
- Create: `.changeset/payload-revalidate-expire.md`, `.changeset/payload-revalidate-delivery.md`, `.changeset/payload-revalidate-snapshots.md`

- [ ] **Step 1: Run the proof of Task 1 again** with new tarballs. This time the bodies come from `createRevalidator` with `hooks()` and `enqueue()` on a Payload app with SQLite and `afterCommitPlugin()`: delete, unpublish, rename and trash. Expected: the first read after `flush()` gives `true` shows the page as missing. Stop the app for 20 s during a save: after its start the change arrives.

- [ ] **Step 2: Measure coverage** with `--experimental-test-coverage --enable-source-maps` over unit and SQLite tests. Expected: at least 90 % of the lines of the package's own source. Add tests, or name in the report what a test cannot reach.

- [ ] **Step 3: Write the documentation** from the source. README and guides state:
  - what expires at once and what is served once more: the rule for tags that name a document, `Rules.expire` with a price example, `ctx.removed`, `Targets.expire`, and that a document whose URL comes from another field than `id` or `slug` needs `expire`
  - `200` means accepted: Next.js applies the change after the response. The default cache lives in one process, so several web replicas need a shared cache handler or one revalidator each
  - pages with `generateStaticParams`: the table, the condition and the advice of "Prebuilt pages" below. README, guide and skill all have them
  - the receiver remembers the last 1,000 expired tags of the process. A tag that expired once makes the next visitor wait at each later change. So a shared tag must not contain a bare ID or slug of another thing between separators: `tenant:1:catalog` expires when document `1` is deleted, and `shop:products` when a document with the slug `shop` goes. `tenant1:catalog` does not name the ID `1`. After a removal of more than 1,000 documents a later `"max"` can show an old entry of the first ones until its `revalidate` time
  - `enqueue()` for raw SQL, with a before and after of `runAfterCommit(req, key, () => revalidator.send(…))`; without `afterCommitPlugin()` it has the cap of 5 s, and nested calls must pass the same `req`
  - the lane: one request at a time, bound of 50,000 targets, `retryForMs`, `retries` for `send()` alone, the 60 s a script can stay alive, `flush()` and its result, and that `flushAfterCommit()` does not wait for the lane
  - a failed lookup fails the save when it runs in a transaction. Correct the sentence that hooks never fail a save
  - what a rule receives: a relation is an ID or a document (one line of code), `forceSelect` for `_status`, `deletedAt`, `updatedAt`, `slug` and every field that a rule reads (a write with `select` that leaves out the slug expires the old slug each time), localized fields inside groups after a restore
  - published versions are lost when `maxPerDoc` is smaller than the number of draft saves since the last publish. Correct the sentence about `maxPerDoc: 1`
  - paths: characters outside the safe set, `?` and `#` included, are encoded as part of the path; no query strings; a dynamic pattern needs `type`, and its route groups count; prefer tags with Cache Components
  - limits of the reading side: 128 tags for each `cacheTag()` call, 256 characters for each tag. Keep `/api/revalidate` out of the matcher of `proxy.ts`
  - the new events and fields: `revalidate.version.pruned`, `revalidate.version.uncounted`, `revalidate.enqueue.failed`, `revalidate.document.stripped`, `reason` of `revalidate.batch.dropped`, `expireCount`, `traceIds`, and the reasons `invalid_expire` and `unreadable_body`

  In the skill, update the decision flow, invariants, caveats, checklist and both references, and add one eval for a removed document that stays visible and one for a raw SQL write in a transaction.

  **Prebuilt pages.** Measured on Next.js 16.5.3 with `cacheComponents: true`, for a slug from `generateStaticParams`. One build, and a new server for each case; five reads after the `200`. A changed document gives the same result as a removed one.

  | Page reads `params` | `partialPrefetching` | `"max"` | `expire` | `expire` and the literal path | `expire` and the typed pattern |
  | --- | --- | --- | --- | --- | --- |
  | at the top | unset | old once | new at once | new at once | new at once |
  | inside `<Suspense>` | unset | old once | **old on all five reads** | **old on all five reads** | new at once |
  | at the top | `true` | old once | old once | old once | **HTTP 500 on all five reads** |
  | inside `<Suspense>` | `true` | old once | old once | old once | new at once |

  So "gone on the next request" holds for a page that was not built ahead, and for some prebuilt pages. The second row is worse than 1.1.0, where one read was enough. The advice, one of the two:

  - Set `partialPrefetching: true` in `next.config`, and do not send the typed pattern. The old page is shown at most once. This is the default advice: Next.js recommends the option for new projects.
  - Leave it unset, and return the typed pattern next to the tag: `paths: [{ path: "/product/[slug]", type: "page" }]`. This also refreshes the other pages of the pattern. Remove the pattern before you set `partialPrefetching: true`.

- [ ] **Step 4: Write the changesets**, each only for `@nexload-sdk/payload-revalidate`, `major`. Each break as before and after:

| Changeset | Before | After |
| --- | --- | --- |
| expire | a removed document stayed until its `revalidate` time | gone on the next request, which waits for the new page. For a slug from `generateStaticParams` it depends on `partialPrefetching`: name the condition here and link to the table in the README |
| expire | `revalidateTag(tag, "max")` for every tag | `{ expire: 0 }` for the tags in `expire` |
| expire | `/shop/[slug]` without `type` was sent and did nothing | dropped with a warning in a hook, `TypeError` in `send()` |
| delivery | one POST for each transaction, many at a time | one at a time, merged; `collection` and `id` of a log entry only when all are equal |
| delivery | hooks gave up in less than 1 s | they retry for 60 s; `retryForMs: 0` gives the old end |
| delivery | backoff doubled without a limit | at most 5 s between attempts |
| delivery | `flush(): Promise<void>` | `flush({ timeoutMs }): Promise<boolean>` |
| delivery | an own fake of `Revalidator` | needs `enqueue`; or use `createTestRevalidator()` |
| snapshots | a failed lookup was logged and the save was lost | the save fails |
| snapshots | draft saves of an unpublished document sent requests | they send none |
| snapshots | `createTestRevalidator().calls` had `{ tags, paths }` | also `expire` after a removal |

`payload-revalidate-expire.md` states the deploy order: **either order works, web first is better**. An old CMS with a new web app works as before. A new CMS with an old web app works too: the old receiver ignores `expire`, so a removed page stays until its cache time ends. The new behaviour starts when both run the new version, and each side can be rolled back alone.

One step has an order. The web app must be ready **before** the CMS starts to send `expire` when it has pages with `generateStaticParams` that read `params` inside `<Suspense>` and `partialPrefetching` is unset. With `expire` alone such a page keeps its build content; with 1.1.0 it was old for one read. The changeset has this as its own paragraph with the two ways out: deploy the web app with `partialPrefetching: true` first, or let the rules of the new CMS version return the typed pattern. It also warns that the typed pattern together with `partialPrefetching: true` gives HTTP 500 on a page that reads `params` at the top.

`payload-revalidate-delivery.md` shows the migration:

```ts
runAfterCommit(req, `stock:${id}`, () => revalidator.send({ tags })); // before: the commit waits for the request
revalidator.enqueue(req, { tags }); // after
```

- [ ] **Step 5: Verify.** `pnpm skills:check`, `pnpm skills:gen:check`, `node --test scripts/tests/packages.test.mjs scripts/tests/tasks.test.mjs scripts/tests/platform.test.mjs`, `pnpm exec changeset status --since=$(git merge-base HEAD main-6a5xa3)`, build, lint and `tsc --noEmit` of the package. Generate the docs data with `content:api:write` and `content:llms:write` of `apps/docs`, build the docs once through `heavy`, then restore `apps/docs/src/generated` and `apps/docs/public` with `git restore` and remove only new files of these two folders. Expected: all pass, and `git status` shows only the paths of this task.

- [ ] **Step 6: Commit** `docs(payload-revalidate): describe expiry, delivery and the limits`, then `chore(changesets): add the notes of payload-revalidate`
