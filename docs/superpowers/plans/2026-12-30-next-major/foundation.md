# Foundation (platform baseline and tooling) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Move the whole repository to the platform of the next major, ship ESM only, and leave every suite green so that the package units can start from this result.

**Architecture:** Nine tasks in a fixed order. First the red suites, then the bundler, then the ESM-only packages, then the test tasks, and only then the upgrades: compiler, linter, Payload and its peers. Repository-wide rules (export maps, peer ranges, CI coverage) are held by small `node:test` files in `scripts/tests/`, so a later unit cannot break them unseen.

**Tech Stack:** pnpm 10.26.0, turbo 2.11.18, esbuild 0.28.2, TypeScript 6.0.3, ESLint 10.17.0, `node:test`, Payload 3.97.0, Next 16.5.3, React 19.3.1, Zod 4.6.7, Astro 7.5.4.

**Spec:** [`docs/superpowers/specs/2026-12-30-next-major-design.md`](../../specs/2026-12-30-next-major-design.md): sections 3, 4, 5 "tooling", 6, 7 and 8.

**Inputs outside the repository:** findings `/tmp/claude-0/s/201295697200/scratchpad/find/foundation.json`; upgrade research `research-summary.txt` in the same folder. A scratch copy that built and tested the version set is at `/tmp/claude-0/s/201295697200/scratchpad/research/toolchain/full`. Read it, do not edit it, and do not copy its lockfile.

## Global Constraints

- Work only in `/home/user/wt/foundation` on `unit/foundation`. Never edit another worktree, the main checkout or the consumer repository.
- Platform values, verbatim from the design:
  - Payload peers (`payload`, `@payloadcms/*`): `>=3.95.0 <4.0.0`; develop on 3.97.0.
  - React peers (`react`, `react-dom`): `~19.0.9 || ~19.1.10 || ~19.2.9 || ^19.3.1`; develop on 19.3.1.
  - Next peers: `>=16.4.5 <17.0.0`; develop on 16.5.3. Zod peers: `>=4.6.0 <5.0.0`; develop on 4.6.7.
  - `engines.node`: packages with a Payload peer, optional or not, `^22.23.5 || ^24.22.3 || >=26.13.1`; all others `>=22.12.0`.
- ESM only. No TypeScript 7, no native `using` in published code, no new runtime dependency except `@daypicker/persian`.
- A package unit owns `Symbol.for` brands and behaviour changes. Here a package changes only as far as the platform needs.
- Never skip, weaken or delete a test to get green. A test that pins a removed CommonJS build is rewritten to pin the same promise for ESM.
- Before a log call, console call or catch block, load `/home/user/wt/foundation/skills/logger/SKILL.md`.
- The machine is shared. Run only the suites named in a step, with `--concurrency=2` for turbo. Rerun a failed timing test alone before you judge it. Stop only processes that you started.
- Postgres: `postgres://postgres@127.0.0.1:55432/nx_foundation` for every `*_POSTGRES_URL`. enola is not installed here; skip its steps.
- No push, no publish, no edit of a package `version` or of `CHANGELOG.md`. Commit only the paths of the task. Conventional Commits. End each message with a blank line and exactly:
  `Co-Authored-By: Claude Opus 5.6 <noreply@anthropic.com>`
  `Claude-Session: https://claude.ai/code/session_0173SjJuyR3n6bYveCaP8ZU7`
- Public repository: state behaviour in comments and messages, no names of real shops, people or hosts. Plain, short English.

## Review Focus

1. A CommonJS service on the new Node floor calls `require("@nexload-sdk/logger")`: it must load, with types. (Task 3)
2. Two installed copies of `logger` or `payload-hooks` run in one process: configuration and installation stay shared after code moves into shared chunks. (Task 3)
3. An admin page bundles `payload-fields` after splitting: each admin entry still starts with `"use client"`, and no chunk it reaches imports `payload`. (Task 2)
4. A Postgres suite runs through turbo with a variable that turbo does not know: today it is silently skipped. A missing declaration must fail a test. (Tasks 4 and 8)
5. A project extends `node.json` and also includes files outside `src`: the documented override must work on TypeScript 5.9 and 6.0. (Task 5)

## Findings map

| Finding | Task | Finding | Task |
| --- | --- | --- | --- |
| health-32 suite guide | 9 | tooling-12 preset gaps | 6; module doors deferred |
| tooling-03 rebuilds in tests | 4 | tooling-13 stale docs cache | 4 |
| tooling-04 payment and sms suites in CI | 8 | tooling-14 CI cache and timeout | 8 |
| tooling-05 hidden compiler errors | 2 | tooling-15 old platform in CI | 5, 7, 8 |
| tooling-06 no splitting in payload-fields | 2 | tooling-16 CommonJS types | 3 |
| tooling-07 `sideEffects` | 3 | tooling-17 copies in persian | 3 |
| tooling-08 presets on TypeScript 6 | 5 | tooling-18 declaration maps | 3 |
| tooling-09 preset paths | 5 | tooling-19 release order, timestamp | 2 (timestamp), 4 (order) |
| tooling-10 factory options | 6 | tooling-20 self lint, bundler docs | 4 (lint), 9 (docs) |
| tooling-11 doctrine verify | 6 | | |

Test gaps closed here: deadline cleanup (1); bundler (2); NodeNext types of `payload-preset` and every other package (3); preset matrix (5); factory options, changed files, module doors as they are today (6); consumer and compatibility scripts, payment and sms suites in CI (8).

## Deferred

- **tooling-12, second half: `server.ts` and `client.ts` as module doors.** Kind `api-gap`. Design section 6 allows it: the consumer already enforces these doors with its own rule, and no defect needs it. `ST-04` is a mandatory rule of the owner, and the verifier asks for the owner's decision before the checker changes. Task 6 pins today's behaviour.
- `react/no-unescaped-entities` has no replacement. The ESLint 10 parser already rejects a bare `>` or `}` in text; quotes are cosmetic.
- **tooling-04, rest: some integration suites do not run in full on Postgres.** Design section 5 asks for every suite on both databases; Task 8 does it for `payment` and `sms`, where the races are. Still open, for the unit that owns each package: `payload-operations` and `payload-preset` run only on SQLite; `payload-fields` has only the search key on Postgres, not the money, date, locale and slug cases; `payload-hooks`, `payload-schema` and `seo` have a Postgres suite with fewer cases than the one on SQLite. Reason: those units change the same test files, so a second fixture here would collide with their work. Checked once by hand with only the adapter replaced: the SQLite suites of the first three packages pass on Postgres. `payload-preset` must keep one schema name for the two boots of `sqlite.test.mjs`, because Payload pushes an unchanged schema only once per process.

### For the package units

