# Fixture App and Lifecycle Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Prove in CI that the packages work together: in a real Next.js 16.5.3 app with `cacheComponents: true`, and in a process that works for a while and then shuts down.

**Architecture:** `apps/next-fixture` is a private app that uses the packages through their export maps. One test file builds it once without any environment value, then runs groups of cases against `next start` and a small local CMS. `tools/lifecycle` is a private package with tests only. It depends on the packages and nothing depends on it, so no cycle appears. It runs an API half and a CMS half (Payload on SQLite) in a child process and reads counts from it. The shutdown order is written once, in `docs/architecture/SHUTDOWN.md`.

**Tech Stack:** Next 16.5.3 (Turbopack), React 19.3.1, TypeScript 6.0.3, Zod 4.6.7, Payload 3.97.0 with the SQLite adapter, `node:test`, turbo 2.11.18.

**Spec:** [`docs/superpowers/specs/2026-12-30-next-major-design.md`](../../specs/2026-12-30-next-major-design.md): sections 3, 4 (R1 to R5), 6 and 7.

## Global Constraints

- Work only in `/home/user/wt/fixture` on `unit/fixture`. Leave `packages/payment` alone. A change in another package happens only for a defect that a test of this plan shows, test-first, and is named in the report.
- Versions come from the catalog (`catalog:`), workspace packages with `workspace:*`. No new external dependency. The app has no dependency on `payload` or `@payloadcms/*`.
- `next.config.ts` sets `cacheComponents: true` and `partialPrefetching: true`. No typed path pattern is sent to a page that reads `params` at the top: Next.js 16.5.3 answers it with HTTP 500 there.
- The tests need no network and no external host. Every server listens on `127.0.0.1` with port 0 or a free port. Every child process gets `NEXT_TELEMETRY_DISABLED=1`. A test stops all that it started, also after a failure.
- `test:app` ends in about two minutes, and `tools/lifecycle` too. No fixed wait stands for a result: read again until it is there, with a limit of 10 s.
- A config that boots Payload sets `typescript: { autoGenerate: false }`. A process that boots it has `NODE_ENV=test`: `production` pushes no schema, and any other value opens the reload socket of Next.js. Before the boot, print a plain line after `await setImmediate()`, as `packages/sms/test/integration/fixture.mjs` does.
- Before a log call or catch block, load `skills/logger/SKILL.md`. No `console.*` in the app. A fixture process writes its results with `process.stdout.write`.
- `H=/tmp/claude-0/s/201295697200/scratchpad/bin/heavy` goes before each turbo, tsc, eslint, install and suite command, never nested, with a long timeout. Pass `--concurrency=2` to turbo.
- Shared files that this unit has to edit, each with a small change: `pnpm-lock.yaml` (two importers), `turbo.json` (one task), `.github/workflows/test.yml` (one step), `scripts/tests/tasks.test.mjs`. Name them in the report. Do not commit `apps/docs/src/generated` or `apps/docs/public`.
- enola is not installed here, so skip its steps. No push, no publish, no edit of a package version or a CHANGELOG.
- Public repository: state behaviour, no names of real shops, people or hosts. Example hosts end in `.example`. Plain, short English.
- Never skip, weaken or delete a test. Rerun a failed timing test alone before you judge it. Stop only processes that you started.
- Conventional Commits with only the paths of the task. Each message ends with a blank line and exactly:
  `Co-Authored-By: Claude Opus 5.6 <noreply@anthropic.com>`
  `Claude-Session: https://claude.ai/code/session_0173SjJuyR3n6bYveCaP8ZU7`

## Review Focus

1. The image is built without secrets. The receiver route as documented stops `next build`; the route must load without its secret and refuse requests until the server has one (Task 3).
2. The web app is down while the CMS stops. `flush()` gives up in time, but the process stays for about 60 s, longer than the usual grace time of a container (Task 4).
3. One build serves two environments: a server that starts with another `SITE_URL` must not show the first one (Task 2).
4. The stop signal arrives twice, as with Ctrl+C in a process group: one shutdown runs and the second signal does not cut it off (Task 4).
5. The CMS runs in `next start`, which ends the process itself on `SIGTERM` and waits for no flush (Task 5).

## What planning measured

Throwaway versions of both parts ran in this worktree and are removed again.

- The app built in 6 to 8 s and worked under `next start`: log line and `resolveTraceId` in a static page, health and metrics at request time, the SEO recipes, `toResult` through `"use cache"`, `"max"` stale once, `expire` gone at once, a wrong signature without effect. With `partialPrefetching: true` a prebuilt page is old for one read after `expire`, then new.
- **Defect 1, recipe:** the receiver route in the README of `payload-revalidate` does not compile in strict TypeScript (`secret: string | undefined`). With `!` the build stops: `payload-revalidate: secret or allowUnsigned: true is required`.
- **Defect 2, package:** in the lifecycle process, with the web app down, all steps of the shutdown ended after 2 s and the process ended 60 s later. A retry timer of the revalidator held it.
- 240 rounds of work on the healthy process gave constant counts: 1 timer, 6 sockets, 0 listeners on the caller's signal, 1 `SIGTERM` listener, and a heap that stayed between 80 and 82 MB. The health checks did not run in that probe, so measure again.
- Built files hold the word `localhost` from Next.js itself and from the URL checks of `seo`. So the test looks for a full URL with a local host, not for the word.

## Findings map

`find/fixture.json` is empty. The tasks close these test gaps and hand-overs:

