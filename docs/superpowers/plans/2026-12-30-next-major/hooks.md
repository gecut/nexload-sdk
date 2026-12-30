# Hooks unit (payload-hooks, payload-preset) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A side effect or audit entry runs only for data that the database kept, in every process that starts Payload, and it can run without holding up the save.

**Architecture:** `afterCommitPlugin()` wraps `config.db.init`, so each adapter is instrumented when Payload creates it. One state object per live transaction holds its outcome, callbacks and values; the state goes away when the transaction ends. An `AsyncLocalStorage` record says in which transaction the current flow last wrote, which separates the documents of one bulk operation. The shared registry holds an object with methods, so two copies of version 4 work together.

**Tech Stack:** TypeScript 6, Payload 3.97 (Drizzle Postgres and SQLite adapters), `node:async_hooks`, `node:test`, esbuild through `@nexload-sdk/bundler`.

**Spec:** `docs/superpowers/specs/2026-12-30-next-major-design.md` (sections 4, 5 `payload-hooks` and `payload-db`, 6, 7, 8)

## Global Constraints

- Work only in `/home/user/wt/hooks` on `unit/hooks`. Change only `packages/payload-hooks`, `packages/payload-preset`, their docs and skills, and what a task names. Never change `packages/payload-db`, `payload-revalidate`, `seo`, `payment` or `sms`.
- Payload peer `>=3.95.0 <4.0.0`, developed on 3.97.0. `engines.node` stays `^22.23.5 || ^24.22.3 || >=26.13.1`. ESM only. Relative imports in `src` end in `.js`.
- R1: a deadline is an owned `setTimeout`, cleared in `finally`. R2: every in-memory registry has a documented bound. R5: a partial or failed result is never reported as success, and a log call never throws. R6: no SQL parameters, credentials or document data in logs.
- Test scripts do not build. `HEAVY=/tmp/claude-0/s/201295697200/scratchpad/bin/heavy`; unit tests: `$HEAVY pnpm exec turbo run test --filter=@nexload-sdk/payload-hooks --concurrency=2`. Never nest `heavy`. Set a long timeout.
- Postgres: `PAYLOAD_HOOKS_POSTGRES_URL=postgres://postgres@127.0.0.1:55432/nx_hooks`. Each suite creates its own schema and drops it.
- A test that boots Payload sets `typescript: { autoGenerate: false }`, and prints the plain line of `test/integration/fixture.mjs` before the boot.
- Before a log call or catch block, load `/home/user/wt/hooks/skills/logger/SKILL.md`. No `console.*`.
- Never skip, weaken or delete a test. Every fix has a test that failed first. Rerun a failed timing test alone before you judge it.
- Do not commit `apps/docs/src/generated` or `apps/docs/public`. No push, no publish, no edit of a `version` or a `CHANGELOG.md`. enola is not installed here.
- Commit only the paths of the task, with Conventional Commits. End each message with a blank line and exactly:
  `Co-Authored-By: Claude Opus 5.6 <noreply@anthropic.com>`
  `Claude-Session: https://claude.ai/code/session_0173SjJuyR3n6bYveCaP8ZU7`
- Public repository: comments and messages state the behaviour. No names of real shops, people or hosts. Plain, short English.

## Review Focus

1. A bulk edit of documents with versions, where another document's hook fails while a version is written: the document whose own row was rolled back must run no callback. (Task 3)
2. A request used again after its owner rolled back: callbacks of a new write must run. (Task 3)
3. The connection is lost just before COMMIT: the save rejects and no callback runs. (Task 2)
4. An adapter without `sessions` or `execute`, for example MongoDB or a stub: no probe, and callbacks run as before. (Task 2)
5. A callback that never settles while the process shuts down: `flushAfterCommit` returns `false` at its deadline and leaves no timer. (Task 4)

## Findings map

| Finding | Task |
| --- | --- |
| hooks-1 callbacks run after an aborted Postgres transaction | 2 |
| hooks-2 callbacks run for documents that a nested failure rolled back | 3 |
| hooks-3 writes throw when `onInit` was skipped or has not run | 1 |
| hooks-4 no background callbacks | 4 |
| hooks-5 a registration under an ended ID leaks | 2 |
| hooks-6 a rollback during COMMIT drops callbacks | 2 |
| hooks-7 `logOperation("afterChange")` replaces the document | 6 |
| hooks-8 audit has no user collection | 6 |
| hooks-9 audit has no globals | 6 |
| hooks-10 preset types under NodeNext | fixed by the foundation unit (`scripts/tests/packages.test.mjs`); Task 7 pins the preset's own types |
| hooks-11 nothing tracks running callbacks | 4 |
| hooks-12 the last-listed logger wins | 1, preset option in 7 |
| hooks-13 read entries have no user | 6 |
| hooks-14 draft saves look like other updates | 6 |
| critic-after-commit-key-collision, registry part | 4, audit part in 6 |

Test gaps of the area `hooks` are in the task of their code: 1 (`disableOnInit`, retry, later plugin, two loggers), 2 (aborted commit, ended ID, both races), 3 (bulk), 4 (failing callback without a transaction), 6 (`logOperation`, two auth collections, real auth, drafts, trash), 7 (NodeNext, logger never configured).