- **payload-fields:** its source gives 8 `react-hooks` errors under the `react` preset (5 `refs`, 2 `preserve-manual-memoization`, 1 `set-state-in-effect`). The package lints with the base preset, so `pnpm lint` does not show them. The limit of `locale: "all"` on localized numbers is tested for collections, not for globals.
- **healthcheck-next:** the examples export `dynamic`, which Next.js refuses in a project with `cacheComponents`. The unit that makes the routes work there also changes the examples.
- **payment and sms:** `withDeadline` now refuses a time that a timer cannot hold, so a wrong `adapterTimeoutMs` fails each call. A check when the plugin or worker is created would report it earlier.
- **A new suite that boots Payload after a finished test** needs the wait and the plain line of the `seo` fixture. Without them the test runner can read the spinner of the schema push as a test result.

Not in this unit, so that nobody assumes it is done: the Next fixture app with `cacheComponents` (design section 7) needs the `seo`, `healthcheck-next` and `payload-revalidate` fixes; `AbortSignal.timeout` in `payload-operations` and `payload-revalidate` and the listener leak in `healthcheck` have findings in their own units; the published migration guide (section 8) is written from all changesets at the end.

## File Structure

| Path | Responsibility |
| --- | --- |
| `tools/bundler/index.js` | `buildPackage`: bundle, split, copy files, declarations, declaration check |
| `tools/bundler/test/` | tests of the bundler on small fixture packages in a temp folder |
| `scripts/tests/packages.test.mjs` | export maps, dist files, NodeNext types and `require()` of every published package |
| `scripts/tests/tasks.test.mjs` | every `test*` script has a turbo task, an environment list and a CI step; release order |
| `scripts/tests/platform.test.mjs` | peers, engines and documented ranges equal the platform matrix |
| `scripts/ci/set-payload-version.mjs` | rewrites the Payload family in the pnpm catalog, for CI only |
| `tools/eslint-config/src/jsx-rules.ts` | two small JSX rules that the replacement plugin does not have |
| `tools/typescript-config/test/presets.test.mjs` | each preset on TypeScript 5.9.3 and 6.0.3 |

---

### Task 1: Green baseline with an owned deadline

**Files:**
- Modify: `packages/plugin-kit/src/api/index.ts` (`withDeadline`), `packages/sms/src/testing/index.ts`, `packages/payment/src/testing/index.ts`
- Test: `packages/plugin-kit/test/unit/deadline.test.mjs`, `packages/sms/test/unit/mock-contract.test.mjs`, `packages/payment/test/unit/mock-contract.test.mjs`

**Interfaces:**
- Produces, unchanged signature: `withDeadline<T>(ms: number, run: (signal: AbortSignal) => Promise<T>, onTimeout: (ms: number) => Error): Promise<T>`. The signal aborts with `DOMException` name `TimeoutError`, so `isAbortLike` still recognises it.

Known state on Node 22.24.0: `plugin-kit` 10 cancelled, `sms` unit 2 cancelled, `payment` `server.test.mjs` 15 cancelled. The timer behind `AbortSignal.timeout` does not keep the process alive. The owned timer was tried during planning: it makes `plugin-kit` 27/27 and `server.test.mjs` 26/26. The two `sms` cancellations come from the test's own `AbortSignal.timeout(20)`.

- [ ] **Step 1: Add the failing tests to `deadline.test.mjs`**

```js
const timers = () => process.getActiveResourcesInfo().filter((name) => name === "Timeout").length;

test("withDeadline aborts the signal with a TimeoutError at the deadline", async () => {
  let signal;
  await assert.rejects(withDeadline(20, (given) => { signal = given; return new Promise(() => {}); }, () => new OwnError("TIMEOUT")));
  assert.equal(signal.aborted, true);
  assert.equal(isAbortLike(signal.reason), true);
});

test("withDeadline leaves no timer after success, failure or a synchronous throw", async () => {
  const before = timers();
  await withDeadline(60_000, async () => 1, () => new OwnError("TIMEOUT"));
  await assert.rejects(withDeadline(60_000, async () => { throw new Error("inner"); }, () => new OwnError("TIMEOUT")), /inner/);
  await assert.rejects(withDeadline(60_000, () => { throw new Error("sync"); }, () => new OwnError("TIMEOUT")), /sync/);
  assert.equal(timers(), before);
});

test("a rejection after the deadline is not an unhandled rejection", async (t) => {
  const seen = [];
  const onUnhandled = (error) => seen.push(error);
  process.on("unhandledRejection", onUnhandled);
  t.after(() => process.off("unhandledRejection", onUnhandled));
  await assert.rejects(withDeadline(10, () => new Promise((_, reject) => setTimeout(() => reject(new Error("late")), 30)), () => new OwnError("TIMEOUT")));
  await new Promise((resolve) => setTimeout(resolve, 60));
  assert.deepEqual(seen, []);
});
```

- [ ] **Step 2: Add the failing contract-runner test to both `mock-contract.test.mjs` files**

Name: `"runner reports an adapter that never answers"`. Collect the runner's test functions with a fake `t`, as the `sms` file already does. Use the package's mock adapter with its hanging method replaced: `send` for sms, `request` for payment, returning `new Promise(() => {})`. Enable `t.mock.timers.enable({ apis: ["setTimeout"] })`, start the fixture function, let microtasks run, call `t.mock.timers.tick(5_000)`, and assert:

```js
await assert.rejects(pending, /did not answer within 5000 ms/);
```

- [ ] **Step 3: Run to see them fail**

Run: `pnpm exec turbo run build --filter=@nexload-sdk/payment --filter=@nexload-sdk/sms && (cd packages/plugin-kit && node --test test/unit/deadline.test.mjs)`
Expected: cancelled tests and a timer count above `before`.

- [ ] **Step 4: Implement**

`withDeadline`: one `AbortController` and one `setTimeout`. The timer callback aborts with `new DOMException("The operation timed out.", "TimeoutError")` and rejects with `onTimeout(ms)`. `clearTimeout` runs in `finally`. Keep `Promise.resolve().then(() => run(signal))`, so a synchronous throw becomes a rejection.

Both contract runners wrap the adapter call in `withDeadline(5000, …, (ms) => new Error(`Adapter did not answer within ${ms} ms`))` from `@nexload-sdk/plugin-kit/api` and pass its signal as `ctx.signal`. In payment, `...fixture.ctx` still wins over the default signal. No public type may name `plugin-kit`; `internal-deps.test.mjs` checks this.

In the sms test, build the 20 ms signal from an `AbortController` and `setTimeout`, aborting with the same `TimeoutError`. Its assertion stays as it is.

- [ ] **Step 5: Run the suites**

Run after a rebuild: unit suites of `plugin-kit`, `sms` and `payment`, then `node --test --test-force-exit test/integration/*.test.mjs` in `packages/payment` and in `packages/sms`.
Expected: `# fail 0` and `# cancelled 0` in each.

- [ ] **Step 6: Commit** `fix(plugin-kit): end a deadline with an owned timer`

---

### Task 2: A bundler that reports, splits and repeats