| Gap | Task |
| --- | --- |
| Log line, `resolveTraceId`, `seo` warning and `formatRelativeTime` in a prerender (logger, seo, persian, cross) | 1, 2 |
| Health and metrics routes at request time, no check in a build (health, consumer) | 1 |
| Partial sitemap under caching; `seo` with `cacheComponents` (seo, consumer) | 2 |
| Error through `"use cache"`; `safe()` with `redirect()` and `notFound()` (operations, consumer) | 2 |
| First and second visitor after a revalidate request; a loader that throws after an unpublish (revalidate, consumer) | 3 |
| `payloadHealthCheck` on a real database (health) | 4 |
| Shutdown with a hanging provider within a budget, no provider call after it starts (cross), for `sms` | 4 |
| Worker on a real Bun runtime with process exit (cross), for `sms` | 4 |

## Deferred

No finding is deferred. Parts of test gaps that stay open, with the reason:

- The `payment` worker in the lifecycle process and on Bun: `packages/payment` is in work in another worktree. `SHUTDOWN.md` names its worker. Both workers use the same loop of `plugin-kit`.
- CI does not install Bun, so the Bun case skips there, as in `healthcheck-bun`.
- The table of prebuilt pages for `partialPrefetching` unset: the app sets `true`, the advised value. The other rows need a second build and one server for each case. They were measured by the `payload-revalidate` unit.
- Hydration of a relative time in a browser: the app has no browser test. The server output is checked.
- `getPayload()` and `stopCms()` in the listener of `instrumentation.ts`: the app has no Payload, so this part of `SHUTDOWN.md` was type-checked and compared with the source of Payload 3.97, and does not run in a test. The document says so.
- The link from the README and the skill of `payment` to `SHUTDOWN.md`: after its merge.

## File Structure

| Path | Responsibility |
| --- | --- |
| `apps/next-fixture/{app,lib}`, `proxy.ts`, `instrumentation.ts`, `next.config.ts` | the host app; files with a recipe hold exactly the recipe |
| `apps/next-fixture/test/app.test.mjs` | builds once, then runs the groups one after the other |
| `apps/next-fixture/test/support/web.mjs` | `buildApp`, `startWeb`, `until` |
| `apps/next-fixture/test/support/cms.mjs` | the local CMS |
| `apps/next-fixture/test/support/recipes.mjs` | compares app files with the code blocks of the READMEs |
| `apps/next-fixture/test/cases/{platform,seo,operations,revalidate}.mjs` | one group of cases each |
| `tools/lifecycle/test/fixture/{cms,api,process,api-process}.mjs` | the two halves, and the two child processes |
| `tools/lifecycle/test/{growth,shutdown}.test.mjs` | the assertions |
| `docs/architecture/SHUTDOWN.md` | the shutdown order, once |

---

### Task 1: The fixture app, its CI task, and the platform recipes

**Files:**
- Create: `apps/next-fixture/{package.json,tsconfig.json,next.config.ts,.gitignore,README.md,instrumentation.ts}`, `lib/health.ts`, `app/layout.tsx`, `app/page.tsx`, `app/logged/page.tsx`, `app/relative/{page,_posted-at,_labels}.tsx`, `app/api/health/{ready,diagnostics}/route.ts`, `app/api/metrics/route.ts`, `test/app.test.mjs`, `test/support/{web,recipes}.mjs`, `test/cases/platform.mjs`
- Modify: `turbo.json`, `.github/workflows/test.yml`, `scripts/tests/tasks.test.mjs`, `pnpm-lock.yaml`, `AGENTS.md` (repo summary), `docs/workflows/BUILD-AND-RELEASE.md` (list of suites), `docs/architecture/PROJECT-KNOWLEDGE-BASE.md` (table of parts)

**Interfaces:**
- Produces, `test/support/web.mjs`:
  - `buildApp(): Promise<string>` runs `next build` and resolves to its output. The environment has only `PATH`, `HOME`, `TMPDIR` and `NEXT_TELEMETRY_DISABLED`. It rejects with the output when the exit code is not 0, and after 90 s.
  - `startWeb(env: Record<string, string>): Promise<{ url: string; get(path: string, init?: RequestInit): Promise<{ status: number; headers: Headers; text: string }>; log(): string; stop(signal?: NodeJS.Signals): Promise<{ code: number | null; signal: string | null }> }>` starts `next start` on a free port. `get` does not follow redirects and takes React's `<!-- -->` marks out of the text. `stop` uses `SIGTERM` by default and is safe to call twice.
  - `until(read: () => Promise<T>, accept: (value: T) => boolean, limitMs = 10_000): Promise<T>` reads every 100 ms. At the limit it rejects with the last value.
- Produces, `test/support/recipes.mjs`: `readRecipe(readmePath: string, file: string): string` gives the first `ts` or `tsx` block after the place that names `file`: a heading or line with the path in backticks, or a first line `// <file>` in the block, which it leaves out.
- Produces, each group: `export async function run(t, { buildLog })`. `app.test.mjs` runs them as subtests with `await`.
- Task name: `test:app`. There is no `build` script: the build is what the test proves, and its output is part of the proof.

- [ ] **Step 1: Create the package and link it**

`package.json`: name `next-fixture`, version `0.0.0`, `private: true`, `type: "module"`, script `"test:app": "node --test test/app.test.mjs"`. Dependencies: `@nexload-sdk/{healthcheck,healthcheck-next,healthcheck-node,logger,payload-operations,payload-revalidate,persian,seo}`, `next`, `react`, `react-dom`, `zod`. Development: `@nexload-sdk/typescript-config`, `@types/{node,react,react-dom}`, `typescript`.

`tsconfig.json` extends `@nexload-sdk/typescript-config/next.json` and sets `paths` `{ "@/*": ["./*"] }`. `.gitignore` holds `.next` and `next-env.d.ts`.

Run: `$H pnpm install --offline`. Expected: `git diff pnpm-lock.yaml` adds only the importer `apps/next-fixture`.

- [ ] **Step 2: Write the failing rule for CI in `scripts/tests/tasks.test.mjs`**

Add `...listFiles("apps/next-fixture")` to `files`, and correct the comment of `manifests`. The tests that exist then ask for a turbo task and a CI step for `test:app`.