## Deferred

- A plugin-level `waitUntil` option (hooks-4, hooks-11). It is additive, no defect needs it, the consumer runs its own server, and the verifier's corrected fix leaves it out.

- **A new user after a hot reload in development.** Payload replaces the collections and keeps the adapter, so the `beforeChange` hook that tracks new users is missing until the process starts again. A callback of a new user whose nested call failed then runs with `callback_unverified`, instead of being dropped. A production process never reloads the config.
- **A swallowed SQL error in a transaction without a tracked write or a callback.** The plugin sends no check then, so a callback that is registered while that `COMMIT` is under way still runs. Only raw SQL and work that nobody awaits lead there.
- **The shared `require()` check of `scripts/tests/packages.test.mjs`** follows an `import()` to Payload and then leaves the entry out. That file belongs to the foundation. `with-transaction.test.mjs` has the check for this package.

## Decisions

- **`db.destroy()` does not wait for callbacks.** A callback may call it, and would then wait for itself. A script calls `flushAfterCommit(payload)` before `payload.destroy()`.
- **The registry key becomes `Symbol.for("@nexload-sdk/payload-hooks/after-commit/4")`.** The shape changes, so a copy of version 3 must not read it. It sees no installation and says so.
- **`onInit` stays as a second way to install**, for a plugin that replaces `config.db` later in the list.
- **Which transaction a write used** comes from `AsyncLocalStorage.enterWith` in the synchronous part of the wrapped adapter method. Payload awaits that method in the function that later runs the hooks, so the record reaches them and no sibling document. A probe on Payload 3.97 confirmed it for bulk update, versions, drafts, autosave and globals, on SQLite and Postgres, and on Node 22 also with `--experimental-async-context-frame`, the default of Node 24.
- **New users.** Payload writes a document of an auth collection one function deeper than any other. The installation therefore adds a `beforeChange` hook to each auth collection of the final config. It enters a record in the function that later runs the hooks, and the write completes that record in place.
- **Known limit:** An adapter write that a hook starts before its first `await` replaces the record of the document in Payload's hook loop. It looks the same as a nested save of another document, so it cannot be told apart. The README states it.

## File Structure

| Path under `packages/payload-hooks` | Responsibility |
| --- | --- |
| `src/after-commit.ts` | public functions and types; no state |
| `src/registry.ts` | the shared `globalThis` registry and the `AfterCommitInstance` interface |
| `src/instance.ts` | instruments one adapter: commit, rollback, destroy, registration, flush |
| `src/transactions.ts` | `TransactionState`, live states by ID, abort probe |
| `src/write-records.ts` | which transaction the current flow last wrote in |
| `src/callback-runner.ts` | runs callbacks safely, tracks running ones, background bound |
| `src/with-transaction.ts` | public `withTransaction` |
| `src/audit-plugin.ts`, `src/audit-entries.ts` | plugin and hooks; entry builders |
| `test/fake-payload.mjs` | the stub adapter of the unit tests, with and without `sessions` |
| `test/integration/cases.mjs` | cases that both database suites run |

---

### Task 1: Install with the database adapter

**Files:**
- Create: `packages/payload-hooks/src/{registry,instance,callback-runner}.ts`, `packages/payload-hooks/test/integration/install.test.mjs`
- Modify: `packages/payload-hooks/src/after-commit.ts`, `packages/payload-hooks/test/after-commit.test.mjs`

**Interfaces:**
- Produces:

```ts
// registry.ts
export type AfterCommitLogger = Pick<Logger, "error" | "warn">;
export interface AfterCommitInstance { readonly db: DatabaseAdapter; register(req: PayloadRequest, key: string, fn: AfterCommitCallback): void }
export function getInstance(payload: Payload): AfterCommitInstance | undefined;
export function setInstance(payload: Payload, instance: AfterCommitInstance): void;
// instance.ts
export function installAfterCommit(payload: Payload, db: DatabaseAdapter, log: AfterCommitLogger): void; // no-op when installed on this db
// after-commit.ts
export type AfterCommitPluginOptions = { logger?: AfterCommitLogger };
```

This task moves the present commit, rollback, destroy and registration code without changing it.

- [ ] **Step 1: Write the failing tests**

In `after-commit.test.mjs`, with a config `{ db: { name: "fake", init: () => adapter } }`:

```js
test("installs when Payload creates the adapter, before onInit", …);
// const db = config.db.init({ payload }); payload.db === undefined at this point
// assert.equal(isAfterCommitInstalled(payload), true); a callback runs after db.commitTransaction("tx1")
test("keeps the other properties of config.db", …);              // name, defaultIDType, allowIDOnCreate
test("the first-listed plugin gives the logger", …);             // two plugins; the failing callback is in the first logger only
test("onInit installs when a later plugin replaced config.db", …);
```

In `install.test.mjs`, on real SQLite, collection `orders` whose `afterChange` calls `runAfterCommit`:

```js
test("a write works with disableOnInit", …);                     // new BasePayload().init({ config, disableOnInit: true }); ran === [`${id}:new`]
test("a write works when getPayload is retried after a failed connect", …); // adapter.connect rejects once
test("a plugin listed later can write in its onInit before it calls the incoming one", …); // the row exists, the callback ran
```

- [ ] **Step 2: Run** the unit suite and `node --test --test-force-exit test/integration/install.test.mjs`. Expected: FAIL with `[payload-hooks] runAfterCommit requires afterCommitPlugin()`.

- [ ] **Step 3: Implement**

The plugin returns the config with `db: { ...config.db, init }` when `config.db` exists. `init(args)` calls the incoming `init`, then `installAfterCommit(args.payload, adapter, log)`, then returns the adapter. The incoming `init` runs first, so the first-listed plugin installs. `onInit` calls `installAfterCommit(payload, payload.db, log)` and then the incoming `onInit`. The doc comment of `isAfterCommitInstalled` says: true from the moment Payload creates its adapter.

- [ ] **Step 4: Run** the unit suite, both integration suites and `lint` of the package. Expected: `# fail 0`, `# cancelled 0`.

- [ ] **Step 5: Commit** `fix(payload-hooks): install the after-commit queue with the database adapter`

---

### Task 2: One state per transaction, and no callbacks for a transaction that did not commit

**Files:**
- Create: `packages/payload-hooks/src/transactions.ts`, `packages/payload-hooks/test/fake-payload.mjs`, `packages/payload-hooks/test/integration/cases.mjs`
- Modify: `packages/payload-hooks/src/instance.ts`, `packages/payload-hooks/test/after-commit.test.mjs`, `packages/payload-hooks/test/integration/{fixture,sqlite.test,postgres.test}.mjs`

**Interfaces:**
- Produces:

```ts
// transactions.ts
export type TransactionId = string | number;
export type TransactionState = {
  outcome: "open" | "committing" | "committed" | "rolledBack";
  committed?: Promise<void>;                              // the one COMMIT of this ID
  callbacks: Map<string, AfterCommitCallback>;
  started: Set<string>;
};
export interface Transactions {
  /** The state of a live transaction, created on first use; undefined when the ID has ended. */
  live(id: TransactionId): TransactionState | undefined;
  end(id: TransactionId): void;
  clear(): void;
}
export function createTransactions(db: DatabaseAdapter): Transactions;
/** Rejects when Postgres has aborted the transaction. Resolves without a query on every other adapter. */
export function assertNotAborted(db: DatabaseAdapter, id: TransactionId): Promise<void>;
// test/integration/cases.mjs
export async function runCases(t, { createDb, dialect });  // dialect: "sqlite" | "postgres"
```

- [ ] **Step 1: Write the failing unit tests**

`fakePayload({ sessions: true })` gives an adapter that behaves like Drizzle: `beginTransaction` adds to `sessions`, and `commitTransaction` and `rollbackTransaction` delete the session first and ignore an unknown ID.

```js
test("a rollback during COMMIT keeps the callbacks of a transaction that commits", …);      // ran === ["a"]
test("a rollback during a COMMIT that fails runs nothing", …);
test("two commits of one ID wait for one COMMIT and run the callbacks once", …);
// COMMIT is held open: after a tick ran === []; release; both promises resolve; ran === ["a"]
test("both callers see the failure of the one COMMIT", …);
test("a registration under an ended ID runs at once and stays nowhere", …);
// 1000 registrations after commit and 1000 after rollback; all ran; a later commit of the ID runs nothing
test("a registration while its transaction rolls back is dropped, with a warning", …);
test("a commit without an ID or with an ended one only reaches the adapter", …);
test("an aborted Postgres transaction drops the callbacks and still sends COMMIT", …);
// db.name = "postgres", session.db.execute rejects; ran === []; calls has "commit"
// one warning: { event: "payload-hooks.after_commit.transaction_aborted", callbacks: 2 }
test("a lost connection rejects the commit and runs nothing", …);  // execute and COMMIT both reject
test("no probe without callbacks, on other adapters, or without execute", …);               // execute count === 0; callbacks run
```

- [ ] **Step 2: Move the database cases into `cases.mjs`**

Move the four transaction cases of `sqlite.test.mjs` unchanged, so both suites run them; the two in `postgres.test.mjs` are the same cases. Keep `runs immediately without transactions` and run it on both (`transactionOptions: false` on Postgres). Add:

```js
"a COMMIT that fails runs nothing"
// break a DEFERRABLE INITIALLY DEFERRED foreign key inside the session; assert.rejects(commitTransaction(req)); ran === []; the row is gone
"a rollback and a commit at the same time agree with the data"
// Promise.all([db.commitTransaction(id), db.rollbackTransaction(id)]); ran.length === rows
"a registration with the ID of an ended transaction runs"
```

Postgres only, in `postgres.test.mjs`:

```js
"a swallowed SQL error drops the callbacks"               // a query on a missing table, caught; commit resolves; 0 rows; ran === []
"a bulk edit that breaks a unique index runs nothing"     // both rows keep their value; ran === []
"concurrent transactions run only their own callbacks"    // two open; commit one, roll back the other; ran === [first]
```