**Files:**
- Modify: `tools/bundler/index.js`, `tools/bundler/package.json`, and `esbuild.config.mjs` of `payload-db`, `payload-editor`, `payload-fields`, `payload-operations`, `payload-preset`, `payload-schema`, `payment`, `plugin-kit`, `seal`, `seo`, `sms`
- Create: `tools/bundler/test/build-package.test.mjs`, `packages/payload-fields/test/closure.mjs`
- Modify tests that read one built file: `packages/payload-fields/test/{admin-harness,contracts.test,persian-adoption.test,validated-text-admin.test}.mjs`, `packages/seal/test/unit/entry-isolation.test.mjs`, `packages/seo/test/unit/package.test.mjs`, `packages/payment/test/unit/{contract,admin-config}.test.mjs`, `packages/sms/test/unit/contract.test.mjs`, `packages/plugin-kit/test/unit/cms.test.mjs`

**Interfaces:**
- Produces:

```js
/**
 * @param {{
 *   entryPoints: string[];
 *   cwd?: string;                          // default process.cwd()
 *   outdir?: string;                       // default "dist"
 *   esbuild?: import("esbuild").BuildOptions;
 *   extraBuilds?: import("esbuild").BuildOptions[]; // run after the main build, for example a browser entry
 *   copy?: Record<string, string>;         // source path -> path inside outdir
 * }} options
 * @returns {Promise<void>} rejects when bundling, copying or declarations fail
 */
export async function buildPackage(options)
```

- `createBundler` stays for the CommonJS packages until Task 3 removes it. Share its fixed parts now: the banner and the compiler call.

- [ ] **Step 1: Write `build-package.test.mjs`**

Each test creates a package in a temp folder inside `tools/bundler/node_modules/.cache/` (so `typescript` resolves) and removes it afterwards. Tests and assertions:

```js
test("a type error rejects with file, line and code", …);
// assert.rejects(buildPackage({ cwd, entryPoints: ["src/index.ts"] }), /src\/index\.ts\(1,14\): error TS2322/)
test("two builds of one source are byte-identical", …);          // compare every file of dist, maps included
test("the banner holds name and version only", …);               // first line === "// fixture v1.2.3"
test("shared code goes to one internal chunk", …);               // the marker text is in exactly one .js file, below internal/
test("a \"use client\" entry keeps its directive as first statement and chunks carry none", …);
test("dependencies and peer dependencies stay external, dev dependencies are bundled", …);
test("copy puts a file into outdir and a missing source rejects", …);
test("an extra build writes its own outfile", …);
test("only ESM is written", …);                                  // no .cjs, no .mjs
```

Add `"test": "node --test test/*.test.mjs"` to `tools/bundler/package.json`.

- [ ] **Step 2: Run** `pnpm -C tools/bundler test`. Expected: FAIL, `buildPackage` is not exported.

- [ ] **Step 3: Implement `buildPackage`**

Defaults: `bundle`, `format: "esm"`, `outbase: "src"`, `platform: "node"`, `target: "es2022"`, `sourcemap: true`, `splitting: true`, `chunkNames: "internal/[name]-[hash]"`, banner `// <name> v<version>`, externals from `dependencies` and `peerDependencies`. `options.esbuild` overrides them. Run the package's own compiler: resolve `typescript/bin/tsc` with `createRequire` from `cwd`, start it with `execFile(process.execPath, …)`, and on failure throw an `Error` whose message holds `stdout` and `stderr`. No `npx`, no shell, no timestamp, no console output on success.

Drop `esbuild-sass-plugin` and `createSSRStyleModule`: no package has a style source to compile, and `react-day-picker/style.css` stays external. Run `pnpm install --lockfile-only` and then `pnpm install`.

- [ ] **Step 4: Move the eleven ESM packages to `await buildPackage({ entryPoints: […], esbuild: { platform: "neutral" } })`**

Keep the entries and `platform` that each package has today, and their comments. `payload-editor` and `payload-fields` stay on platform `node`. `seo` replaces its `beforeExit` hook with `copy: { "src/payload/admin.css": "payload/admin.css" }`. `payload-operations` and `payload-schema` drop their own splitting options.

- [ ] **Step 5: Make the file-reading tests follow chunks**

`packages/payload-fields/test/closure.mjs` exports `readClosure(entryUrl): string`, the text of an entry and of every relative import it reaches, static or dynamic. The admin harness and the cell tests rewrite relative specifiers to file URLs, and keep replacing `react` and `@payloadcms/ui` inside chunks too, so a stubbed hook is never the real one. The other packages listed above check the closure where the claim is about the entry, with a local helper of the same shape. Add to `contracts.test.mjs`:

```js
test("every admin entry starts with \"use client\" and reaches no payload import", …);
test("the message table is built once", …); // one .js file in dist contains the English "Invalid date." table
```

- [ ] **Step 6: Verify**

Run: `pnpm build`, then the unit suite of the eleven packages, then `pnpm -C packages/seo test:integration`.
Expected: all pass. `git grep -n "createBundler" packages` lists only `healthcheck/*`, `logger`, `payload-hooks`, `payload-revalidate`, `persian`.

- [ ] **Step 7: Commit** `feat(bundler): report compiler errors, split shared code and build reproducibly`

---

### Task 3: ESM only, with declarations that resolve under NodeNext

**Files:**
- Modify: `package.json`, `esbuild.config.mjs`, `tsconfig.json` and `src/**` of `healthcheck/*`, `logger`, `payload-hooks`, `payload-revalidate`, `persian`; relative imports in `src/**` of `payload-fields`, `payload-preset`, `seo`; `tsconfig.json` and `package.json` of the remaining published packages; `tools/bundler/index.js`; root `package.json`
- Modify tests: every `dist/*.mjs` and `dist/*.cjs` path in the packages above
- Create: `scripts/tests/packages.test.mjs`, `packages/logger/test/copies.mjs`
- Test: `tools/bundler/test/build-package.test.mjs`

**Interfaces:**
- Produces: every published entry is `dist/**/*.js` with an export of the shape `{ types, import, default }`; `logger` keeps `browser`, `edge-light` and `worker` between `types` and `import`, now `./dist/index.browser.js`. `default` is what `require()` uses. `createBundler` no longer exists. Root script `test:repo`: `node --test scripts/tests/*.test.mjs`.

- [ ] **Step 1: Write `scripts/tests/packages.test.mjs`**, one subtest per package under `packages/**` that is not private:

```js
assert.equal(manifest.type, "module");
assert.equal("main" in manifest || "module" in manifest, false);
assert.equal(JSON.stringify(manifest.exports).includes('"require"'), false);
// each target in exports exists; dist has no .cjs, .mjs or .d.ts.map file
assert.ok(manifest.sideEffects === false || deepEqual(manifest.sideEffects, ["*.css"]));
```