Run: `$H pnpm test:repo`. Expected: FAIL in "every test script has a turbo task that depends on build" and "CI runs every test script through turbo".

- [ ] **Step 3: Add the task and the step**

`turbo.json`: `"test:app": { "dependsOn": ["build", "^build"] }`, without `env`: turbo then hides `SITE_URL` and `CMS_URL` of the shell. In `test.yml`, last step of the job `unit`: name `Build and test the Next.js fixture app`, run `pnpm exec turbo run test:app --filter='!docs'`.

Run: `$H pnpm test:repo`. Expected: PASS.

- [ ] **Step 4: Write the failing cases in `test/cases/platform.mjs`**

```js
await t.test("the build output holds no local URL", async () => {
  // A URL, not the word: Next.js and the URL check of seo hold `localhost` themselves.
  const localUrl = /https?:\/\/(?:localhost|127\.0\.0\.1|\[::1\])(?::\d|[/"'`])/u;
  assert.match('url:"http://localhost:3000"', localUrl);
  assert.deepEqual(await builtFiles((file, text) => !file.endsWith(".map") && localUrl.test(text)), []);
  // What a visitor gets holds not even the word.
  assert.deepEqual(await builtFiles((file, text) => /\.(?:html|rsc|body|meta)$/u.test(file) && /localhost|127\.0\.0\.1/u.test(text)), []);
});

await t.test("a page that logs and makes a trace id is prerendered", async () => {
  assert.match(buildLog, /"event":"fixture\.page\.degraded"/u);
  const built = await readFile(new URL("../../.next/server/app/logged.html", import.meta.url), "utf8");
  const [, traceId] = /data-trace="([0-9a-f-]{36})"/u.exec(built);
  assert.ok((await web.get("/logged")).text.includes(`data-trace="${traceId}"`));
});

