# Next major of nexload-sdk: no leaks, faster paths, current platform (design)

- **Date:** 2026-12-30
- **Status:** approach chosen by the owner (one major release for everything); the design calls below are the author's
- **Scope:** every package under `packages/`, `tools/*`, `apps/docs`, `apps/web`, `skills/*`, CI
- **Real consumer used as evidence:** `gecut/nexload-e-commerce`

## 1. Intent

The infrastructure packages run inside a live shop: a Next.js storefront with Cache Components, a Payload CMS and a Bun
API. A review of every package against that shop found defects that lose payments, block a process, keep removed content
public or grow without bound, and found that the packages are tested on older platform versions than the shop runs. The
next version fixes all of it at once, so the shop migrates one time.

**Goals**

1. No resource leak: every timer, listener, socket, queue, registry and cache has an owner and an end.
2. Hot paths do no avoidable work: logging, schema parsing, formatting, health probes, queue passes.
3. Every confirmed defect is fixed and pinned by a test that failed before the fix.
4. The packages build, run and are tested on the current platform, and work under Next.js Cache Components.
5. README, `docs/packages`, `apps/docs` and the package skill say what the code does.

**Non-goals:** editing the consumer repository (it gets a migration prompt); publishing to npm; TypeScript 7; a Redis
cache handler; native `using` in published code.

**Anti-goals:** a rewrite. APIs change only where a defect or the platform needs it, and every break is in the
migration guide.

## 2. Approaches considered

| Approach | Trade-off | Decision |
| --- | --- | --- |
| Two releases: compatible fixes first, then the major | Fixes reach the shop sooner; two upgrades | not chosen |
| **One major with everything** | One migration; open defects wait for the whole release | **chosen by the owner** |
| Medium and above only | Smaller; leaves known defects | not chosen |

## 3. Platform baseline