Then for each package:
1. **Types.** Write `dist/.check/index.mts` (`import * as mN from "<specifier>"`) and `dist/.check/index.cts` (`import mN = require("<specifier>")`) for every JavaScript export, and run `tsc --noEmit --ignoreConfig` with module and resolution `NodeNext`, `strict`, `skipLibCheck`, `types: ["node"]`. Pass `--ignoreConfig` only from TypeScript 6 on. Exit code 0. Remove the folder in `finally`.
2. **Runtime.** For each export whose closure imports no `payload`, `@payloadcms/*`, `next` or `react`, a child process runs `require("<specifier>")` and gets the same names as `import()`.
3. **Unused import.** esbuild bundles `import { <name> } from "<root>"` without using it; the output holds no code. This proves `sideEffects`.

- [ ] **Step 2: Add the bundler test** `"a declaration with an extensionless relative import rejects"`: `src/index.ts` has `export * from "./other"`; expect `/dist\/index\.d\.ts: "\.\/other" has no file extension/`. Cover `import("./other").T` as well.

- [ ] **Step 3: Run both.** Expected: FAIL for all eleven dual packages, `payload-fields`, `payload-preset` and `seo`.

- [ ] **Step 4: Implement**

1. After the compiler step, `buildPackage` reads every `.d.ts` in `outdir` and rejects when a relative specifier does not end in `.js`, `.mjs`, `.cjs`, `.json` or `.css`.
2. Give every relative import in `src` its extension: `./x` becomes `./x.js`, a folder becomes `./x/index.js`. Use a throwaway script outside the repository that checks the file system. `logger`'s browser plugin must then match `./context.node.js`.
3. Move the eleven packages to `buildPackage`. `logger` passes its browser entry as one `extraBuilds` item with `outfile: "dist/index.browser.js"`. Then delete `createBundler`.
4. `payload-hooks` and `payload-revalidate` get `"type": "module"`. Remove `main`, `module`, top-level `types` and every `require` condition.
5. Add `"sideEffects": false` to `logger`, `payload-fields`, `payload-hooks`, `payload-preset`, `payment`, `seal`, `sms` and `healthcheck/*`.
6. Set `"declarationMap": false` in the `tsconfig.json` of each published package under `packages/`, not in the shared preset. Point `include` at `src` where it is `"."` today (`logger`, `payload-fields`, `payload-hooks`, `payload-preset`).

- [ ] **Step 5: Keep the shared-state promises for ESM**

A query such as `?shared-a` no longer gives a second copy once two entries share a chunk. `packages/logger/test/copies.mjs` exports `importCopy(name: string): Promise<module>`, which copies `dist` to `node_modules/.cache/copies/<name>` and imports it from there. Use it in every `?shared-*`, `?once`, `?early` and similar import. Rewrite, not remove:

- logger: `"configuration made in one copy is used by every other copy and by require()"`: three writers (first copy, second copy, `require("../dist/index.js")`) give lines with the same service and redaction.
- payload-hooks: `"two installed copies share installation"`: `runAfterCommit` of the second copy runs on the commit that the first copy's plugin installed. `payload-revalidate` gets the same change where it loads `index.cjs`.
- persian: `"every subpath loads with import and with require()"`.

- [ ] **Step 6: Verify**

Run: `pnpm build && pnpm test:repo`, then the unit suites of all changed packages, `pnpm lint --concurrency=2`, `pnpm skills:check`. The build rewrites the generated files of `apps/docs`; commit them with this task, and check `pnpm --filter docs test`.
Expected: all pass. For persian, the marker text of the digits module is in exactly one `.js` file (add this assertion to `exports.test.mjs`).

- [ ] **Step 7: Commit**, one per concern: `feat!: ship ES modules only`, `perf: mark packages free of side effects`, `build: leave declaration maps out of the packages`

---

### Task 4: Tests use the build that turbo made

**Files:**
- Modify: `turbo.json`, root `package.json`, every `package.json` with a `test*` script, `AGENTS.md`
- Create: `scripts/tests/tasks.test.mjs`

**Interfaces:**
- Produces turbo tasks: `test`, `test:types`, `test:tz`, `test:sqlite`, `test:integration`, `test:postgres`, `test:consumer`, `test:compat`, `test:compat:latest`. All depend on `build` and `^build`. A package unit that adds a suite uses one of these names, or adds a task and a CI step.
- One package alone: `pnpm exec turbo run test --filter=@nexload-sdk/<name>`.

- [ ] **Step 1: Write `scripts/tests/tasks.test.mjs`**

```js
test("no test script builds", …);              // no script named test* in packages/** or tools/* contains "build"
test("every test script has a turbo task that depends on build", …);
test("every *_POSTGRES_URL that a suite reads is in env of test:integration and test:postgres", …); // scan test and tests folders
test("the docs build reacts to the source of every documented package", …);
// turbo run build --filter=docs --dry=json: inputs of docs#build include packages/payment/src/index.ts and packages/logger/src/index.ts
test("eslint-config lints only after its own build", …); // dry run: "@nexload-sdk/eslint-config#lint" depends on "@nexload-sdk/eslint-config#build"
test("the release script versions, then builds and tests, then publishes", …);
```

The last test compares positions of `changeset version`, `pnpm build`, `pnpm test` and `changeset publish` in the text of `cublish`. It never runs the script.

- [ ] **Step 2: Run** `node --test scripts/tests/tasks.test.mjs`. Expected: FAIL in all six.

- [ ] **Step 3: Implement**

- Remove `pnpm build &&` from every `test*` script. `payload-editor` and `sms` keep their type checks inside `test`.
- `turbo.json`: the tasks above. `test:integration` and `test:postgres` list `PAYLOAD_HOOKS_POSTGRES_URL`, `PAYLOAD_SCHEMA_POSTGRES_URL`, `PAYLOAD_FIELDS_POSTGRES_URL`, `PAYLOAD_REVALIDATE_POSTGRES_URL`, `SEO_POSTGRES_URL` in `env`. Remove `globalPassThroughEnv`. The `test:consumer` and `test:compat*` tasks use `cache: false` and pass the proxy and certificate variables with `passThroughEnv`.
- `"@nexload-sdk/eslint-config#lint": { "dependsOn": ["build", "^build"] }`.
- `docs#build`: `inputs` with `$TURBO_DEFAULT$`, `$TURBO_ROOT$/packages/**/src/**`, `$TURBO_ROOT$/packages/**/package.json`, `$TURBO_ROOT$/tools/*/src/**`, `$TURBO_ROOT$/tools/*/package.json` and `$TURBO_ROOT$/skills/**`; `dependsOn` and `outputs` as in `build`.
- Root `test`: `turbo run test --concurrency=50%`. The reason for `--concurrency=1` was the rebuild that removed `dist` under a parallel test.
- `cublish`: `changeset && git add . && changeset version && pnpm install && pnpm build && pnpm test && changeset publish && git push --follow-tags`. Do not run it.
- `AGENTS.md`: in "Build / Lint / Verify", add the one-package command and say that `pnpm -C packages/<name> test` uses the `dist` that is there.