await t.test("no health check runs in the build, and each request runs them", async () => {
  assert.doesNotMatch(buildLog, /fixture\.check\.ran/u);
  const runs = () => web.log().split('"event":"fixture.check.ran"').length - 1;
  for (const [index, path] of ["/api/health/ready", "/api/health/ready", "/api/metrics"].entries()) {
    const answer = await web.get(path);
    assert.equal(answer.status, 200, path);
    assert.match(answer.headers.get("cache-control"), /no-store/u);
    assert.equal(runs(), index + 1, path);
  }
  assert.match((await web.get("/api/metrics")).text, /nexload_health_status\{/u);
});
```

`builtFiles(matches)` walks `.next` without `cache` and gives the relative paths. More cases, by name and assertion:

- `"diagnostics refuse a wrong token and run nothing"`: a server without `HEALTHCHECK_DIAGNOSTICS_TOKEN` answers 503 with `HEALTHCHECK_TOKEN_MISSING`. A server with one answers 401 without a header and with a wrong token, and `runs()` stays the same. The right token gives 200.
- `"configureLogger in instrumentation.ts holds for pages and routes"`: the line `fixture.check.ran` of the server has `"service":"next-fixture"` and the `release` of `RELEASE=r1`.
- `"relative time works in the three documented ways"`: on `/relative` the element `#cached` and the `<time>` hold `۱ فروردین ۱۴۰۳` for `2024-03-20`. `<time id="recent">` for a date two hours before the start of the test, passed as `?at=<ISO>`, holds `۲ ساعت پیش`: it proves the time of the request. `#later` (the effect) holds the text of `formatJalali`.
- `"recipes of the READMEs are the files of the app"`: `readRecipe` equals the file for `app/api/health/ready/route.ts` and `app/api/metrics/route.ts` (`packages/healthcheck/next/README.md`). Check the text of the label with `formatRelativeTime` first, and use what the package gives.

Run: `$H pnpm exec turbo run test:app --filter=next-fixture`. Expected: FAIL, because the app has no pages.

- [ ] **Step 5: Write the app**

- `lib/health.ts`: `export const health = createHealthManager(...)` with `nodeRuntimeAdapter()`, `shutdownSignals: ["SIGTERM"]`, `shutdownCheck()` and one check `fixture` with the scopes `readiness` and `diagnostics`, which logs `fixture.check.ran` at `info` and gives `{ status: "ok" }`.
- `app/api/health/diagnostics/route.ts`: `protect: { bearerToken: process.env.HEALTHCHECK_DIAGNOSTICS_TOKEN, onMissingToken: "unavailable" }`.
- `app/logged/page.tsx`: a Server Component that logs a `warn` with `fixture.page.degraded` and renders `data-trace={resolveTraceId({})}`.
- `app/relative/_posted-at.tsx`: the component `PostedAt` of `packages/persian/README.md`. `_labels.tsx`: the two Client Components, one with the effect, one that calls `formatRelativeTime(date)` while it renders, inside `<Suspense>`.
- `instrumentation.ts`: the `register` of the logger README with the service `next-fixture`.
- `README.md`: 15 lines at most: what the app proves, the command, and that its files with a recipe change together with the README of the package.

- [ ] **Step 6: Run to see it pass, and check that the cases can fail**

Run the command of Step 4. Expected: PASS. `git status --short` shows no file that the build changed; if Next.js rewrites `tsconfig.json`, commit its form.

Then try two changes and take them back: `?? "http://localhost:3000"` in a page, and `runs()` in the build through a page that calls `health.run("readiness")`. Each one has to turn its case red.

- [ ] **Step 7: Documents and commit**

`AGENTS.md`: `apps/web` demo app, `apps/next-fixture` test app. `BUILD-AND-RELEASE.md`: `test:app` in the list, with what it does. `PROJECT-KNOWLEDGE-BASE.md`: one row "Fixture app".

Run: `$H pnpm test:repo`, `pnpm skills:check`. Expected: PASS.

```bash
git add apps/next-fixture turbo.json .github/workflows/test.yml scripts/tests/tasks.test.mjs pnpm-lock.yaml AGENTS.md docs/workflows/BUILD-AND-RELEASE.md docs/architecture/PROJECT-KNOWLEDGE-BASE.md
git commit -m "test(next-fixture): build a cacheComponents app with the logger, health and persian packages"
```

---

### Task 2: SEO and operations in the app

**Files:**
- Create: `apps/next-fixture/lib/{seo,operations,products-sitemap}.ts`, `proxy.ts`, `app/{sitemap,robots}.ts`, `app/products/sitemap.ts`, `app/blog/page.tsx`, `app/blog/[slug]/page.tsx`, `app/product/page.tsx`, `app/stock/[sku]/page.tsx`, `app/api/safe/route.ts`, `test/support/cms.mjs`, `test/cases/{seo,operations}.mjs`
- Modify: `apps/next-fixture/test/app.test.mjs`; `packages/seo/README.md` and `skills/seo/references/integration.md` only if a recipe fails

**Interfaces:**
- Consumes: `startWeb`, `until`, `readRecipe` from Task 1.
- Produces, `test/support/cms.mjs`: `startCms(): Promise<{ url: string; state: CmsState; calls: Map<string, number>; close(): Promise<void> }>`. `CmsState` is a plain object that a test changes: `{ isDown: boolean; failing: Set<string>; posts: string[]; products: string[]; redirects: Record<string, string>; items: Record<string, number>; stock: Record<string, number> }`. `failing` holds paths that answer 503; `isDown` does so for all. `calls` counts by path without the query. Answers: `GET /api/seo/settings`, `/api/seo/route?path=`, `/api/seo/sitemap/<posts|products>?page=`, `GET /items/<slug>` (404 for an unknown one), `GET /items`, and `POST /api/operations/inventory/checkStock`.
- The operation answers with the output itself, or for `available: 0` with status 409 and `{ "code": "OUT_OF_STOCK", "defined": true, "message": "Out of stock.", "status": 409, "data": { "available": 0 } }`.
- Produces, `lib/operations.ts`: the contract `appOperations` of the operations README, and `getStock(sku: string)` with `"use cache"`, `cacheTag("stock:" + sku)` and `toResult`. The client is made inside the function, from `CMS_URL` of the running server.

- [ ] **Step 1: Write the failing SEO cases**

Server: `SITE_URL=https://one.example`, `CMS_URL` of the local CMS.

```js
await t.test("one build serves the site URL of each server", async () => {
  for (const site of ["https://one.example", "https://two.example"]) {
    const web = await startWeb({ CMS_URL: cms.url, SITE_URL: site });
    try {
      assert.ok((await web.get("/robots.txt")).text.includes(`Sitemap: ${site}/sitemap.xml`));
      assert.ok((await web.get("/sitemap.xml")).text.includes(`<loc>${site}/blog/a</loc>`));
    } finally { await web.stop(); }
  }
});

for (const path of ["/sitemap.xml", "/products/sitemap.xml"]) {
  await t.test(`${path}: a failed source is not stored`, async () => {
    cms.state.failing.add("/api/seo/sitemap/posts");
    assert.equal((await web.get(path)).status, 500);
    cms.state.failing.clear();
    const { status, text } = await web.get(path);
    assert.equal(status, 200);
    for (const address of expected[path]) assert.ok(text.includes(`<loc>https://one.example${address}</loc>`), address);
    cms.state.isDown = true;
    assert.equal((await web.get(path)).text, text, "the complete sitemap stays when the CMS is down");
    cms.state.isDown = false;
  });
}
```

Each path uses a server that has not read the source before, so the first read is the failing one. `/products/sitemap.xml` has two sources, `products` and `posts`, and stores the whole sitemap: `lib/products-sitemap.ts` calls `createSitemap` in a function with `"use cache"` that takes the site as argument.

More cases:

- `"a page has one canonical link and one JSON-LD block"`: `/blog/a` answers 200, one `rel="canonical"` with `https://one.example/blog/a`, one `<script type="application/ld+json">` whose text parses and names the title.
- `"proxy.ts answers an old address with 308 and an unknown one with 404"`: `/blog/old` gives 308, `location` ends with `/blog/a`, `cache-control` has `no-store`. `/blog/none` gives 404. `/blog` gives 200.
- `"a failed lookup leaves the answer to the page"`: fill `/blog/a`, then `failing.add("/api/seo/route")`. The page answers 200 with its title, and the log has one more `cms.lookup.failed`.
- `"a warning of seo does not end a prerender"`: `/product` is a static page that passes a price with an `amount` of `-5` to `resolveJsonLd`. The build output has the warning of the package, and `.next/server/app/product.html` has the JSON-LD block without that price.
- `"the SEO recipes are the files of the app"`: `readRecipe("packages/seo/README.md", file)` equals the file for `lib/seo.ts`, `app/blog/[slug]/page.tsx`, `app/sitemap.ts`, `app/robots.ts`, `proxy.ts`.

- [ ] **Step 2: Write the failing operations cases**

```js
await t.test("a declared error crosses a cached function, and only once per entry", async () => {
  cms.state.stock = { full: 3, empty: 0 };
  assert.equal(await stock("full"), "available=3");
  assert.equal(await stock("empty"), "OUT_OF_STOCK=0");
  assert.equal(await stock("empty"), "OUT_OF_STOCK=0");
  assert.equal(cms.calls.get(CHECK_STOCK), 2);
});

await t.test("an outage is not stored", async () => {
  cms.state.isDown = true;
  assert.equal(await stock("late"), undefined);
  cms.state.isDown = false;
  cms.state.stock.late = 1;
  assert.equal(await stock("late"), "available=1");
});

await t.test("safe() lets notFound() and redirect() pass", async () => {
  assert.equal((await web.get("/api/safe?to=missing")).status, 404);
  const moved = await web.get("/api/safe?to=moved");
  assert.deepEqual([moved.status, new URL(moved.headers.get("location"), web.url).pathname], [307, "/blog"]);
  assert.deepEqual(JSON.parse((await web.get("/api/safe?to=nowhere")).text), { error: "Error", isDefined: false });
});
```