SQLite only: `"a second transaction that cannot begin leaves the first one alone"`. The begin rejects with `SQLITE_BUSY`, and the first transaction commits and runs its callback.

- [ ] **Step 3: Run** the unit suite, then `PAYLOAD_HOOKS_POSTGRES_URL=… node --test --test-force-exit test/integration/postgres.test.mjs`. Expected: the new cases FAIL; the bulk edit shows a callback for an unchanged row.

- [ ] **Step 4: Implement**

`live(id)` returns the stored state. Without one it returns `undefined` when the adapter has `sessions` and none for this ID; otherwise it creates the state. `register` runs the callback at once for an ended ID. When the state is `rolledBack` it drops the callback and logs a warning `payload-hooks.after_commit.callback_dropped` with `{ key, reason: "rolled_back" }`.

The commit and rollback wrappers pass a missing or ended ID straight to the adapter: Payload commits `undefined` after a nested rollback. For any other ID the commit wrapper creates the state if needed. If it is already `committing`, the wrapper awaits `committed` and returns, without the callbacks: awaiting them could make a callback wait for itself. Otherwise it sets `committing`. With callbacks waiting, it runs `assertNotAborted`; on a rejection it clears them, sets `rolledBack` and logs the warning with `callbacks` and `err`. Then it always calls the adapter. A rejection sets `rolledBack` and is rethrown. After the flush it calls `end(id)`.

`assertNotAborted` runs `execute("select 1")` on `db.sessions[id].db`, only when `db.name === "postgres"` and `execute` is a function. It runs when callbacks wait or a recorded write is part of the transaction, because a flow can register after another one commits (Task 3). The rollback wrapper leaves a `committing` state alone. Else it sets `rolledBack` before it calls the adapter, and calls `end(id)` when the adapter has settled. Guard each log call as `runSafe` does.

- [ ] **Step 5: Run** unit, SQLite and Postgres suites and lint. Expected: `# fail 0`, no skipped test with the URL set.

- [ ] **Step 6: Commit** `fix(payload-hooks): run no callback for a transaction that did not commit`

---

### Task 3: Tell the documents of one request apart

**Files:**
- Create: `packages/payload-hooks/src/write-records.ts`, `packages/payload-hooks/test/write-records.test.mjs`
- Modify: `packages/payload-hooks/src/{instance,registry}.ts`, `packages/payload-hooks/test/integration/{cases,fixture}.mjs`

**Interfaces:**
- Consumes: `Transactions`, `TransactionState` from Task 2.
- Produces:

```ts
// write-records.ts
export type LastWrite =
  | { known: true; state: TransactionState | undefined }    // this flow wrote; undefined: outside any transaction
  | { known: false; state: TransactionState | undefined };  // another flow of the request wrote last
export interface WriteRecords { lastWrite(req: PayloadRequest): LastWrite }
export function trackWrites(db: DatabaseAdapter, transactions: Transactions): WriteRecords;
```

- [ ] **Step 1: Write the failing database cases** in `cases.mjs`, for both databases

The fixture gets collections `orders`, `articles` (`versions.drafts.autosave`), `logs` (a required field, so an empty create fails) and `users` (auth), and a global `settings` with drafts. An `afterChange` hook on document 2 creates an invalid `logs` row with the same `req`. A `beforeChange` hook holds document 3 until the rollback is done, by awaiting a promise that the fixture resolves, not a timer. `callbacks` holds `${id}:${title}`; `warnings` holds the entries of the test logger.

```js
"bulk update: only documents that were saved run a callback"
// rows ["1:old", "2:old", "3:new"]; callbacks ["3:new"]; one warning event "payload-hooks.after_commit.callback_dropped" with key "order:1"
"bulk update with versions: the same"                     // articles
"bulk delete: a nested failure runs no callback for a row that came back"
"a swallowed nested failure drops the callbacks of a draft save, an autosave and a global"
"a field hook is covered too"                             // runAfterCommit in a field's afterChange
"a write after the owner rolled back runs its callback"   // killTransaction(req), then payload.create({ req })
"a callback without a new write after a rollback runs, with a warning"
// event "payload-hooks.after_commit.callback_unverified"
"a swallowed nested failure drops the callback of a new user"
```

- [ ] **Step 2: Write unit tests** in `write-records.test.mjs` on the stub adapter

```js
test("parallel flows on one request keep their own record", …);
test("a version write does not hide that the document's own write was rolled back", …); // updateOne, rollback, createVersion: outcome "rolledBack"
test("a flow that rolls back itself starts clean", …);
test("a record does not keep the request alive", { … }, …);     // node --expose-gc through a child process; WeakRef(req).deref() === undefined
```

- [ ] **Step 3: Run** both database suites. Expected: FAIL, callbacks for documents 1 and 3.

- [ ] **Step 4: Implement**

One `AsyncLocalStorage` lives in the shared registry, not one per Payload instance: Node 22 never releases an enabled one. A record is `{ token, state, doc, lookup }`. `token` is an object that a `WeakMap` gives each request, so the record does not hold the request.