- [ ] **Step 4: Verify**

Run `pnpm test` twice with `--force`; then, with all five URLs set, `pnpm exec turbo run test:types test:tz test:sqlite test:integration test:postgres --concurrency=1`.
Expected: all pass, and the Postgres suites report passed, not skipped. If a parallel run fails and the same suite passes alone, find the shared state (port, folder, table name) and fix that.

- [ ] **Step 5: Commit** `perf(repo): run tests on the build that turbo made`

---

### Task 5: TypeScript 6, build tools and the two apps

**Files:**
- Modify: `pnpm-workspace.yaml`, `pnpm-lock.yaml`, root `package.json`, `tools/bundler/package.json`, `tools/eslint-config/{package.json,tsconfig.json}`, `tools/typescript-config/{base,node,react,next,vite,package}.json`, `packages/logger/tsconfig.json`, `packages/healthcheck/core/tsconfig.json`, `.changeset/config.json`, `apps/docs/{package.json,astro.config.mjs,playwright.config.mjs,examples/tsconfig.json}`, `apps/docs/src/components/starlight/*`, `apps/docs/src/generated/api-catalog.json`, `apps/docs/public/**` (generated), `apps/web/package.json`, `packages/payload-fields/test/schema.test.mjs`
- Create: `tools/typescript-config/test/presets.test.mjs`

**Interfaces:**
- Catalog: `typescript: 6.0.3`, `'@types/node': ^22.20.8`, `prettier: ^3.10.3`. Dev dependency of `typescript-config`: `"typescript-5": "npm:typescript@5.9.3"`, always run by its path.
- `node.json` and `react.json` set `"rootDir": "${configDir}/src"`; a project with files outside `src` sets its own `rootDir`.

- [ ] **Step 1: Write `presets.test.mjs`**, for `[5.9.3, 6.0.3]` × `[base, node, react, next, vite]`, each project in a temp folder inside `tools/typescript-config/node_modules/.cache/`:

```js
test("a project that only extends the preset finds its own src", …);  // node, react, next, vite: exit 0, no TS18003
test("node and react emit into the project's dist, without a src folder in it", …); // dist/index.d.ts exists, dist/src does not
test("own include plus types: [\"node\"] compiles process and node:fs", …);   // every preset
test("node.json with rootDir \".\" accepts a test file outside src", …);       // Review Focus 5
test("next.json includes the dev type folder", …); // --showConfig lists .next/dev/types
```

Add `"test": "node --test test/*.test.mjs"` to `tools/typescript-config/package.json`.

- [ ] **Step 2: Run** `pnpm -C tools/typescript-config test`. Expected: FAIL with TS18003 and, on 6.0.3, TS5011.

- [ ] **Step 3: Change the presets**

Use `${configDir}` in `include`, `exclude` and `outDir` of `node`, `react`, `next` and `vite`; add `rootDir` as above; add `${configDir}/.next/dev/types/**/*.ts` to `next.json`. Do not add `types` to `next.json`. `base.json` gets no path and no `rootDir`, because apps extend it with a wide `include`. In the three users of `base.json` that emit (`logger`, `healthcheck/core`, `eslint-config`) set `"rootDir": "./src"`, and in `logger` and `eslint-config` also `"types": ["node"]`.

- [ ] **Step 4: Upgrade compiler and build tools**

`typescript` 6.0.3, `esbuild` ^0.28.2 (bundler and eslint-config), `turbo` ^2.11.18, `prettier` ^3.10.3, `@changesets/cli` ^3.2.0, `vite` ^8.4.6. `.changeset/config.json`: `$schema` of `@changesets/config` 4.1.0; keep the other options. Private packages are then no longer versioned, which is intended. Add `--ignoreConfig` to the compiler arguments in `schema.test.mjs`. The doctrine bundle targets `node22`.

- [ ] **Step 5: Upgrade the docs app in one step**

`astro` ^7.5.4, `@astrojs/starlight` ^0.43.4, `starlight-theme-flexoki` ^0.3.0, `@astrojs/check` ^0.9.12, `@playwright/test` 1.66.1. In `pnpm-workspace.yaml`: override `'@astrojs/starlight>@astrojs/markdown-satteri': ^0.5.1`. `astro.config.mjs`: `compressHTML: true`. Playwright's server command: `pnpm exec astro preview --ignore-lock --host 127.0.0.1 --port 4328`. `examples/tsconfig.json`: delete `baseUrl` and put `../` before every `paths` target. Compare `src/components/starlight/starlight-toc.ts` with the file of Starlight 0.43.4 that it was copied from and take over upstream fixes. If the table of contents or the package hero looks different, set `scopedStyleStrategy: "where"`.

- [ ] **Step 6: Verify**

Run: `pnpm install && pnpm build && pnpm lint && pnpm test && pnpm test:repo`; `pnpm --filter docs content:api:write && pnpm --filter docs content:llms:write`; `pnpm --filter docs content:examples`; `pnpm --filter docs test`; `pnpm --filter docs build`; `pnpm -C apps/docs test:site`.
Expected: all pass; a second `content:api` finds the catalog current. If the browser of Playwright 1.66.1 cannot be downloaded here, run `node --test tests/built-routes.mjs`, use an installed Chromium through a local, uncommitted `executablePath`, and report which browser ran.

- [ ] **Step 7: Commit**: `build!: move the presets and the repository to TypeScript 6`, `build(docs): move to Astro 7 and Starlight 0.43`

---

### Task 6: ESLint 10 and correct presets

**Files:**
- Modify: `tools/eslint-config/package.json`, `tools/eslint-config/src/{base,node,react,nextjs,payload,factory}.ts`, `tools/eslint-config/src/doctrine/cli.ts`, `pnpm-workspace.yaml`, `pnpm-lock.yaml`, and the package sources that the new rules report
- Create: `tools/eslint-config/src/jsx-rules.ts`, `tools/eslint-config/test/presets.test.mjs`
- Test: `tools/eslint-config/test/{doctrine-cli,doctrine-check}.test.mjs`

**Interfaces:**
- Produces: `nodeGlobalsConfig: Linter.Config` from `node.ts`, exported from the root; `NexloadConfigOptions.files` works. Peer `eslint: ^10.4.0`. `engines.node: ^22.13.0 || >=24`, because ESLint 10 and `eslint-plugin-unicorn` 81 do not support 22.12.
- Dependencies: `@eslint/js` ^10.0.1, `typescript-eslint`, `@typescript-eslint/parser` and `@typescript-eslint/eslint-plugin` ^8.79.0, `eslint-plugin-unicorn` ^81.0.2, `@eslint-react/eslint-plugin` ^5.30.10, `eslint-plugin-react-hooks` ^7.1.1, `@stylistic/eslint-plugin` ^6.1.2, `eslint-plugin-perfectionist` ^5.14.0, `eslint-plugin-turbo` ^2.11.18, `eslint-config-prettier` ^10.2.0, `@next/eslint-plugin-next` ^16.5.3, `globals` ^17.15.1. Catalog `eslint: ^10.17.0`. `eslint-plugin-react` goes away.