| Item | Value |
| --- | --- |
| Payload peers (`payload`, `@payloadcms/*`) | `>=3.95.0 <4.0.0`; develop and test on 3.97.0. Before 3.95.0 a failed COMMIT resolves as success |
| React peers | `~19.0.9 \|\| ~19.1.10 \|\| ~19.2.9 \|\| ^19.3.1` (Payload's own range); develop on 19.3.1 |
| Next peers | `>=16.4.5 <17.0.0`; develop on 16.5.3 |
| Zod peers | `>=4.6.0 <5.0.0`; develop on 4.6.7. 4.5.x retains the last parse of recursive schemas |
| Node `engines` | packages with a Payload peer: `^22.23.5 \|\| ^24.22.3 \|\| >=26.13.1`; all others: `>=22.12.0` |
| Language and lint | TypeScript 6.0.3, `@types/node` ^22.20.8, ESLint 10.17.0, typescript-eslint 8.79.0, `@eslint-react/eslint-plugin` 5.30.10 in place of `eslint-plugin-react` |
| Build | esbuild 0.28.2, turbo 2.11.18, prettier 3.10.3, `@changesets/cli` 3.2.0 |
| Docs and demo | Astro 7.5.4, Starlight 0.43.4, flexoki 0.3.0, Vite 8.4.6, Playwright 1.66.1 |
| Calendar | `react-day-picker` 10.0.3 with `@daypicker/persian` 10.0.3 |

TypeScript 7 stays out: typescript-eslint and `@astrojs/check` do not support it, and its declaration output loses nested
`readonly`.

**ESM only.** Every package ships ESM with `.d.ts` files that resolve under NodeNext. The CommonJS builds go away: the
new Node floor can `require()` ES modules, and one format removes duplicated module state and wrong CommonJS types.
Runtime brands use `Symbol.for`, so two installed copies still recognise each other's objects.

## 4. Rules every package follows

- **R1 Lifetime.** Whatever starts a timer, listener, stream or loop also ends it. A deadline uses an owned
  `setTimeout` plus `AbortController`, cleared in `finally`; not `AbortSignal.timeout` or `AbortSignal.any` with a
  long-lived signal. A parent-signal listener is removed when the work settles.
- **R2 Bounds.** Every in-memory cache, registry and queue has a documented bound. Every stored queue has an end state
  for each row and a retention rule.
- **R3 Single flight.** Work that callers may request at the same time (health checks, credential loads, worker ticks)
  runs once and is shared.
- **R4 Prerender safety.** Code that a Server Component can call does not read the clock, randomness or request state
  in a way that aborts a prerender, and does not swallow Next.js control-flow errors.
- **R5 Failure is visible.** A partial or failed result is never reported as success. A log call never throws.
- **R6 Personal data.** Logs never hold SQL parameters, credentials, codes or full phone numbers.
- **R7 Compatibility across a deploy.** CMS and API deploy separately. A wire or contract change is additive, or the
  migration guide states the deploy order.
- **R8 Database changes** are listed in the migration guide with the columns and indexes they add.

## 5. Decisions per package

**logger** — The SDK does the default redaction itself (top-level keys and own keys of plain objects, copy on write); only
custom paths go to pino. Derived messages get the same cap and SQL-parameter cut as errors. Clock and trace-id reads run
outside the render's async context. Disabled levels cost nothing. The browser build honours the production build.

**plugin-kit** (internal) — One worker loop: a full batch is followed at once by the next, `tick()` coalesces, `stop()`
accepts a signal and a bounded wait, the loop survives a throwing logger, each pass has its own trace id, and
`worker.status()` tells the last pass, its result and the backlog hint. Payment and SMS expose this.

**payload-db** (internal) — Uses Payload's atomic `updateOne` where it fits, keeps its function signatures, claims a batch
in one statement where the database allows, exports `withTransaction` through `payload-hooks`.

**healthcheck** — Checks with the same name in one manager are an error. Concurrent runs share one flight per check. A
timed-out check keeps its flight, so probes cannot pile up. "No memory limit" is healthy with a null ratio; page cache is
not used memory. The core gets a framework-neutral `Request -> Response` route factory, which Next and Bun use; it opts
into request time explicitly. Signal handling is opt-in and never blocks the default exit. A non-critical check does not
fail readiness.

**payload-hooks** — Installation happens on `config.db.init`, so scripts and migrations have it. Before a Postgres COMMIT
with pending callbacks, a cheap probe detects an aborted transaction and drops the callbacks. Callbacks can be marked
background and are drained by `flush()`. Audit covers globals and records the user's collection.

**payload-revalidate** — The wire body gets an optional `expire` list, a subset of `tags`. The receiver calls
`revalidateTag(tag, { expire: 0 })` for those and `"max"` for the rest; expire wins in a merge. Delete and unpublish expire
the document's own tags; rules can name others. A failed lookup fails the save instead of losing it silently. Targets can
be added to the current transaction's batch. Sends are coalesced, bounded and retried long enough to survive a restart.

**payload-operations** — The client keeps the real HTTP status. Defined errors can cross a `"use cache"` boundary through a
serializable result form. A server hook observes every operation once. Timeout and body limit can be set per operation.

**payload-schema** — Zod is imported as a namespace and no longer passed into `schema()`, so browser bundles hold only what
they use. All invalid fields are reported together, with labels and translations. Draft saves follow Payload's exemption.
Text length counts UTF-16 units, as Payload does.

**payload-editor** — Refuses an undefined preset; accepts translations and editor config.

**persian and payload-fields** — Number parsing is linear in the input length, refuses misplaced separators, and accepts the
Persian comma, U+2212 and direction marks. `Intl` formatters are cached with a bound. Slug, date and money defects are
fixed; slug lookups run only when the slug changes. A Jalali list filter is added.

**seal and sms** — A provider cannot become active without its own credentials, copies included. Reports and leases are safe
across a restart. `enqueueSms` takes an idempotency key. Sent messages have a retention rule. Provider and CMS calls have
deadlines.

**payment** — Discounts are valid in the contract. The reconciler asks the provider without moving the customer's attempt to
`verifying`. An attempt that stays pending past its verify deadline plus five minutes ends as `expired` when no callback ever
arrived, and is otherwise retried with growing delay through an indexed `nextReconcileAt`. A callback without the expected
authority changes nothing. Provider references are stored whatever the answer. One slow provider does not hold up the others.

**seo** — A sitemap with a failed source fails by default instead of being cached as complete; `onSourceError: "skip"` opts
out. Next.js control-flow errors pass through. Metadata and JSON-LD can be resolved separately. The product entity gets
brand, identifiers and variants.

**tooling** — The bundler prints compiler errors, writes no timestamp and splits shared chunks. Unit tests use the dist that
turbo built. CI runs every integration suite on SQLite and Postgres, on the peer floor and the latest Payload, and on
Node 22 and 24, with caching.

## 6. What may be deferred

All confirmed bugs, leaks, security and performance findings are in scope. An additive API that the consumer does not need
and no defect requires may be left out; the plan names each one with its reason.

## 7. Proof

- Every fix has a test that failed first. Leak fixes are proven by a count (listeners, timers, heap, sockets, rows).
- A fixture app on Next 16.5.3 with `cacheComponents: true` builds with logger, healthcheck-next, seo and
  payload-revalidate.
- Build, lint, unit, type, SQLite and Postgres suites pass on the final tree, and the docs site builds.
- Coverage of each package's own source is at least 90 % of lines, or the plan names what is not reachable in a unit test.

## 8. Release

One changeset set: `major` for stable packages, `minor` for the 0.x packages (`payment`, `seal`, `sms`), which mark their
breaks there. A migration guide in `apps/docs` and an agent prompt in `docs/prompts` cover the consumer. The owner
publishes.