`stock(sku)` gives the text of `<p id="stock">` on `/stock/<sku>`, or `undefined`. The route `/api/safe` calls `safe()` around a function that calls `notFound()`, `redirect("/blog")` or throws `new Error()`, and answers with JSON when `safe()` returns.

Run: `$H pnpm exec turbo run test:app --filter=next-fixture`. Expected: FAIL on the missing routes.

- [ ] **Step 3: Copy the recipes into the app and write the other files**

Copy the blocks byte for byte. If one does not work, correct it in the README and in `skills/seo/references/integration.md`, and name it in the report. A defect of a package gets its failing test in that package first.

- [ ] **Step 4: Run to see them pass, then check the sitemap case**

Expected: PASS. With `onSourceError: "skip"` in `lib/products-sitemap.ts`, the case of `/products/sitemap.xml` has to fail. Take the change back.

- [ ] **Step 5: Commit**

```bash
git commit -m "test(next-fixture): prove the seo recipes and cached operations on a running server"
```

---

### Task 3: Revalidation in the app, and a receiver route that builds without its secret

**Files:**
- Create: `apps/next-fixture/lib/items.ts`, `app/items/page.tsx`, `app/items/[slug]/page.tsx`, `app/built/[slug]/page.tsx`, `app/built-inside/[slug]/page.tsx`, `app/api/revalidate/route.ts`, `test/cases/revalidate.mjs`
- Modify: `packages/payload-revalidate/README.md` ("Receiver"), `apps/docs/src/content/docs/packages/payload-revalidate/{index,guides}.mdx`, `apps/docs/examples/payload-revalidate.ts`, `skills/payload-revalidate/{SKILL.md,references/deployment-security.md,evals/evals.json}`
- Create: `.changeset/payload-revalidate-receiver-route.md`

**Interfaces:**
- Consumes: `startCms` (`state.items`, `calls`) and `startWeb`.
- `lib/items.ts`: `getItem(slug)` with `"use cache"`, `cacheLife("hours")`, `cacheTag("items", "item:" + slug)`; it throws for a 404, as the README of `payload-revalidate` describes. `getItems()` has only the tag `items`. `getBuiltLabel(slug)` has the tag `built:<slug>` and returns `process.env.BUILT_LABEL ?? "build"`, so a prebuilt page needs no CMS in the build.
- The pages render one `<p id="value">`: `price=<n>`, `missing`, `items=<slugs>` or `label=<text>`. `/built/[slug]` reads `params` at the top, `/built-inside/[slug]` inside `<Suspense>`. Both have `generateStaticParams` with the slug `x`.

- [ ] **Step 1: Write the documented route into the app and see the build fail**

Copy the "Signed mode" block of the README into `app/api/revalidate/route.ts`.

Run: `$H pnpm exec turbo run test:app --filter=next-fixture`. Expected: FAIL in `buildApp` with `TS2345` for `secret: string | undefined`. Note the output for the report.

- [ ] **Step 2: Correct the recipe**

The block in the README, the two pages and the example, and the file of the app:

```ts
import { createRevalidateHandler } from "@nexload-sdk/payload-revalidate/next";

let handler: ReturnType<typeof createRevalidateHandler> | undefined;

// `next build` loads this file, so the secret is read when the first request comes.
export async function POST(request: Request): Promise<Response> {
  const secret = process.env.WEB_REVALIDATION_SECRET;

  if (!secret) throw new Error("WEB_REVALIDATION_SECRET is required");

  handler ??= createRevalidateHandler({ secret });

  return handler(request);
}
```

Say below it: a server without the secret answers 500 and changes nothing, and the CMS logs the failed request. `allowUnsigned: true` needs no such wrapper. In the skill, the route rule and the eval that asks for a throw at the top of the file change to this form.

- [ ] **Step 3: Write the cases**

`send(targets)` is `createRevalidator({ url: web.url, secret }).send(targets)`, the real sender. `post(body, { secret, timestamp })` signs by hand for the refused requests. `value(path)` reads `<p id="value">`.

```js
await t.test("a removed item is gone on the next request", async () => {
  cms.state.items.a = 100;
  assert.equal(await value("/items/a"), "price=100");
  delete cms.state.items.a;
  assert.equal(await value("/items/a"), "price=100", "cached before the request");
  await send({ tags: ["items"], expire: ["item:a"] });
  assert.equal(await value("/items/a"), "missing");
  // A later "max" on the same tag must not bring the old entry back.
  await send({ tags: ["item:a"] });
  assert.equal(await value("/items/a"), "missing");
});

await t.test("a plain tag shows the old value once and then the new one", async () => {
  cms.state.items.b = 100;
  assert.equal(await value("/items/b"), "price=100");
  cms.state.items.b = 200;
  await send({ tags: ["item:b"] });
  assert.equal(await value("/items/b"), "price=100");
  await until(() => value("/items/b"), (text) => text === "price=200");
  assert.equal(await value("/items/b"), "price=200");
});

await t.test("a refused request changes nothing", async () => {
  cms.state.items.c = 100;
  assert.equal(await value("/items/c"), "price=100");
  delete cms.state.items.c;
  const reads = cms.calls.get("/items/c");
  const now = Math.floor(Date.now() / 1000);
  const body = { tags: ["item:c"], paths: [], expire: ["item:c"] };
  for (const how of [{ secret: "wrong" }, { secret, timestamp: now - 120 }, { secret: undefined }]) {
    assert.equal((await post(body, how)).status, 401);
    assert.equal(await value("/items/c"), "price=100");
  }
  assert.equal(cms.calls.get("/items/c"), reads);
});
```