- [ ] **Step 1: Write `presets.test.mjs`** with `ESLint` and `overrideConfigFile: true`. Table of source text and expected rule IDs, run for the react and the next preset on a `.jsx` file:

| Case | Expected rule |
| --- | --- |
| list item without key | `@eslint-react/no-missing-key` |
| `this.state.x = 1` | `@eslint-react/no-direct-mutation-state` |
| component defined inside a component | `@eslint-react/no-nested-component-definitions` |
| `children` prop | `@eslint-react/jsx-no-children-prop` |
| fragment around one element | `@eslint-react/jsx-no-useless-fragment` |
| `dangerouslySetInnerHTML` with children | `@eslint-react/dom-no-dangerously-set-innerhtml-with-children` |
| `findDOMNode()`; result of `render()`; `class=` | `@eslint-react/dom-no-find-dom-node`; `dom-no-render-return-value`; `dom-no-unknown-property` |
| `ReactDOM.render`, `ReactDOM.hydrate`, `componentWillMount` | `@eslint-react/dom-no-render`; `dom-no-hydrate`; `no-component-will-mount` |
| `<Foo />` without import | `no-undef` |
| `Foo` used only in JSX | no `no-unused-vars` |
| the same prop twice; `ref="name"` | `nexload-jsx/no-duplicate-props`; `nexload-jsx/no-string-refs` |
| `<div></div>` | `@stylistic/jsx-self-closing-comp` |
| hook in a condition | `react-hooks/rules-of-hooks` |

Factory and base tests:

```js
// next.config.mjs with process.env and Buffer
{ next: true, node: true }, { react: true, node: true }, { payload: true, node: true } // no no-undef
{ node: true, files: ["src/**"] }  // a rule applies to src/a.mjs and not to other/a.mjs; the ignores stay global
{ rules: { "no-debugger": "off" }, ignores: ["gen/**"] } // both take effect
// base, on a .ts file with project service: a top-level test(), it(), describe() or suite() from node:test is no
// floating promise; a plain `Promise.resolve()` statement still is
// base: console.warn and console.error report no-console
```

- [ ] **Step 2: Add doctrine tests**