`trackWrites` replaces these adapter methods with a function that is not `async`: it enters the record, then returns the original call. Methods: `create`, `updateOne`, `updateMany`, `deleteOne`, `deleteMany`, `upsert`, `createGlobal`, `updateGlobal`, `createVersion`, `updateVersion`, `createGlobalVersion`, `updateGlobalVersion`. A method that the adapter does not have is left out. A call without `req` records nothing. `state` is the live state of `req.transactionID`; a promise or an ended ID counts as no transaction. Also keep the last state per token, for `known: false`.

Two rules for versions:
- An autosave writes its version two calls deep. `findVersions` and `findGlobalVersions` run in the right function, so they enter a record with `lookup: true`, and the `updateVersion` or `updateGlobalVersion` that follows changes that record in place.
- `doc` is `collection:id` or `global:slug`. A version write or lookup of the same `doc` does not replace a record whose state is `rolledBack`.

The rollback wrapper clears the record of its own flow, in its synchronous part.

`recordWrite` completes the record when the ID resolves, just before the adapter reads its session, so a write that waits for its BEGIN is known too. The version that a save writes after its document does not replace the record. It ends that save: `doc` is cleared, so a version that a hook saves later for the same document has its own record. A read of the latest version, with which Payload starts an operation, clears `doc` in a copy for the same reason. `beginTransaction` notes in a copy of the record which transaction the flow began itself.

`register` looks at the write first. If the write is `known`, its state decides and not the ID of the request, which can belong to a sibling: `rolledBack` drops and warns `callback_dropped` with `{ key, reason: "rolled_back" }`; a live state queues; no state or an ended one runs at once. A transaction that the flow began after a write that was not lost takes the place of that state while the request has its ID. If the write is not `known`, the ID of the request decides: a live state queues, `rolledBack` drops, and without a live state the callback runs, with the warning `callback_unverified` and `{ key }` when the last write of the request was rolled back.

- [ ] **Step 5: Run** unit, SQLite and Postgres suites, the SQLite suite again with `NODE_OPTIONS=--experimental-async-context-frame`, lint, and the unit suites of `payload-revalidate` and `payment`. Expected: `# fail 0`.

- [ ] **Step 6: Commit** `fix(payload-hooks): run callbacks of a bulk write only for saved documents`

---

### Task 4: Unique keys, background callbacks, flush and transaction values

**Files:**
- Modify: `packages/payload-hooks/src/{after-commit,registry,instance,transactions,callback-runner}.ts`, `packages/payload-hooks/test/after-commit.test.mjs`, `packages/payload-hooks/test/integration/cases.mjs`

**Interfaces:**
- Produces, all exported from the package root:

```ts
/** A string deduplicates by text. A symbol belongs to its creator, so two copies of a package never replace each other's callback. */
export type AfterCommitKey = string | symbol;
export type RunAfterCommitOptions = { background?: boolean };                 // default false
export function runAfterCommit(req: PayloadRequest, key: AfterCommitKey, fn: AfterCommitCallback, options?: RunAfterCommitOptions): void;
export type FlushAfterCommitOptions = { timeoutMs?: number };                 // default 10_000
/** Waits for started callbacks. True when all settled, false at the deadline. */
export function flushAfterCommit(payload: Payload, options?: FlushAfterCommitOptions): Promise<boolean>;
/** One value per key for the life of the request's open transaction. Undefined without one. */
export function transactionValue<T extends object>(req: PayloadRequest, key: AfterCommitKey, create: () => T): T | undefined;
```

`payload-revalidate` needs `transactionValue` to collect all targets of one transaction in one batch, whatever `req` object carried them (finding `revalidate-batch-keyed-by-req-object`). It goes away with the transaction, so the batcher has nothing to clean up. The function lands here because that unit does not change this package.

- [ ] **Step 1: Write the failing tests**

```js
test("two symbol keys with one description both run", …);                    // also across two copies of the built package
test("a failing callback logs the description of its symbol key", …);        // entry.key === "batch"
test("a background callback does not hold up the commit", …);                // it waits on a promise; commit resolves; order ["a", "bg started", "b"]
test("a failing background callback is logged and causes no unhandled rejection", …);
test("a failing callback without a transaction is logged and causes no unhandled rejection", …);
test("with 100 background callbacks running, the commit awaits the next one", …);
test("flush waits for background, immediate and awaited callbacks and for those they start", …); // true
test("flush covers a commit whose later callbacks have not started", …);
test("flush gives false at the deadline and leaves no timer", …);            // timeoutMs 20; compare process.getActiveResourcesInfo()
test("flush does not wait for an open transaction", …);                      // true at once
test("flush refuses a timeout that a timer cannot hold", …);                 // 0, -1, NaN, 2 ** 31 -> RangeError
test("a transaction value is shared by request objects of one transaction and gone after its end", …);
test("a transaction value is undefined without a transaction, for an ended one and while callbacks run", …);
test("10,000 settled callbacks leave nothing behind", …);                    // flush resolves true; heap growth under 2 MB after gc in a child process
```

Database case: `"a background callback runs after the commit and sees the saved row"`. It reads with a new request; `flushAfterCommit` waits for it.