More cases:

- `"a prebuilt page is old for one read at most after an expire"`, for both prebuilt pages on a new server with `BUILT_LABEL=runtime`: `label=build` first; after `send({ expire: ["built:x"] })` the second and all later reads give `label=runtime`. The first read may give either one: the README allows it.
- `"without the secret the route answers 500 and the pages stay"`: a server without `WEB_REVALIDATION_SECRET`.
- `"the receiver recipe is the file of the app"` with `readRecipe`.

- [ ] **Step 4: Run to see them pass, and check the first case**

Expected: PASS. Send `item:a` in `tags` without `expire`: the first case has to fail. Take the change back.

- [ ] **Step 5: Changeset, checks, commit**

`.changeset/payload-revalidate-receiver-route.md`, `"@nexload-sdk/payload-revalidate": major`: the documented route stopped `next build` when the secret was not in the build environment; before and after as code; nothing to change in a route that already reads the secret in the request.

Run: `$H pnpm --filter docs content:examples`, `pnpm skills:check`, `$H pnpm exec turbo run test --filter=@nexload-sdk/payload-revalidate --concurrency=2`. Expected: PASS.

```bash
git commit -m "docs(payload-revalidate): read the secret of the receiver when a request comes"
```

Commit the app and its cases apart from the documents: `test(next-fixture): prove what a visitor sees after a revalidate request`.

---

### Task 4: One process that works, stops in order and ends by itself

**Files:**
- Create: `tools/lifecycle/{package.json,README.md}`, `tools/lifecycle/test/fixture/{cms,api,process,api-process}.mjs`, `tools/lifecycle/test/{growth,shutdown}.test.mjs`
- Modify: `packages/payload-revalidate/src/{lane,revalidator,types,sender}.ts`, `packages/payload-revalidate/test/lane.test.mjs`, `pnpm-lock.yaml`
- Create: `.changeset/payload-revalidate-shutdown.md`; Modify: `.changeset/payload-revalidate-delivery.md` (the paragraph "Scripts and shutdown")

**Interfaces:**
- Package `@nexload-sdk/lifecycle`, version `0.0.0`, private, script `"test:sqlite": "node --test --test-concurrency=1 test/*.test.mjs"`. The turbo task and the CI step for `test:sqlite` exist and leave out only `apps/*`, so `turbo.json` and `test.yml` stay as they are. No `--test-force-exit`: a process that does not end is a failure here.
- `cms.mjs`: `startCms({ directory, webUrl, logger }): Promise<{ url: string; payload; revalidator; privateKey: string; serviceToken: string; counts: { callbacks: number }; closeServer(): Promise<void> }>`. Payload on SQLite with `transactionOptions: {}`, `afterCommitPlugin()`, `smsPlugin()` with the `mock` descriptor and one active provider, a collection `orders` whose `afterChange` registers one background callback and the hooks of the revalidator, and the operation `orders.place`, which creates an order and queues one SMS in the same transaction. An HTTP server answers through `handleEndpoints` with the instance key.
- `api.mjs`: `startApi({ cmsUrl, privateKey, serviceToken, logger, send, checks }): { lifetime: AbortController; orders; sms; worker; health }`. `send` is the `send` of the provider adapter, `checks` are added to `shutdownCheck()`. The clients use `timeoutPlugin({ timeout: 2_000 })`. `lifetime.signal` is the caller signal of every call for the life of the process. It imports no Payload code, so Bun can run it.
- `process.mjs`: both halves in one process, plus the local web receiver. It takes `--scenario=<name>` and writes one JSON line for each sample and step. It never calls `process.exit`; it replaces the function by one that records the call and reports it.
- The order in `process.mjs`, which Task 5 documents:

```js
let closing;
const shutdown = () => (closing ??= (async () => {
  health.setShutdownState(true, "SIGTERM");
  await Promise.all([worker.stop({ timeoutMs: LIMITS.workers })]); // every worker of the process, at the same time
  await sms.flush();
  await cms.closeServer();
  await flushAfterCommit(cms.payload, { timeoutMs: LIMITS.callbacks });
  await cms.revalidator.flush({ timeoutMs: LIMITS.revalidator });
  await cms.payload.destroy();
  health.dispose();
})());
// `on` and not `once`: without a listener the second signal would end the process at once.
process.on("SIGTERM", shutdown);
```

- Changed in `payload-revalidate`, same signature: after a `flush()` that reached its limit, a pause between two attempts no longer keeps the process alive. A change that comes later turns this off again. `Lane` gets `letGo(): void`.

- [ ] **Step 1: Write the growth test**

`growth.test.mjs` starts `node --expose-gc process.mjs --scenario=growth` with `NODE_ENV=test`. One round: `orders.place` with `lifetime.signal`, `health.run("readiness", { signal: lifetime.signal })` with `shutdownCheck()`, `payloadHealthCheck(payload, { collection: "orders" })` and `httpCheck("web", webUrl)`, a `worker.tick()`, one `sms.sendNow()`, and a delete of the order. A sample comes when no message is due any more (read it from `sms-messages`, at most 10 s), after both flushes, an idle wait of 150 ms and four `gc()`. The child samples after 40 rounds of warm-up and then after each of 5 times 40 rounds.

```js
const [first, ...rest] = samples;
const last = rest.at(-1);
for (const sample of samples) {
  assert.equal(sample.abortListeners, 0);
  assert.deepEqual(sample.signalListeners, first.signalListeners);
  assert.ok(sample.timers <= first.timers, `timers ${sample.timers}`);
  assert.ok(sample.sockets <= first.sockets + 2, `sockets ${sample.sockets}`);
  assert.deepEqual(sample.health, { payload: "ok", shutdown: "ok", web: "ok" });
}
// 200 rounds: at most 10 KB for each one.
assert.ok(last.heapUsed - first.heapUsed < 2_000_000, `heap ${last.heapUsed - first.heapUsed}`);
assert.deepEqual([last.sent, last.callbacks, last.problems], [480, 240, 0]);
```