`doctrine-cli.test.mjs`, for `verify --base <ref>`: a file added after the base and deleted uncommitted does not hide a `debugger` finding in another file; a committed file with a Persian name that breaks `ST-06` is reported with exit 1; a renamed file is checked under its new name. `doctrine-check.test.mjs`: `checkImport` reports `ST-04` for `@/modules/orders/server` and `@/modules/orders/client` (today's rule, see Deferred).

- [ ] **Step 3: Run** `pnpm exec turbo run test --filter=@nexload-sdk/eslint-config`. Expected: the new tests FAIL.

- [ ] **Step 4: Implement**

- `react.ts`: replace the plugin and its `settings`; rules at `error` as in the table, plus `no-component-will-receive-props`, `no-component-will-update` and `dom-no-use-form-state` for the old `no-deprecated`. `jsx-rules.ts` exports a plugin named `nexload-jsx` with the two rules; `no-string-refs` reports a string literal as `ref`. Drop `no-is-mounted` (only `createClass` had it).
- `base.ts`: `"no-console": "error"`; `no-floating-promises` with `allowForKnownSafeCalls: [{ from: "package", package: "node:test", name: ["test", "it", "describe", "suite"] }]`; rename `unicorn/prevent-abbreviations` to `unicorn/name-replacements` (still off); `unicorn/filename-case` with `checkDirectories: false`, so folder names in a consumer do not start to fail.
- `factory.ts`: always push `nodeGlobalsConfig` when `options.node` is set. With `files`, scope every composed config object through `defineConfig` of `eslint/config` and its `extends`, except the global ignores and the user's own configs. Replace the deprecated `tseslint.config` with `defineConfig` in all presets.
- `cli.ts`: git calls that return paths use `-z`; drop paths for which `existsSync` is false.

- [ ] **Step 5: Fix what the new lint reports**

Known: `unicorn/prefer-default-parameters` in `healthcheck/core/src/core/manager.ts`, `payload-hooks/src/audit-plugin.ts`, `seal/src/payload/sealed-credentials-field.ts`, `payload-schema/src/fields/index.ts`, `healthcheck/next/src/index.ts` (two), `payload-fields/src/admin/validated-text-field.tsx`, `payload-fields/src/date/index.ts`. Do not use `--fix`. A default does not replace `null` or `||`: take a default only where the value is `undefined` or present. Otherwise keep the meaning with a named expression, or disable the line with the reason. Do not disable `no-console` in package sources; only `logger` has it off in its own config.

- [ ] **Step 6: Verify**

Run: `pnpm install && pnpm build && pnpm lint && pnpm exec turbo run test && pnpm skills:check && pnpm skills:gen:check`.
Expected: 0 lint errors and no new warning kind; all tests pass.

- [ ] **Step 7: Commit**: `feat(eslint-config)!: move to ESLint 10 and @eslint-react`, `fix(eslint-config): apply node and files options, check renamed and non-ASCII files`, and one `refactor:` commit for the package edits

---

### Task 7: Payload 3.97, Next 16.5, React 19.3, Zod 4.6 and Day Picker 10

**Files:**
- Modify: `pnpm-workspace.yaml`, `pnpm-lock.yaml`, root `package.json`, every `package.json` under `packages/` and `tools/`, `apps/docs/package.json`, `packages/payload-fields/src/admin/jalali-date-field.tsx`, `packages/payload-fields/test/{admin-harness.mjs,jalali.test.mjs,jalali-admin.test.mjs}`, `packages/payload-fields/test/integration/sqlite.test.mjs`, `packages/payload-editor/test/consumer-smoke.mjs`, `packages/payload-schema/tests/consumer-smoke.mjs`
- Create: `scripts/tests/platform.test.mjs`

**Interfaces:**
- Produces: all platform versions live in the pnpm catalog (`payload`, each used `@payloadcms/*` package, `next`, `react`, `react-dom`, `@types/react`, `@types/react-dom`, `zod`), and packages use `catalog:`. A version switch is one edit there; Task 8 relies on it.

- [ ] **Step 1: Write `platform.test.mjs`**

One constant holds the values of "Global Constraints". For each manifest under `packages/`: every Payload, React, Next and Zod peer equals its range; `engines.node` equals the Payload range when `peerDependencies` has `payload`, else `>=22.12.0`; no `devDependencies` entry of these families has a literal version. The catalog holds 3.97.0 for the Payload family, 16.5.3, 19.3.1 and 4.6.7. The root `engines.node` is the Payload range. `@nexload-sdk/payload-schema` in `payload-fields` is a `workspace:^` peer, so 3.x and the next major cannot be mixed.

- [ ] **Step 2: Run** `node --test scripts/tests/platform.test.mjs`. Expected: FAIL in every package.

- [ ] **Step 3: Upgrade**

Set catalog, peers and engines. Add `@types/react` to the dev dependencies of `payload-editor` and `payload-preset`. In `pnpm-workspace.yaml` add `peerDependencyRules.ignoreMissing: [monaco-editor]` and `strictPeerDependencies: true`. `payload-fields` depends on `react-day-picker` `10.0.3` and `@daypicker/persian` `10.0.3`, both exact, because they must stay on one version; import `DayPicker`, `enUS`, `faIR` and `getDateLib` from `@daypicker/persian`. The style import stays `react-day-picker/style.css`.

Smoke scripts: `payload-editor` `test:consumer` 3.97.0, `test:compat` 3.95.0, `test:compat:latest`; `payload-schema` `test:consumer` 3.97.0 with Zod 4.6.7, `test:compat` 3.95.0 with Zod 4.6.0, `test:compat:latest` `latest latest`. Their default arguments follow, and the packed consumer uses TypeScript 6.0.3.

- [ ] **Step 4: Pin the upstream limit of localized numbers**

On Payload 3.90 and later, an update with `locale: "all"` is refused when the collection has a localized number field that holds a value, also for Payload's own `number` field and also when the update does not touch it. In the test ``'a localized value with `locale: "all"`'``:

- Move `price` to a second collection, so the date part keeps every assertion it has. Add that `{ day: { fa, en } }` sent with `locale: "all"` is read back for both locales.
- New subtest `"Payload refuses locale \"all\" on a localized number field"`: with `moneyField` and with a plain `{ type: "number", localized: true }`, `save({ note: "…" })` rejects with a `ValidationError` for exactly that field; the stored amounts stay `{ fa: 5, en: 6 }`; an update per locale (`locale: "fa"`, then `"en"`) stores both.
- Keep the `UNREADABLE_ENTRY` and `NaN` refusals for `price`.

- [ ] **Step 5: Verify**

Run: `pnpm install` (exit 0, no peer warning), `pnpm build`, `pnpm lint`, `pnpm test`, `pnpm test:repo`, then with all URLs set `pnpm exec turbo run test:types test:tz test:sqlite test:integration test:postgres --concurrency=1`, then `test:consumer` and `test:compat` of both smoke packages, then the docs checks of Task 5 Step 6.
Expected: all pass. Since 3.95.0 a failed COMMIT is an error, so an `SQLITE_BUSY` that shows up now was a lost write before. Correct the fixture or the code that causes it; do not catch it in the test.

- [ ] **Step 6: Commit**: `feat!: require Payload 3.95, Next 16.4.5, Zod 4.6 and current Node`, `feat(payload-fields)!: move to react-day-picker 10`, `test(payload-fields): pin the limit of locale "all" on localized numbers`

---

### Task 8: CI covers every suite, both databases and the peer range

**Files:**
- Modify: `.github/workflows/test.yml`, `.github/workflows/docs.yml`, `turbo.json`, `packages/{payment,sms}/package.json`, `packages/{payment,sms}/test/integration/fixture.mjs`, `scripts/tests/tasks.test.mjs`
- Create: `scripts/ci/set-payload-version.mjs`, `scripts/tests/set-payload-version.test.mjs`
- Delete: `.github/scripts/payload-schema-compat.sh` (nothing calls it, and it calls a script that does not exist)

**Interfaces:**
- Produces: script `test:postgres` in `payment` and `sms`: the same files as `test:integration`, run with `NEXLOAD_TEST_DB=postgres` and `--test-concurrency=2`. The fixtures then read `PAYMENT_POSTGRES_URL` or `SMS_POSTGRES_URL` and throw `Error("<NAME> is not set")` when it is empty. Later units put their race tests into these files and get both databases.
- `setPayloadVersion(workspaceYaml: string, version: string): string` and the command `node scripts/ci/set-payload-version.mjs <version|latest>`.

Tried during planning on Payload 3.86.0 with Postgres 16: all 185 payment and 61 sms integration tests pass when only the adapter changes.

- [ ] **Step 1: Extend the tests**

`tasks.test.mjs`: each script name `test:*` found in a package is run by a `turbo run` step of `test.yml`; each `*_POSTGRES_URL` a suite reads is in `env` of the integration job; every job has `timeout-minutes`; `test.yml` names Node 22 and 24 and Payload `3.95.0`; both workflows restore `.turbo/cache`. `set-payload-version.test.mjs`: only `payload` and `@payloadcms/*` lines of the catalog change; comments and other entries stay byte-identical; an unknown version format rejects.

- [ ] **Step 2: Run** `pnpm test:repo`. Expected: FAIL.

- [ ] **Step 3: Both databases in the payment and sms fixtures**

Use `postgresAdapter({ pool: { connectionString }, schemaName })` with a random schema name per boot, transactions always on (`transactions: false` counts only for SQLite, where libsql needs it), and drop the schema after `payload.destroy()`. Add `@payloadcms/db-postgres` (`catalog:`) to their dev dependencies and the two variables to `turbo.json`. Check table access in `setColumns`, `card-to-card.test.mjs`, `server.test.mjs` and `verify-helpers.mjs`.

- [ ] **Step 4: Rewrite `test.yml`**

- `unit`, matrix Node 22 and 24, 30 minutes: install, `turbo run build --filter='!docs'` (the demo app stays in), lint, `skills:check`, `audit-reasoning-skills`, `test:repo`, `turbo run test test:types test:tz`.
- `integration`, 40 minutes, service `postgres:17`, all seven URLs, matrix `include`: Node 22 with the locked Payload, Node 24 with the locked Payload, Node 22 with Payload 3.95.0, and only on schedule or manual start Node 24 with `latest`. A row with a version runs `set-payload-version.mjs` and `pnpm install --no-frozen-lockfile`. Then `turbo run test:sqlite test:integration test:postgres --concurrency=1`.
- `consumer`, 20 minutes: `turbo run test:consumer test:compat`; `test:compat:latest` only on schedule.
- Triggers: today's, plus `workflow_dispatch` and a weekly `schedule`. Cache `.turbo/cache` with `actions/cache`, key `turbo-${{ runner.os }}-node${{ steps.node.outputs.node-version }}-${{ github.sha }}` (the installed version, because turbo does not hash it) and a prefix restore key. `docs.yml` gets the same cache.

- [ ] **Step 5: Prove what can be proven here**

- `turbo run test:postgres --filter=@nexload-sdk/payment --filter=@nexload-sdk/sms --concurrency=1` passes, and without the URL it fails with the message above.
- In a copy of the tree in the scratchpad folder: set Payload 3.95.0, install, build, and run `test:sqlite` and `test:integration`. Remove the copy.
- With `/opt/node24/bin` first in `PATH`: `pnpm test --force`.
- Report that the workflow itself was not run.

- [ ] **Step 6: Commit**: `test(payment,sms): run the integration suites on Postgres`, `ci: cover every suite, the peer floor and Node 24`

---

### Task 9: Documentation, skills and changesets

**Files:**
- Modify: `README.md`, `AGENTS.md`, `docs/README.md`, `docs/architecture/PROJECT-KNOWLEDGE-BASE.md`, `docs/packages/{SHARED-TOOLS,OVERVIEW,CORE-PRIMITIVES,PAYLOAD-SUITE,HEALTHCHECK-SUITE,payment,seal,sms}.md`, `docs/workflows/BUILD-AND-RELEASE.md`, `tools/{bundler,eslint-config,typescript-config}/README.md`, README of every published package, `apps/docs/src/content/docs/**` pages with a range, a module format or ESLint 9, `apps/docs/src/content/docs/start/installation.mdx`, generated files of `apps/docs`, and the skills below
- Create: `.changeset/next-platform-payload.md`, `.changeset/next-platform-esm-only.md`, `.changeset/next-platform-eslint-config.md`, `.changeset/next-platform-typescript-config.md`
- Test: `scripts/tests/platform.test.mjs`

- [ ] **Step 1: Extend `platform.test.mjs`**

```js
test("no guide names an old platform", …);
// README.md, docs/** without superpowers and research, package and tool READMEs, skills without evals, apps/docs/src/content:
// none contains ">=3.85", ">=3.68.5", ">=20.9.0", "^19.0.1", ">=4.1.0", ">=4.2.0 <5", ">=16.0.0 <17", "ESLint 9",
// "eslint@^9", "Dual ESM", "ESM + CJS", "index.cjs", "createBundler" — except in a line of a "Migration" section
test("each package README states its peer ranges and its Node range", …); // compared with the manifest
test("a changeset covers every published package", …);
// stable packages: major; payment, seal, sms: minor
```

- [ ] **Step 2: Run it.** Expected: FAIL.

- [ ] **Step 3: Platform matrix**

Put one table in `apps/docs/src/content/docs/start/installation.mdx` (section "Supported versions") and one in `docs/architecture/PROJECT-KNOWLEDGE-BASE.md`: item, supported range, tested version, reason. Reasons: before Payload 3.95.0 a failed COMMIT looks like success; Zod 4.5 retains the last parse of recursive schemas; `next` below 16.4.5 is outside Payload's own range. Recommend Payload 3.97.0 and Next 16.5.2 or later. Every package README and `api.mdx` compatibility table states its own ranges.

- [ ] **Step 4: Package and tool guides**

- `HEALTHCHECK-SUITE.md`: rewrite section 2 and the example from the package READMEs and `src/index.ts` files. Use only exported names and implemented status names; drop content negotiation, `HELP`/`TYPE` lines and Bun request counters. In `skills/healthcheck/diagnostics-security/references/route-hardening.md` state that the address is taken from the right end of the proxy header, by the configured number of trusted hops.
- `payload-fields` README, guide and `skills/payload-fields/jalali-date`: the `@daypicker/persian` import, and the limit: on Payload 3.90 and later, write one locale at a time when a collection has a localized number or money field; `locale: "all"` is refused.
- `payload-hooks` README, guide and skill: the swallowed COMMIT is history of Payload before 3.95.0, which the peer range now excludes.
- `payload-editor` README: `allowedCollections` is also enforced on the server; custom `extendFeatures` import Lexical through `@payloadcms/richtext-lexical/lexical/*`.
- `logger`, `payload-revalidate` and `healthcheck` skills and pages: ESM only, `require()` works on the Node floor, `dist/**/*.js`.
- Tools: `buildPackage` with its options in `tools/bundler/README.md`, `SHARED-TOOLS.md` and `BUILD-AND-RELEASE.md`; the CI section of the latter from the new workflow, with all seven Postgres variables; ESLint 10 and the rule names in `eslint-config` README and pages; in `typescript-config`: TypeScript 5.5 or later, `types` is the project's own choice under TypeScript 6 for `base`, `react` and `vite`, `rootDir` and its override; `agent-setup-prompt.mdx` installs `eslint@^10.4.0`.
- Every `pnpm -C packages/<name> test` in guides and skills becomes `pnpm exec turbo run test --filter=@nexload-sdk/<name>`, for the other suites too.

- [ ] **Step 5: Changesets**

`next-platform-payload.md` (major): `payload-hooks`, `payload-revalidate`, `payload-fields`, `payload-preset`, `payload-schema`, `payload-operations`, `payload-editor`, `seo`, `healthcheck-payload`; `minor` for `payment`, `seal`, `sms`, with the line "This 0.x minor contains breaking changes". `next-platform-esm-only.md` (major): `logger`, `persian`, `healthcheck`, `healthcheck-node`, `-bun`, `-next`, `-prometheus`, `-otel`, `-payload`, `payload-hooks`, `payload-revalidate`. The other two are `major` for one tool each. Each break as before and after:

| Break | Before | After |
| --- | --- | --- |
| Payload, Next, React, Zod, Node ranges | old value per package | new value; update the Node image first |
| Module format | `dist/index.cjs` through `require` | `require()` loads the ES module on Node 22.12 or later; deep `dist` paths end in `.js` |
| `payload-fields` with `payload-schema` | peer `>=3.0.0` | the same major as the release |
| Localized numbers | `update({ locale: "all" })` | one update per locale |
| ESLint | `eslint` 9, `react/*` rule names, `console.warn` allowed | `eslint` ^10.4.0, a table of old and new rule names with dropped ones, `no-console` strict |
| TypeScript presets | `rootDir` inferred, paths relative to the preset | `rootDir` is `src` of the project; override with `"rootDir": "."` for tests outside `src`; `types` under TypeScript 6 |

- [ ] **Step 6: Verify the whole unit**

Run: `pnpm --filter docs content:api:write`, `content:llms:write`, then `pnpm build --force && pnpm lint && pnpm test && pnpm test:repo && pnpm skills:check && node scripts/audit-reasoning-skills.mjs`, all integration tasks once more, `pnpm --filter docs build`, `pnpm -C apps/docs test:site`, `pnpm exec changeset status`, `git diff --exit-code -- apps/docs/src/generated apps/docs/public`.
Measure line coverage of `tools/bundler/index.js` and `tools/eslint-config/dist` with `node --test --experimental-test-coverage`; at least 90 %, or name the lines that a unit test cannot reach.
Expected: all green, a clean tree after the commits. Report suite counts, the browser that ran, and what was not run.

- [ ] **Step 7: Commit**: `docs: state the platform of the next major`, `chore(changeset): describe the platform breaks`