- [ ] **Step 2: Run** the unit suite. Expected: FAIL, `flushAfterCommit` is not exported.

- [ ] **Step 3: Implement**

`callback-runner.ts` holds one `Set` of running promises per instance: each immediate callback, each background callback and each whole flush of a commit. A promise removes itself when it settles. `MAX_BACKGROUND = 100`: above it, a background callback of a commit is awaited like any other, so load slows the writer and drops nothing. A callback without a transaction starts at once, whatever the count. `flushAfterCommit` loops over `Promise.allSettled` against one owned timer until the set is empty; without an installation it returns `true`. `transactionValue` and `runAfterCommit` throw the same error without the plugin. `transactionValue` treats a promise ID as no transaction. `AfterCommitInstance` gets `flush(timeoutMs)` and `value(req, key, create)`; the state gets `values`.

- [ ] **Step 4: Run** unit, SQLite, Postgres, lint. Expected: `# fail 0`.

- [ ] **Step 5: Commit** `feat(payload-hooks): add background callbacks, flush and symbol keys`

---

### Task 5: `withTransaction`

**Files:**
- Create: `packages/payload-hooks/src/with-transaction.ts`, `packages/payload-hooks/test/with-transaction.test.mjs`
- Modify: `packages/payload-hooks/src/index.ts`, `packages/payload-hooks/package.json` (dev dependency `"@nexload-sdk/payload-db": "workspace:*"`), `pnpm-lock.yaml` (only that link), `packages/payload-hooks/test/integration/cases.mjs`

**Interfaces:**
- Consumes: `withTransaction<T>(req: PayloadRequest, work: () => Promise<T>): Promise<T>` of `@nexload-sdk/payload-db`, as it is now; `assertNotAborted` from Task 2.
- Produces:

```ts
/** Runs `work` in the request's transaction and opens one when there is none. Rejects when the data was not saved. */
export function withTransaction<T>(req: PayloadRequest, work: () => Promise<T>): Promise<T>;
```

- [ ] **Step 1: Write the failing cases** for both databases

```js
"withTransaction commits, returns the value and then runs the callbacks"
"withTransaction rolls back and rethrows the same error"               // no row, no callback, req.transactionID === undefined
"a nested withTransaction joins and leaves the commit to the outer one"
"withTransaction rejects when a swallowed nested failure ended its transaction"
// work: create a row, payload.create(invalid, { req }).catch(() => {}), return 1
// assert.rejects(…, { message: "[payload-hooks] withTransaction: the transaction was rolled back before the work finished" })
// a joined call: "[payload-hooks] withTransaction: the transaction ended before the work finished", because it can have been committed
"withTransaction rejects when COMMIT fails"
"two parallel calls with their own requests are independent"           // Postgres only
"withTransaction rejects on a transaction that Postgres aborted"       // Postgres only; same message; error.cause is the probe's error
"withTransaction works without adapter transactions"                   // returns the value; the row is saved
```

Unit: `"no built file imports or names an internal package"` (same check as `packages/payment/test/unit/internal-deps.test.mjs`), and `"importing the package does not load payload"`: read the static imports of `dist/index.js` and its static chunks; none is `payload`.

- [ ] **Step 2: Run.** Expected: FAIL, `withTransaction` is not exported.

- [ ] **Step 3: Implement**

Add the dev dependency and run `pnpm install --offline`; check that `git diff pnpm-lock.yaml` has only the new link. Load the helper with `await import("@nexload-sdk/payload-db")` inside the function, so packages that use only `runAfterCommit` do not load Payload. Wrap `work`: read the resolved ID first; after `work`, reject when the adapter has `sessions` and this ID is gone. The call that opened the transaction also runs `assertNotAborted` and rejects with its error as `cause`. Both checks run inside the wrapped `work`, so the helper rolls back. Without an ID, only run `work`. It works without `afterCommitPlugin()`.

- [ ] **Step 4: Run** unit, SQLite, Postgres, lint and `node --test scripts/tests/packages.test.mjs`. Expected: `# fail 0`.

- [ ] **Step 5: Commit** `feat(payload-hooks): export withTransaction`

---

### Task 6: Audit entries that say who, what and in which state

**Files:**
- Create: `packages/payload-hooks/src/audit-entries.ts`, `packages/payload-hooks/test/log-operation.test.mjs`, `packages/payload-hooks/test/integration/audit.test.mjs`
- Modify: `packages/payload-hooks/src/{audit-plugin,log-operation}.ts`, `packages/payload-hooks/test/audit-plugin.test.mjs`

**Interfaces:**
- Consumes: `runAfterCommit` with a symbol key (Task 4).
- Produces:

```ts
export type AuditPluginOptions = {
  collections?: "all" | string[];
  exclude?: string[];
  globals?: "all" | string[] | false;   // default "all"
  operations?: AuditOperation[];
  skipDrafts?: boolean;                 // default false
  logger?: Pick<Logger, "info">;
};
```

New entry fields, each only when present: `userCollection` (string), `status` (`doc._status`, only a string). New event `payload.global.updated` with `{ event, global, operation: "update", userId, userCollection, status }` and message `Payload global updated`.