`timers` and `sockets` count `Timeout` and `TCPSocketWrap` in `process.getActiveResourcesInfo()`. `abortListeners` is `getEventListeners(lifetime.signal, "abort").length`, `signalListeners` the count for `SIGTERM` and `SIGINT`. `sent` counts provider calls: one queued and one immediate message for each round. `problems` counts log lines from `warn` up. `health` maps the name of each check in the last report to its status.

Also: `"many managers leave one listener for each signal"`: 50 managers with `shutdownSignals: ["SIGTERM"]`, each one disposed, leave the count as it was.

- [ ] **Step 2: Run it, and check that it can fail**

Run: `$H pnpm exec turbo run test:sqlite --filter=@nexload-sdk/lifecycle`. Expected: PASS when the packages hold what their units promise. A failure is a defect: find its package, write the failing test there first, and name it.

Then try two leaks in the fixture and take them back: keep each health report in an array (heap), and add an `abort` listener to `lifetime.signal` in each round. Each one has to fail. Note the measured numbers for the report.

- [ ] **Step 3: Write the shutdown tests**

`shutdown.test.mjs` sends `SIGTERM` to the child after its line `ready`, and measures until the event `exit`. `LIMITS` are 1,000 ms for the workers, 500 for the callbacks and 1,000 for the revalidator; `adapterTimeoutMs` is 1,500 and `cmsTimeoutMs` 1,000.

- `"a busy process stops in order and ends by itself"`: the signal comes while orders are placed and a pass runs, and again 20 ms later. The orders come one after the other, because parallel transactions on one SQLite file can end as busy. Exit code 0, signal `null`, `process.exit` was not called, end within 5 s. The steps are reported once and in the order above. `flushAfterCommit` and `flush` gave `true`, callbacks equal the number of stored orders, and the web receiver got the tag of the last order. Before `destroy`, no row of `sms-messages` has the status `claimed`.
- `"an outage does not hold the process"`: the provider never answers, the web receiver refuses connections, and one background callback returns a promise that never settles. The steps end within 3.5 s, the process within 8 s, with code 0. Provider calls after the signal: 0. The log has `sms.worker.stop_timed_out` and `revalidate.flush.timeout` once each, and `flushAfterCommit` gave `false`.
- `"the API half ends by itself on Node and on Bun"`: `startCms` runs in the test, `api-process.mjs` as a child of its own with `process.execPath` and with `bun`. After ten queued messages and a `SIGTERM` it ends with code 0 within 5 s, and all ten rows are `sent` or `queued`. The Bun half skips with `bun is not installed` when the command is missing, as in `packages/healthcheck/bun/test/real-bun.test.mjs`.
- `"the API half stops while the CMS is down"`: the CMS server closes first. The process ends with code 0 within `LIMITS.workers` plus 3 s, and `sms.worker.reports_lost` names each message with an open result.

Run the command of Step 2. Expected: the outage case FAILS: the process is still there after 8 s. The others PASS.

- [ ] **Step 4: Write the failing test in `packages/payload-revalidate/test/lane.test.mjs`**

- `"after a flush that reached its limit, a waiting retry does not keep the process alive"`: a child process creates a revalidator for a port that refuses connections, calls `enqueue` or a hook through the fake request of the tests, awaits `flush({ timeoutMs: 300 })`, writes the result and ends its script. Assert: output `false`, exit code 0, end within 3 s.
- `"without a flush the process waits until the web app is back"`: the same without `flush()`; the receiver starts to listen after 1 s. Assert: the receiver gets the tags and the exit code is 0. This holds today and must stay.
- `"a change after such a flush is delivered again"`: after the late `flush()`, a second `enqueue`, and the receiver starts to listen. Assert: it gets both tags before the process ends.

Run: `$H pnpm exec turbo run test --filter=@nexload-sdk/payload-revalidate --concurrency=2`. Expected: the first one FAILS, the others pass.

- [ ] **Step 5: Implement `letGo()`**

The lane owns the timer of its pause in place of `sleep()`. `letGo()` marks the lane and calls `unref()` on the timer that runs; a pause that starts while the mark is set is unreferenced too. `push()` takes the mark away and calls `ref()`. `flush()` calls `letGo()` when it gives `false` because of its limit. An open request still holds the process, at most `timeoutMs`. `flush()` keeps its own timer, so the attempts go on while somebody waits. Write this into the JSDoc of `flush` in `types.ts`.

- [ ] **Step 6: Run both suites**

Run: `$H pnpm exec turbo run test test:sqlite lint --filter=@nexload-sdk/payload-revalidate --filter=@nexload-sdk/lifecycle --concurrency=2`, then `$H pnpm test:repo`. Expected: PASS, nothing cancelled or skipped except Bun without a `bun`. Run the lifecycle suite three times in a row.

- [ ] **Step 7: Changeset and commits**

`.changeset/payload-revalidate-shutdown.md`, `major`: before, a process stayed up to about 60 s after `flush()` gave up; after, it can end once `flush({ timeoutMs })` has given `false`, and what waits is lost with it. A script that never calls `flush()` still waits. Correct the paragraph in `payload-revalidate-delivery.md` to the same.

```bash
git commit -m "fix(payload-revalidate): let the process end after a flush that reached its limit"
git commit -m "test(lifecycle): prove that a working process does not grow and ends by itself"
```

---

### Task 5: The shutdown order in the documents, and the final sync