- [ ] **Step 1: Write the failing unit tests** in `audit-plugin.test.mjs`; the present exact-entry tests stay as they are

```js
test("entries name the collection of the user", …);        // change, delete, find, findByID, login, resetPassword
test("find and findByID name the user", …);                // userId 3, userCollection "staff"
test("a change names the status of the document", …);      // "draft", "published"; an object per locale is left out
test("a global update is logged after commit and not after a rollback", …);
test("globals: false, a list, and an unknown slug", …);     // throws 'auditPlugin: unknown global "missing"'
test("no global hook when operations has no update", …);
test("skipDrafts leaves out a draft save only", …);
// skipped: update, draft over draft. Logged: create, publish, draft over published, a change of deletedAt
test("two copies of the package in one transaction write both entries", …);
```

- [ ] **Step 2: Write the failing `logOperation` tests**: `beforeChange` returns `data`; `afterChange`, `afterDelete` and `afterRead` return `doc` also when `data` is present; without the value the result is `null`; one `info` entry with the collection slug.

- [ ] **Step 3: Write `audit.test.mjs`** on SQLite and, with the URL, on Postgres. Collections: `staff` and `services` (both auth), `docs` (`trash: true`, drafts with autosave), `items` (unique `code`); global `settings`.

```js
"login, forgotPassword and resetPassword give their events, without email or token"
// forgotPassword also writes one payload.document.updated for the user
"two users with one ID in two auth collections are told apart"     // userId 1 twice; userCollection "staff" and "services"
"a draft save, an autosave, a publish and a move to the trash each give one update with its status"
"a bulk update that is rolled back gives no entry"                 // the nested failure of Task 3; Postgres also the unique index
"updateGlobal gives one payload.global.updated"
"payload.create keeps the ID with logOperation(\"afterChange\")"
```

- [ ] **Step 4: Run.** Expected: FAIL in each new test.

- [ ] **Step 5: Implement**

Move the entry builders to `audit-entries.ts`; one helper `userFields(user)` returns `userId` and `userCollection`. `emit` uses `Symbol("nexload-audit")` for each entry and the counter goes away. A draft save is: operation `update`, `doc._status === "draft"`, `previousDoc._status === "draft"`, same `deletedAt`. Payload gives an unpublish that follows draft saves the same arguments, so `skipDrafts` leaves that out too; the doc comment and the README say so. Global reads are not logged. `logOperation` returns `args.data` only for `beforeChange`, else `args.doc`.

- [ ] **Step 6: Run** unit, SQLite, Postgres, lint. Expected: `# fail 0`.

- [ ] **Step 7: Commit** twice: `feat(payload-hooks): audit globals, users and document status`, then `fix(payload-hooks): keep the saved document in logOperation`

---

### Task 7: Preset options and gaps

**Files:**
- Modify: `packages/payload-preset/src/index.ts`, `packages/payload-preset/test/{preset,logger}.test.mjs`, `packages/payload-preset/test/integration/composition.sqlite.test.mjs`
- Create: `packages/payload-preset/test/types.test.mjs`

**Interfaces:**
- Consumes: `AfterCommitPluginOptions` (Task 1), `AuditPluginOptions` (Task 6).
- Produces: `NexloadPresetOptions.afterCommit?: boolean | AfterCommitPluginOptions`; the type `AfterCommitPluginOptions` is exported again from the preset.

- [ ] **Step 1: Write the failing tests**

```js
test("afterCommit options reach the plugin", …);             // { logger }: a failing callback is in that logger
test("afterCommit: true and no option install with the default logger", …);
test("the logger of the preset wins over a plugin listed later", …);   // preset, then afterCommitPlugin({ logger: other })
test("the default preset installs when Payload creates the adapter", …); // config.db.init({ payload })
test("payloadLoggerPlugin works when configureLogger was never called", …);
// child process with a clean registry: the config has options and no destination, and a pino built from it writes one line
test("the types resolve under NodeNext", …);
// ts.createProgram, strict, skipLibCheck: persianPlugin().notAThing gives TS2339; nexloadPreset({ afterCommit: { logger: 1 } }) is an error
```

Extend `composition.sqlite.test.mjs`: a global update gives one `payload.global.updated`; after the failed write in step 9 `flushAfterCommit(payload)` is `true` and nothing more ran.

- [ ] **Step 2: Run** `$HEAVY pnpm exec turbo run test test:sqlite --filter=@nexload-sdk/payload-preset --concurrency=2`. Expected: the option tests FAIL. The NodeNext and logger tests may pass, because they pin behaviour that already holds; say so in the report.

- [ ] **Step 3: Implement**: an object goes to `afterCommitPlugin(options.afterCommit)`; `true` and `undefined` call it without options. `audit` already passes `globals` and `skipDrafts` through.

- [ ] **Step 4: Run** both suites and lint. Expected: `# fail 0`.

- [ ] **Step 5: Commit** `feat(payload-preset): accept after-commit options`

---

### Task 8: Dependents, documentation, skills and changesets

**Files:**
- Modify: `packages/payload-hooks/README.md`, `packages/payload-preset/README.md`, `docs/packages/PAYLOAD-SUITE.md` (sections E and F and their table rows), `docs/packages/OVERVIEW.md` (row of `payload-hooks`), `apps/docs/src/content/docs/packages/payload-hooks/*.mdx`, `apps/docs/src/content/docs/packages/payload-preset/*.mdx`, `skills/payload-hooks/**`, `skills/payload-preset/**`
- Create: `.changeset/payload-hooks-after-commit.md`, `.changeset/payload-hooks-audit.md`

- [ ] **Step 1: Run the suites of the dependents.** One after another, on this tree: `test`, `test:sqlite` and `test:postgres` of `payload-revalidate`; `test` and `test:integration` of `seo`, `payment` and `sms`, with `PAYLOAD_REVALIDATE_POSTGRES_URL` and `SEO_POSTGRES_URL` set. Expected: `# fail 0`, `# cancelled 0`. Fix a failure in this package, not in theirs.

- [ ] **Step 2: Measure coverage** of `payload-hooks` and `payload-preset` with `--experimental-test-coverage --enable-source-maps` over unit and SQLite tests. Expected: at least 90 % of the lines of each package's own source. Add tests, or name in the report what a test cannot reach.

- [ ] **Step 3: Write the documentation** from the source. The README and the guides state:
  - installation with the adapter, so scripts and migrations have it; the first-listed logger is used
  - the outcome table: commit, rollback, failed COMMIT, aborted Postgres transaction, nested failure in a bulk write, ended ID, no transaction; and the four log events with their level
  - the known limit of direct adapter writes in a hook and the `callback_unverified` warning
  - the cost: one `select 1` per Postgres transaction that writes or has callbacks
  - symbol keys for library code, `background` with its bound of 100, `flushAfterCommit` before `payload.destroy()` and never inside a callback, `transactionValue`, `withTransaction`
  - one example that merges network work of many documents into one background callback per transaction
  - audit: globals, `userCollection`, `status`, `skipDrafts` and its limit; the event `payload.global.updated`

  Remove what is no longer true: "ran `onInit`" for `isAfterCommitInstalled`, "the first installation's `logger`", the sentence of the optimization page that write events run before the commit, `afterCommitPlugin (onInit)` in the preset diagram, and the present return order of `logOperation`. In the skills, update decision flow, invariants, caveats, `references/audit-events.md` and `references/api-contract.md`, and add one eval for `background` and one for a nested failure in a bulk write.

- [ ] **Step 4: Write the changesets.** `payload-hooks-after-commit.md` names `payload-hooks` and `payload-preset`, both `major`; so does `payload-hooks-audit.md`. Each break as before and after:

| Before | After |
| --- | --- |
| `afterCommitPlugin({ logger: { error } })` | `logger` needs `error` and `warn` |
| the last-listed `afterCommitPlugin()` gives the logger | the first-listed one does |
| installed in `onInit`; a script with `disableOnInit` threw | installed with the adapter |
| copies of version 3 and 4 | do not share an installation: update `payload-revalidate`, `payment` and the preset together |
| callbacks ran after an aborted Postgres transaction and for rolled-back documents of a bulk write | dropped, with a warning |
| a registration under an ended ID never ran | runs at once |
| `auditPlugin()` logs collections | logs globals too; `globals: false` turns it off |
| entries with `userId` | also `userCollection` and `status`; read entries have the user. An exact comparison of entries needs an update |
| `logOperation("afterChange")` returned `data` | returns `doc` |

  Then the additions, and the migration of an awaited network callback:

```ts
runAfterCommit(req, `tags:${id}`, () => sender.send(tags)); // before: the save waits for the request
runAfterCommit(req, `tags:${id}`, () => sender.send(tags), { background: true }); // after
```

- [ ] **Step 5: Verify.** `pnpm skills:check`, `pnpm skills:gen:check`, `node --test scripts/tests/packages.test.mjs scripts/tests/tasks.test.mjs scripts/tests/platform.test.mjs`, `pnpm exec changeset status`, build and lint of both packages. Generate the docs data with `content:api:write` and `content:llms:write` of `apps/docs`, build the docs once through `heavy`, then restore `apps/docs/src/generated` and `apps/docs/public` with `git restore` and remove only new files of these two folders. Expected: all pass, and `git status` shows only the paths of this task.

- [ ] **Step 6: Commit** `docs(payload-hooks): describe the after-commit guarantees and the audit fields`, then `chore(changesets): add the notes of payload-hooks and payload-preset`

---

### Final pass

- [x] `flushAfterCommit` counts a callback from its first turn on, so a call made there does not resolve to `true` at once.
- [x] `withTransaction` checks last whether its transaction is still open, so a rollback during the Postgres check rejects.
- [x] `skipDrafts` keeps the entry of a restored version.
- [x] `payload-preset` runs its composition suite on Postgres too: `test:postgres`, `PAYLOAD_PRESET_POSTGRES_URL` in `turbo.json`, `test.yml` and `BUILD-AND-RELEASE.md`, and the lockfile link of `@payloadcms/db-postgres`.
- [x] The texts about background callbacks, a request that is still beginning its transaction, and parallel calls match the code.