**Files:**
- Create: `docs/architecture/SHUTDOWN.md`
- Modify: `docs/README.md` (topology), `docs/architecture/SERVICE-BOUNDARIES.md` (one link), `docs/packages/SHARED-TOOLS.md` (`tools/lifecycle`), `docs/packages/{HEALTHCHECK-SUITE,PAYLOAD-SUITE,sms}.md`
- Modify, one link each at the part about shutdown: `packages/healthcheck/{core,node,bun}/README.md`, `packages/sms/README.md`, `packages/payload-hooks/README.md`, `packages/payload-revalidate/README.md`, `packages/plugin-kit/README.md`
- Modify: `apps/docs/src/content/docs/packages/{sms,payload-hooks,payload-revalidate}/guides.mdx`, `apps/docs/src/content/docs/packages/healthcheck/{node,bun}/guides.mdx`, `skills/{sms/api,payload-hooks,payload-revalidate,healthcheck/core}/SKILL.md`
- Modify: `apps/next-fixture/instrumentation.ts`, `apps/next-fixture/test/cases/platform.mjs`

**Interfaces:**
- Consumes: the order and limits of `process.mjs` (Task 4), `startWeb().stop()` (Task 1).
- Links: relative from files in the repository; `https://github.com/gecut/nexload-sdk/blob/main/docs/architecture/SHUTDOWN.md` from `apps/docs` and from skills, which are copied into packages.

- [ ] **Step 1: Write the failing case for a host in `next start`**

Next.js 16.5.3 listens to `SIGTERM` itself and calls `process.exit(143)` after its server has closed (`next/dist/server/lib/start-server.js`). With `NEXT_MANUAL_SIG_HANDLE=1` it does not listen.

`"with NEXT_MANUAL_SIG_HANDLE the app drains and ends itself"` in `platform.mjs`: start with `NEXT_MANUAL_SIG_HANDLE=1` and `DRAIN_MS=1000`, read `/api/health/ready` (200), send `SIGTERM`. During the drain `/api/health/ready` gives 503 and `/` gives 200. The process ends with code 0, and the log has `fixture.shutdown.completed` once, also after a second `SIGTERM`.

Run: `$H pnpm exec turbo run test:app --filter=next-fixture`. Expected: FAIL, the process does not end.

- [ ] **Step 2: Add the listener to `register()` in `instrumentation.ts`**

Only for `NEXT_RUNTIME === "nodejs"` and `NEXT_MANUAL_SIG_HANDLE`: `process.on("SIGTERM", ...)` with one shared promise that waits `DRAIN_MS`, logs `fixture.shutdown.completed` and calls `process.exit(0)`. This host has to call it: it cannot reach the server of Next.js to close it. Readiness turns to 503 through `shutdownSignals` of the manager, because the bundle of `instrumentation.ts` can have a manager object of its own.

Run the command of Step 1. Expected: PASS.

- [ ] **Step 3: Write `docs/architecture/SHUTDOWN.md`**

At most 120 lines:

1. The order, each step with its reason: readiness to 503 and wait until the load balancer has seen it; at the same time close the HTTP server and stop **all** workers, `sms` and `payment`, with one limit; `sms.flush()`; then in the CMS `flushAfterCommit`, `revalidator.flush`, `payload.destroy()`; `health.dispose()`. Callbacks come before the revalidator, because a callback can add targets. Both come before the database, because a callback can read it.
2. Code for an API process with `smsWorker` and `paymentWorker`, and for a CMS process. Both use `process.on` and one shared promise, as in `process.mjs`.
3. A table for a grace time of 30 s: step, limit, and what happens at the limit (rows come back after their lease; `false` means that callbacks still run; `false` means that pages keep their old content). The limits add up to less than the grace time.
4. A process that ends by itself needs no `process.exit()`. What can still hold it: an open provider call for `adapterTimeoutMs`, a CMS call for `cmsTimeoutMs`, an open revalidate request for `timeoutMs`, a callback that does not end.
5. The CMS in `next start`: `NEXT_MANUAL_SIG_HANDLE=1`, the listener in `instrumentation.ts`, and that this host calls `process.exit(0)` itself.
6. API before CMS when both stop: the last reports of the workers need the CMS.

Every statement comes from a test of Task 4 or from Step 1. The `payment` part comes from `kit.md` ("Handed to other units") and says no more than that.

- [ ] **Step 4: Link and correct**

- One sentence with the link at each place in the file list. Leave the text that describes one package there. Take out what repeats the order.
- In `payload-revalidate` (README, `guides.mdx`, skill, `PAYLOAD-SUITE.md`), replace "stays alive for about 60 s": a script without `flush()` waits for up to about 60 s; after `flush()` gave `false` the process can end.
- `packages/sms/README.md` gives `paymentWorker` in its example already; keep it.
- `docs/README.md`: `SHUTDOWN.md` in the tree. `SHARED-TOOLS.md`: what `tools/lifecycle` proves and how to run it.
- No changeset for the private app, `tools/lifecycle` or the links. The two changesets of `payload-revalidate` exist since Tasks 3 and 4: check that each one has before and after.

- [ ] **Step 5: Run the final checks**

```bash
$H pnpm exec turbo run test:app test:sqlite --filter=next-fixture --filter=@nexload-sdk/lifecycle --concurrency=1
$H pnpm exec turbo run test test:sqlite lint --filter=@nexload-sdk/payload-revalidate --concurrency=2
PAYLOAD_REVALIDATE_POSTGRES_URL=postgres://postgres@127.0.0.1:55432/nx_fixture $H pnpm exec turbo run test:postgres --filter=@nexload-sdk/payload-revalidate
$H pnpm test:repo
pnpm skills:check && pnpm skills:gen:check
$H pnpm --filter docs content:examples
$H pnpm --filter docs test
```

Expected: PASS. The docs test that compares the committed generated files can fail until the merge regenerates them: name it, and do not commit the generated files.

- [ ] **Step 6: Commit**

```bash
git commit -m "docs: write the shutdown order of an API and a CMS process once"
```

The case and the listener of Steps 1 and 2 go into their own commit: `test(next-fixture): drain and end the app on SIGTERM`.
