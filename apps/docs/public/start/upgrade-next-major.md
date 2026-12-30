# Upgrade to the next major

Move a project with a Payload CMS, an API with workers and a Next.js storefront to this release, step by step.

**Topic:** migration
**Canonical page:** https://gecut.github.io/nexload-sdk/start/upgrade-next-major/
This page is for a host project, typically a pnpm monorepo with three applications: a Payload CMS on Postgres, an API that runs the `sms` and `payment` workers, and a Next.js 16 storefront. It moves the project from the published versions to this release.

Each step says who must act. Skip a row or a section that does not start with your case. The package guides hold the explanations, and this page links to them.

## The order in short

1. Update Node.js, the platform and all packages in one change. See [Before you start](#before-you-start).
2. Fix what the [compiler and the linter](#code-changes-that-the-compiler-finds) report.
3. Go through [what no compiler reports](#changes-that-the-compiler-does-not-find).
4. Generate the migration, and split it in two. See [Database and deploy order](#database-and-deploy-order).
5. Deploy: first migration, web, CMS, API. When no old process runs, do the second migration and rebuild the search keys.
6. Run the [checks](#checks-after-the-deploy).

## Before you start

### Versions

| Package | Before | After |
| --- | --- | --- |
| `logger` | 5.1.0 | 6.0.0 |
| `persian` | 1.2.0 | 2.0.0 |
| `payload-schema` | 3.1.0 | 4.0.0 |
| `payload-fields` | 4.3.0 | 5.0.0 |
| `payload-hooks` | 3.2.0 | 4.0.0 |
| `payload-operations` | 2.1.0 | 3.0.0 |
| `payload-editor` | 2.1.0 | 3.0.0 |
| `payload-preset` | 1.2.0 | 2.0.0 |
| `payload-revalidate` | 1.1.0 | 2.0.0 |
| `seo` | 1.1.0 | 2.0.0 |
| `payment`, `seal`, `sms` | 0.1.0 | 0.2.0, with breaking changes |
| `healthcheck` | 5.1.0 | 6.0.0 |
| `healthcheck-next` | 3.2.0 | 4.0.0 |
| `healthcheck-node`, `-bun`, `-payload`, `-otel`, `-prometheus` | 3.1.0 | 4.0.0 |
| `eslint-config` | 9.40.0 | 10.0.0 |
| `typescript-config` | 5.9.3 | 6.0.0 |

### Platform

| Item | Required | Note |
| --- | --- | --- |
| Node.js, for an application with Payload, `seo`, `seal`, `sms` or `payment` | `^22.23.5 \|\| ^24.22.3 \|\| >=26.13.1` | Update the image first |
| Node.js, for all other packages | `>=22.12.0` | `eslint-config`: `^22.13.0 \|\| >=24` |
| `payload`, `@payloadcms/*` | `>=3.95.0 <4.0.0` | 3.97.0 recommended. One exact version for all of them |
| `next` | `>=16.4.5 <17.0.0` | 16.5.2 or later recommended |
| `react`, `react-dom` | `~19.0.9 \|\| ~19.1.10 \|\| ~19.2.9 \|\| ^19.3.1` | |
| `zod` | `>=4.6.0 <5.0.0` | |
| ESLint | `^10.4.0` | Only with `eslint-config` |
| TypeScript | 5.5 or later | Tested with 5.9.3 and 6.0.3 |

[Installation](/nexload-sdk/start/installation/) gives the reasons.

### Packages that go together

Update everything in one change:

```bash
pnpm -r update --latest "@nexload-sdk/*"
```

If you update in parts, keep these groups whole:

| Update together | Why |
| --- | --- |
| `payload-hooks`, `payload-revalidate`, `payload-preset`, `payment` | Versions 3 and 4 of `payload-hooks` do not share an installation. With both, `runAfterCommit` throws |
| `payload-fields`, `payload-schema` | `payload-fields` 5 accepts only `payload-schema` 4 |
| `payload-operations`, `payment`, `sms` | A client of version 2 refuses the new contracts with `Invalid operation leaf`. The package manager does not warn, because `payload-operations` is no peer |
| `payload-schema` in each workspace package that defines or compiles entities; the same for presets of `payload-editor` | Objects of another major are refused |
| `sms` in each workspace package that calls `isSmsError` | An error of the old version has no brand |
| `persian` in each service that writes search keys or builds queries | The keys changed |
| `logger` in one service | All copies in one process share their configuration |

Look for a second version afterwards: `pnpm why -r @nexload-sdk/payload-hooks`, and the same for `payload-operations`, `payload-schema` and `logger`.

## Code changes that the compiler finds

Run the type check and the linter after the update, and fix what they report.

| Package | Only if you | Before | After |
| --- | --- | --- | --- |
| all | use `moduleResolution: "node"` | types found through `main` | `Bundler`, `Node16` or `NodeNext` |
| all | import from `dist` | `dist/index.mjs`, `dist/index.cjs` | the entry point of the package |
| `payload-schema` | use `z` from the factory of `schema()` | `({ fields, z }) => …` | `import * as z from "zod"`, and `({ fields }) => …` |
| `payload-schema`, `payload-fields/schema` | pass a value of a wrong type to a derived schema | compiled, failed at run time | a type error, also for the ID of a nested relationship |
| `payload-schema` | use members of `ZodPipe` on a text schema with a rule | `ZodPipe` | `ZodString` |
| `payload-fields` | import the calendar yourself | `react-day-picker/persian` | `@daypicker/persian` |
| `payload-hooks` | pass a `logger` to `afterCommitPlugin()` | `{ error }` | `{ error, warn }` |
| `payload-revalidate` | have your own fake of `Revalidator` | `hooks`, `globalHooks`, `send`, `flush` | also `enqueue`, and `flush` gives a boolean. Or use `createTestRevalidator()` |
| `payload-operations` | use `errors.X()` in an operation without `errors` | allowed by the types | declare the error in the contract |
| `healthcheck-otel` | read `OtelMetricRecord.value` | number, boolean, text or `null` | a number |
| `sms` | check `reason` of `EnqueueSmsResult` exhaustively | `"invalid-receptor"` | also `"duplicate"` |
| `sms` | have test doubles of `SmsServer` or `SmsWorker` | `sendNow`, `worker`; `start`, `tick`, `stop` | also `flush`; also `status` |
| `payment` | list `PaymentErrorCode` exhaustively | | also `CMS_TIMEOUT`, `VERIFICATION_IN_PROGRESS`, `REFUND_IN_PROGRESS` |

**The direct Zod import.** This command finds the factories. The guide has [all steps](/nexload-sdk/packages/payload-schema/guides/#1-import-zod-yourself).

```bash
rg -nU "\.schema\(\s*\(\{[^}]*\bz\b" --type ts
```

In every file that the browser loads, also write `import * as z from "zod"` in place of `import { z } from "zod"`. One old import brings all of Zod into the bundle.

### ESLint and TypeScript presets

Only if you use `eslint-config` or `typescript-config`:

* Rename `react/*` rules in overrides and in disable comments. ESLint reports an old name as an error. The new names are in the [ESLint guide](/nexload-sdk/packages/eslint-config/guides/#react-rules).
* `no-console` now reports `console.warn` and `console.error` too. Use the logger.
* ESLint 10 looks for `eslint.config.*` from the folder of each file, not from the current folder. Check a monorepo with one config at the root and others below it.
* If you set `files` in `nexloadConfig`, check that it covers everything that you want to lint. Before, it did not limit the presets.
* A project that extends `node.json` or `react.json` and includes files outside `src` gets TS6059. Set `"rootDir": "."` together with `"noEmit": true`.
* TypeScript 6 loads no `@types` package on its own. Set `"types": ["node"]` with `base.json`, `react.json` or `vite.json` where the code uses Node.js.
* In a test that boots Payload without a config file, set `typescript: { autoGenerate: false }` in the Payload config. Else `payload generate:types` does not end.

See [Paths and TypeScript 6](/nexload-sdk/packages/typescript-config/guides/#paths-and-typescript-6).

## Changes that the compiler does not find

### Start each application once: these stop the start or the build

| Package | Only if you | What happens now | What to do |
| --- | --- | --- | --- |
| `healthcheck` | have two checks, or two collectors, with one name | `HEALTHCHECK_INVALID_CONFIG` | Give each a name. A second Payload check takes `name` |
| `healthcheck` | set `timeoutMs: 0`, or a `concurrency` that is no whole number of 1 or more | the same | Set a real limit |
| `healthcheck-next` | set `allowCidrs` with a malformed range | the same | One `/`, prefix from 0 to 32 |
| `healthcheck-next`, `seo` | export `dynamic`, `revalidate`, `runtime` or `fetchCache` from a route, and turn on `cacheComponents` | Next.js refuses the route | See [Next.js routes](#nextjs-routes) |
| `payload-revalidate`, `payload-operations` | have a username or a password in `url` or `baseURL`, such as in the CMS URL | `TypeError` at creation. Before, each call failed on Node.js | Take it out of the URL. Send a token in a header |
| `payload-operations` | have two names that differ only in letter case, or `access.overrides` that inherits a rule | refused | Rename. Set each rule on the tree itself |
| `payload-operations`, `payload-revalidate`, `sms`, `payment` | set a timeout or interval above 2147483647 ms | refused | Use a value that a timer can hold |
| `payment` | set `leaseMs` that is not above `adapterTimeoutMs + cmsTimeoutMs` | `RangeError` from `worker()` | Raise it, or leave it out |
| `payment` | name a `receiptUploadCollection` that is added after `paymentPlugin` | `TypeError` | Add the collection first |
| `payment` | run on SQLite without `transactionOptions`, on Postgres with `transactionOptions: false`, or on MongoDB | `TypeError` at init | `transactionOptions: {}` on SQLite, with a file and not `:memory:`. Leave the option out on Postgres. MongoDB is not supported |
| `payload-schema` | have a static default of `""` for a slug, or one outside `minRows` and `maxRows` | fails in `defineEntity` | Remove or correct it |
| `payload-schema` | write `minimum`, `maximum` or `defaultValue` of a date without seconds | fails when the module loads | `2026-01-01T10:00:00Z` |
| `payload-schema` | use `payload.blockReferences` in `field.blocks()` | `RESERVED_PAYLOAD_OPTION` | Use `field.native()` |
| `payload-fields` | write a date bound such as `"2025/09/24"` or `"1404-07-02 10:00"` | throws when the module loads | Gregorian with dashes. Jalali with a time: with slashes |
| `payload-editor` | call `createEditor({ preset })` or `createEditor({ features })` with `undefined` | `PAYLOAD_EDITOR_DEFINITION_REQUIRED` | Leave the key out |
| `seo` | name a nested, unknown, `join` or `virtual` field in `freshness` | Payload does not start | Top-level names: `"content"`, not `"content.body"` |
| `seo` | have a field `seoAutomatic` in `redirects` already | Payload does not start | Rename your field |

### Every service: Node.js, logs and health

**ES modules only.** Only if a tool loads the packages with `require()` and cannot load ES modules, such as Jest without its ES module mode: add a setting that transforms them. `require()` of Node.js 22.12 or later works.

**Logger.** Only if you read log lines by machine, or log in a browser:

| Before | After |
| --- | --- |
| `msg` and `err.message` of a failed query hold the parameters | the text ends before `params:`; a `msg` from an error has at most 500 characters |
| `{ error: new Error("m") }` gives `{}` or its own properties | the same record as under `err` |
| `redact.paths` of `getPayloadLoggerConfig().options` has the default paths | only yours. Pass `options` on as a whole, because the default redaction is in `hooks`, `onChild` and `formatters` |
| A production browser logs `debug`, with stacks | `info`, without stacks. Call `configureLogger({ service, level: "debug" })` there to keep it |
| A log call ends a prerender with `cacheComponents` | the page is prerendered. A page that catches a failed read, logs it and shows a fallback can be stored with the fallback: let the read throw, or render it at request time |
| A `Request` or `Headers` as a field in an Edge function throws, or is empty | its content is written, with the sensitive keys censored. Log chosen fields |
| Next.js runs `instrumentation.ts` in the build | Next.js 16.5 does not. Set `SERVICE_NAME` in the build environment |

The [logger guide](/nexload-sdk/packages/logger/guides/#migration-from-v5) links to the full list.

**Health.** Only if you use a health route or a metrics route:

| Only if you | Before | After | What to do |
| --- | --- | --- | --- |
| protect a route with `bearerToken` | `Authorization: <token>` accepted too | only `Authorization: Bearer <token>`, else 401 | Change the scraper and the uptime monitor first. The old version accepts `Bearer` too |
| rely on readiness during a shutdown | the Node adapter listened to `SIGTERM` and `SIGINT` | it listens only when asked | Set `shutdownSignals: ["SIGTERM", "SIGINT"]`, or call `health.setShutdownState(true)` |
| use `shutdownCheck()` | liveness and readiness | readiness only | Prefer the default |
| use the strict status policy | a failed optional check gives 503 | 200 | Use `reportToHttpStatus(report, policy)` in your own handlers |
| set `cache-control` in `headers` of a route | your value | always `no-store, max-age=0` | Remove it |
| use `memoryCheck()` | compared with the host when there is no limit | `ok` without a memory limit | Set a limit on the container. Lower thresholds that you raised because of the page cache |
| use `httpCheck` with an `expectedStatus` that accepts a redirect | followed the redirect | does not follow it | `redirect: "follow"` for the old way |
| read `totalDocs` of `payloadHealthCheck` | counted on each run | `null` without `expectedMinDocuments` | |
| alert on the `"all"` scope | critical only with `critical: true` | critical when it is so in one of its scopes | Expect `unhealthy` there |
| filter on the OTel attribute `status` | an attribute | gone; the value is 1, 0.5 or 0 | `health.check.status < 1` |
| read the codes of `httpCheck` | a `validateBody` that throws gives `HEALTHCHECK_DEPENDENCY_UNAVAILABLE` | `HTTP_BODY_MISMATCH` | |
| read the JSON report by machine | only the query and hash of a URL were removed | user and password too; a `Date` is text, a `bigint` is a string | |
| compare the text of a scrape | no `# TYPE` lines | one group with `# TYPE` for each metric | Update the test |

**Persian text.** Only if you call `persian` directly:

| Only if you | Before | After |
| --- | --- | --- |
| parse amounts while somebody types | `parseNumber("1,")` is `1` | `null` means "not finished". Keep the raw text, and block the save while it gives `null` |
| strip separators before `parseNumber`, `parseMoney` or `parseMoneyToMinorUnits` | needed | remove that code. It brings wrong amounts back: `125,5` becomes 1255 |
| give date text to `toValidDate`, `formatJalali` or `formatRelativeTime` | almost any text | full ISO form only, else `null`. `toJalali` and the start and end functions throw a `RangeError` |
| write negative numbers for a machine | `-۵` | U+200E, U+2212 and `۵`. Use `digits: "latin"` for files, URLs and APIs |
| call `formatNumber` with text such as `"125,5"` | `۱٬۲۵۵` | throws a `RangeError` |

### Error classes

Only if you have a subclass of `SealError`, `SmsError` or `PaymentError`: `instanceof` with it is now true for its own errors only. `isSealError`, `isSmsError` and `isPaymentError` recognise all errors of a package, and so does `instanceof` with the base class.

### Next.js routes

Only if your storefront has these files:

* **Health routes.** Delete the exports `runtime`, `dynamic`, `revalidate` and `fetchCache`. The route runs at request time without them. See the [route guide](/nexload-sdk/packages/healthcheck/next/guides/).

* **`app/sitemap.ts` and `app/robots.ts`.** Replace `dynamic` by `await connection()`, and read `SITE_URL` in a function after it. `next build` then needs neither the URL nor the CMS:

  ```ts
  // before
  export const dynamic = "force-dynamic";

  export default async function robots() {
    return createRobots({ site: await getSite() });
  }
  ```

  ```ts
  // after
  import { connection } from "next/server";

  export default async function robots() {
    await connection();
    return createRobots({ site: await getSite() });
  }
  ```

* **`app/api/revalidate/route.ts`.** Read the secret in the request, not at the top of the file. Else `next build` stops without the secret. Copy the [receiver](/nexload-sdk/packages/payload-revalidate/guides/#receiver-signed-and-unsigned).

* **`proxy.ts`.** Send the 404 of an unknown address and the 308 of an old one from there, both with `Cache-Control: no-store`. Without it a CDN keeps the 404 after the page is published. Copy the [route lookup](/nexload-sdk/packages/seo/guides/#route-lookup-308-redirects-and-404-proxyts).

* **The start command.** Do not use `next start -H 127.0.0.1` with this `proxy.ts`. The 404 then loses its `no-store`, and can become a 500 behind a proxy that ends TLS. Use `-H localhost`, `-H 0.0.0.0` or no `-H`.

### Storefront: SEO

Only if you use `seo`:

| Before | After | What to do |
| --- | --- | --- |
| A failed sitemap source is skipped | `createSitemap` throws | Keep that for a cached sitemap. `onSourceError: "skip"` only for one that is made for each request. Give each read a timeout |
| Sources are read one after another | at the same time | Put them in one source when the CMS cannot take it |
| `Product.name` is the meta title | the title of the document | Check that buyers should see it |
| `/shop/a%2Cb` in canonical, sitemap and JSON-LD | `/shop/a,b` | Update tests. Remove code that decodes the output |
| A page whose canonical adds a trailing slash is not in the sitemap | it is | Set `noIndex` if it must stay out |
| A custom robots rule for `*` reaches only the group `*` | every group that no preset blocks | Read `/robots.txt`. If `*` closes the site, add `allow: /` to each crawler that may still read it |
| `/api/seo/route` answers a custom redirect with 404 | 308, when you add the branch | Copy the [endpoint](/nexload-sdk/packages/seo/guides/#cms-endpoints-you-own-these) |
| A rename keeps a redirect that leads to a deleted page | it is replaced | |
| `publishedAt` in a trusted call is ignored | kept, if no date is stored | Remove it where it has no reason |

The function `path` now also runs for the preview of an unfinished form in the admin panel. It must have no side effects.

### Storefront and API: operations client

Only if you use `payload-operations`:

| Before | After | What to do |
| --- | --- | --- |
| Each foreign answer is `INTERNAL_SERVER_ERROR` 500 | its real status and code, with `defined: false`. A wrong `baseURL` gives `NOT_FOUND` | Use `isDefinedError` before you read a code as a business answer |
| A handler that throws an undeclared `BAD_REQUEST`, `PAYLOAD_TOO_LARGE` or `UNSUPPORTED_MEDIA_TYPE` reaches the caller | a logged 500 | Declare the error, and throw `errors.X()` |
| Asynchronous refinements, transforms and codecs work | the call fails | `operation({ async: true, … })`. Look for them before the deploy |
| `safe()` returns a tuple around `redirect()` and `notFound()` | it rejects with that error | Remove code that throws it again |
| `application/jsonp` and similar are accepted | only `application/json` | |
| Tests look up an endpoint by its path | one `POST` endpoint for the set | Call `handleEndpoints` from `payload` |
| The timer of a call does not hold the process | it does, until the call ends | |

```ts
if (error.code === "NOT_FOUND") {} // before
if (isDefinedError(error, "NOT_FOUND")) {} // after
```

See [Migrating to 3.0](/nexload-sdk/packages/payload-operations/guides/#migrating-to-30).

### CMS: import map and styles of the panel

Only if you use `payload-fields`: run this in the CMS, and commit the result.

```bash
pnpm payload generate:importmap
```

Until then, dates and amounts have the list filter of Payload. Remove `disableListFilter` where you set it because of the Gregorian filter. "Equals 1250" on an `IRR` field that shows toman now means 1,250 toman.

Only if you have CSS or browser tests for the panel:

| Before | After |
| --- | --- |
| `.money-field:has(> input:read-only)` | `.money-field:has(> .money-field__text)`. A locked amount is a `span`, not an `input` |
| `.money-field > input + span` | `.money-field__currency` |
| `.jalali-date-field__input { direction: rtl; }` | delete it. The input has the direction of the page |
| `.jalali-date-field > p[role="alert"] { order: -1; }` | delete it. The message stands before the input |
| The message about an unreadable value comes with each key | it comes when the field is left |
| `admin.className`, `style`, `width`, `placeholder` do nothing | they are used. Check that the rules of these classes fit |

### CMS: values, dates and text

**Emptied text is `null`.** Only if you use `payload-schema` or a slug field. An optional text, textarea, slug or date that somebody empties is stored as `null`, not as `""`. An old row keeps `""` until its next write, so look for both:

```ts
where: { subtitle: { equals: "" } } // before
where: { or: [{ subtitle: { equals: null } }, { subtitle: { equals: "" } }] } // after
```

Check code in the storefront that reads such a text without a test for `null`.

**Datetimes need seconds.** Only if a client writes dates of `payload-schema`, or parses them with `z.iso.datetime()`. Zod 4.5 and later refuse `2026-01-01T10:00Z`. An `<input type="datetime-local">` leaves the seconds out:

```ts
const publishedAt = `${input.value}+03:30`; // before
const publishedAt = input.value ? new Date(`${input.value}+03:30`).toISOString() : null; // after
```

**Text and dates of `payload-fields`.** Only if a client, a seed or an import writes text:

| Only if you | Before | After |
| --- | --- | --- |
| send an amount as text, such as `"125,000 تومان"` | `125` stored | refused. Send the number of minor units |
| set `display: { digits: "latin" }` on a money field | Persian digits | Latin digits |
| send rows of a `blocks` field with amounts as text, without `blockType` | `125` stored | read only when every block with that name has an amount there. Send `blockType` |
| send `"1404-07-02"` | a Gregorian date of the year 1404 | 2 Mehr 1404 |
| send `"2025/09/24"` | a Jalali date of the year 2025 | refused. Gregorian dates have dashes |
| send a date without `Z` or an offset | the time zone of the server, or UTC | the time zone of the field |
| set `max` without a time | the last day was refused | the whole day is allowed. Remove a day that you added. Write the time for an exact end |
| set `min` without a time with `monthOnly` | the month of that day was refused | the whole month is allowed |
| duplicate a document with a unique mobile, code, card or Sheba | refused, or a number with " - Copy" | the field is empty. A required one needs a new value in `data` |

See the [migration tables](/nexload-sdk/packages/payload-fields/guides/#migration-to-50).

**Slugs.** Only if you use `slugField`:

* A title without letters gives `null`, and equal slugs beyond the 50th get a random suffix.
* Remove hooks that turn an empty slug into `null`. On MongoDB, test two documents without a slug.
* With `drafts.autosave`, use a function for `regenerateOnSourceChange`, such as `(storedDocument) => !storedDocument.publishedAt`. With `false` the first title of an autosave now gives the slug for good.
* A `generator` that gives no slug answers 500.

**Locales.** Only if you write with `locale: "all"`:

* Payload 3.90 and later refuses such an update in a collection with a localized number, `moneyField` included. Write one locale at a time.
* A localized container, such as `{ type: "group", localized: true }`, still runs no hook for each locale. Write one locale at a time, or [localize the fields](/nexload-sdk/packages/payload-fields/guides/#localized-containers).

**Writes with `payload-schema`:**

| Only if you | Before | After | What to do |
| --- | --- | --- | --- |
| read drafts | a wrong value was refused | stored; publishing refuses it | Accept unfinished values, or set `versions: { drafts: { validate: true } }` |
| read `error.data.errors` | the first field, with a path inside the value | all fields, with labels; one entry for each field | Remove wrappers that add labels. Set your words with `z.config()` |
| have `beforeValidate` or `beforeChange` hooks | saw checked values only | can see a wrong value | Do not trust the shape there |
| change a value in `beforeChange`, for example into a hash | stored on create | refused when the schema does not accept it | Let the schema accept the stored value |
| set `validate` on a compiled field | checked apart | that field is reported alone | Give the rule to the [factory](/nexload-sdk/packages/payload-schema/guides/#your-own-rule) |
| set `minRows` on an optional `array` or `blocks` | `[]` was refused | accepted | `required: true` |
| reuse fields of an entity with `relationshipIdSchema` in one without it | every string or number was accepted | they keep the ID schema of the first entity | Set `relationshipIdSchema` on the second one too |
| have texts with emoji near `maxLength` | an emoji such as `"👍"` counts 1 | it counts 2 | Raise `maxLength`, also of `schemaFields.ltrText` |

**Editor.** Only if you use `payload-editor`:

* Payload 3.90 and later enforces `allowedCollections` on the server. Move or remove nodes of other collections before you narrow the list.
* Import Lexical through `@payloadcms/richtext-lexical/lexical/*`, not from `lexical` or `@lexical/*`.

### CMS: hooks, audit and revalidation

**After the commit.** Only if you use `payload-hooks`:

* Callbacks no longer run for data that was rolled back. The new warnings are `payload-hooks.after_commit.transaction_aborted`, `callback_dropped` and `callback_unverified`.
* The save waits for each callback, as before. Give one that sends a request `{ background: true }`.
* `logOperation("afterChange")` returns the saved document, not the submitted data.
* The audit logs updates of globals as `payload.global.updated`. `auditPlugin({ globals: false })` turns that off. Entries have the new fields `userCollection` and `status`, so update tests that compare a whole entry.

**Revalidation.** Only if you use `payload-revalidate`:

* Use `enqueue()` in place of a request from a callback. The save then waits for nothing, and the targets of one transaction go out together:

  ```ts
  runAfterCommit(req, `stock:${id}`, () => revalidator.send({ tags })); // before
  revalidator.enqueue(req, { tags }); // after
  ```

* Give a route pattern a type: `{ path: "/shop/[slug]", type: "page" }`. The plain string is dropped with a warning in a hook, and `send()` throws.

* Tags that name the `id` or the old `slug` of a removed or renamed document expire at once. All others stay on `"max"`. So check three things: tags from another field need the rule `expire`; tags of localized slugs need the `id`; a shared tag such as `tenant:1:catalog` also names document `1`, so write `tenant1:catalog`. See [What expires at once](/nexload-sdk/packages/payload-revalidate/guides/#what-expires-at-once).

* **Prebuilt pages.** Only with `cacheComponents: true` and `generateStaticParams`: set `partialPrefetching: true` in the web app, or return the typed pattern next to the tag. Do one, never both: together they give HTTP 500 on some pages. Do it before the new CMS starts. See [Prebuilt pages](/nexload-sdk/packages/payload-revalidate/guides/#prebuilt-pages).

* Keep the sender on `globalThis`, as in the [sender setup](/nexload-sdk/packages/payload-revalidate/guides/#sender-setup), when `instrumentation.ts` flushes it. The same file no longer stops `next build` without the secret.

* A collection that is saved with `select` needs `_status`, `deletedAt`, `updatedAt`, `slug` and the fields of your rules in `forceSelect`.

* When the database read of a hook fails in a transaction, the save now fails too.

* Tests that compare a whole batch need the field `expire`.

### CMS: credentials with `seal`

Only if you spread `sealedCredentialsField()` into a collection or global with `versions.drafts`. Every write there now fails with a 500 that names it. `versions` without drafts works. Go in this order:

1. **Before the update,** list the pending drafts. Publish each one, or copy its values:

   ```ts
   const pending = await payload.findVersions({
     collection: "providers",
     pagination: false,
     where: { and: [{ latest: { equals: true } }, { "version._status": { equals: "draft" } }] },
   });
   ```

2. Turn drafts off, and generate a migration: `versions: { maxPerDoc: 10 }`. Documents that were never published are then read like all others.

3. Enter the credentials again in each document that was ever published from a draft. Do not trust `hasCredentials: true` there.

### CMS and API: `sms`

| Only if you | Before | After | What to do |
| --- | --- | --- | --- |
| activate a provider in a seed, a test or the panel | accepted without credentials | 422 `INVALID_CREDENTIALS` | Give `credentialsInput` in the same write |
| activate providers with one update call for many | accepted | 409 `INVALID_TRANSITION` | Activate one by id |
| catch an error of a write to `sms-providers` | an `SmsError` | an `APIError` | Read `error.cause` with `isSmsError` |
| send sensitive messages through the queue | sent again after a lost lease | sent at most once for each claim; then `failed` with `CLAIM_LIMIT` | Expect a message that is lost. The person asks for a new code |
| read the log row right after `sendNow` | written already | the write goes on after 1 s | `await sms.flush()` first |
| read `sms-messages` with `select: { sensitive: false }` | tokens shown | no tokens | Leave `sensitive` in |
| catch a slow CMS | no limit | a `TimeoutError` after `cmsTimeoutMs`, 10 s. It is no `SmsError` | |
| make a new worker for each `tick()` | worked | loses the results that CMS did not take | Keep one worker for the process, and call `stop()` |

### CMS and API: `payment`

**Setup**

| Only if you | Before | After | What to do |
| --- | --- | --- | --- |
| create or enable a provider method in a seed, a test or the panel | accepted without credentials | 422. A method that is enabled already stays editable | Pass `credentialsInput` |
| duplicate an enabled method | an enabled copy | refused, because a copy has no credentials | Duplicate with `isEnabled: false` |
| turned transactions off, or use SQLite | each write was stored on its own, and a failure halfway could lose a payment | Payload does not start | See the [database](/nexload-sdk/packages/payment/guides/#database) settings |
| have hooks of your own on `payment-*` collections | ran for every change | do not run for most moves of an attempt; field hooks see none | Use the [events](/nexload-sdk/packages/payment/guides/#events) |
| call `cancelInvoice` or `markDelivered` in an after-commit callback | each write was stored | rejects with a `TransactionEndedError` | A new request: `createLocalReq({}, payload)` |
| run the API on Bun or behind a proxy | – | a callback can be silent for `2 × adapterTimeoutMs + 3 × cmsTimeoutMs`, 60 s by default | Set the [idle timeout](/nexload-sdk/packages/payment/guides/#idle-timeout-of-the-host) of the start and callback routes above it: `server.timeout(request, 65)`, and `proxy_read_timeout` in nginx |
| wrote an adapter | `pending` from `inquiry` was asked again for ever | it means that nobody has paid, and ends an abandoned attempt | Answer `retryable` while the provider holds money. Run `runAdapterContract` again |
| have a provider whose callback has no authority | the attempt was verified | `pending`, and nothing changes | `callbackAuthority: "none"` on the descriptor |

**Behaviour**

| Only if you | Before | After | What to do |
| --- | --- | --- | --- |
| start a payment again after an error | `INVALID_TRANSITION` without a status | `INVALID_TRANSITION` with `details.status` | Take a new key only when the status says that the attempt has ended. While it is `verifying` or `paid`, a new key starts a second payment. See [Which idempotency key](/nexload-sdk/packages/payment/guides/#which-idempotency-key) |
| repeat a start with the key of a customer who has a redirect | the redirect, also when the invoice was closed | `INVOICE_NOT_OPEN` once the invoice is paid or cancelled, `INVOICE_EXPIRED` once it is expired | Show the state of the invoice, and take no new key |
| show a result page | `status=paid` | also `status=paid&late=1` when the invoice could not take the payment, and `pending` when CMS does not answer | Announce a refund, and read the state again |
| count open attempts | an abandoned one stayed `redirected` or `verifying` | `expired`, without an event | Read the status, not the events |
| handle `onAttemptFailed` | only for open attempts | also for one that is `cancelled` or `expired` | Expect it |
| refund by hand in `onInvoicePaidLate` | always | not when `payload.cancelQueued` is `true`: the engine asks the provider | Check the field, or the money goes back twice |
| start two provider refunds of one invoice | the second was queued | 409 `REFUND_IN_PROGRESS` | Wait, and send an `idempotencyKey` with your own refund calls |
| refund through the provider after a manual refund of the same invoice, or retry such a refund | sent, and could pay the manual part twice | 400 `REFUND_NOT_SUPPORTED` with `reason: "prior-manual-refund"` | Refund the rest manually. Provider refunds first and a manual one after them work |
| have slow event handlers | the customer waited | the operation waits 3 s, the job 30 s. The handler goes on, and in the job it counts as a failed try | Make them safe to run twice |
| list methods or start one that was disabled, or that has no adapter on the API | listed as available, or started | `available: false`, or `METHOD_UNAVAILABLE` | Register the adapter. Show a new list |
| refund a part of an invoice that repeats an item id | could name the wrong line | 400 `REFUND_NOT_SUPPORTED` | Give each line its own id |
| refund by hand after `onTaskFailed` | – | new codes, such as `REPORT_MISSING` | Check at the provider first: it may have done the work |

### Shutdown

Only if you run the API or the CMS in containers. Workers now have a time limit, and they stop side by side. The order is: readiness to 503, HTTP server and all workers together, `sms.flush()`. In the CMS: `flushAfterCommit(payload)`, `revalidator.flush()`, `payload.destroy()`. Stop the API before the CMS.

```ts
// before
await smsWorker.stop();
await paymentWorker.stop();
// after
await Promise.all([server.stop(), smsWorker.stop({ timeoutMs: 15_000 }), paymentWorker.stop({ timeoutMs: 15_000 })]);
await sms.flush();
```

Next.js handles the signal itself. A CMS in `next start` needs `NEXT_MANUAL_SIG_HANDLE=1` and a listener of its own. Copy both sides, with their limits, from [Shutdown order](https://github.com/gecut/nexload-sdk/blob/main/docs/architecture/SHUTDOWN.md).

### Alerts and dashboards

Only if you alert on log events:

| Event | Change |
| --- | --- |
| `seo.sitemap.source_failed` | silent by default. Watch failed requests of `/sitemap.xml` |
| `payment.attempt.unresolved` | one line for each pass: `count`, `attemptIds`, `providers`, `oldestAgeMs`. Before, one for each attempt with `attemptId` |
| `payment.event.dispatch_failed` | an error line at the 10th try. Before, always a warning |
| `sms.messages.completed` | can have `outcome: "failure"`, and the level `warn` |
| `seo.redirect.preserved` | `warn` with `reason: "other-document"` when a person wrote the row for another page |
| `revalidate.*` | `collection` and `id` only when they are equal for all changes of the request |

Add alerts on these new events:

* `logger.write.failed`: a log call to fix.
* `sms.worker.reports_lost` and `sms.report.dropped`: messages that may go out again.
* `payment.task.paid_attempt_cancelled` and `payment.task.cancel_unconfirmed`: check at the provider whether a paid invoice still has its money.
* `payment.card_to_card.submitted_late`: a customer reported a card transfer for an invoice that was paid another way or cancelled. Give the money back by hand.
* `payment.task.pending_long`: a task that the provider has not finished after 3 days.
* `sms.worker.stop_timed_out` and `payment.worker.stop_timed_out`: the time limit of the shutdown is too short.
* `revalidate.batch.dropped`: pages that keep old content.

## Database and deploy order

### What changes

| Package | First migration, before the new CMS | Second migration, after the last old CMS process |
| --- | --- | --- |
| `sms` | `sms_messages.idempotency_key`, unique index | drop `sms_messages_id` of `payload_locked_documents_rels` |
| `payment` | columns below, three indexes | drop six columns of `payload_locked_documents_rels` |
| `seo` with `redirects: true` | `redirects.seo_automatic`; also `_redirects_v.version_seo_automatic` if the collection has versions | – |
| `seal`, only if you turned drafts off | – | the columns of the drafts |
| `payment` with `schedules`, optional | table `payload_jobs_stats`, column `payload_jobs.meta` | – |
| all others | – | – |

The new columns of `payment`:

| Table | Column |
| --- | --- |
| `payment_attempts` | `next_reconcile_at` (indexed), `redirected_at`, `reconcile_tries`, `method_snapshot_mode` |
| `payment_events` | `next_dispatch_at` (indexed) |
| `payment_tasks` | `claims`, `polls` |
| `payment_refunds` | `idempotency_scope` (unique index) |

Old rows need no data migration. Each new column is nullable or has a default.

### Why two migrations

`payload migrate:create` writes all changes into one file. Do not run that file while an old CMS process runs. The old code reads the lock columns with each update. Without them a save in its panel fails for every collection, and it cannot start or record a payment.

If you can stop the CMS: stop it, run the generated file unchanged, and start the new version. Else split the file:

1. Generate it with the new code:

   ```bash
   pnpm payload migrate:create next_major
   ```

2. Take each statement that **drops** something of `payload_locked_documents_rels` out of `up`, and its counterpart out of `down`. Keep them for later. Do the same with every other `DROP` of a column that the old CMS reads, such as the ones of turned-off drafts.

3. On Postgres, with the default schema, this is what stays for `sms`:

   ```sql
   ALTER TABLE "sms_messages" ADD COLUMN "idempotency_key" varchar;
   CREATE UNIQUE INDEX "sms_messages_idempotency_key_idx" ON "sms_messages" USING btree ("idempotency_key");
   ```

   Each `CREATE INDEX` blocks writes to its table while it runs. Use a quiet hour when `payment_attempts` is large.

4. When no old CMS process runs any more, create an empty migration. Confirm the question about a blank file:

   ```bash
   pnpm payload migrate:create drop_locks
   ```

   Put the statements of step 2 into it, and run it:

   ```sql
   -- sms
   ALTER TABLE "payload_locked_documents_rels" DROP CONSTRAINT "payload_locked_documents_rels_sms_messages_fk";
   DROP INDEX "payload_locked_documents_rels_sms_messages_id_idx";
   ALTER TABLE "payload_locked_documents_rels" DROP COLUMN "sms_messages_id";

   -- payment: Postgres drops the foreign keys and indexes with the columns
   ALTER TABLE "payload_locked_documents_rels"
     DROP COLUMN "payment_invoices_id",
     DROP COLUMN "payment_attempts_id",
     DROP COLUMN "payment_verifications_id",
     DROP COLUMN "payment_refunds_id",
     DROP COLUMN "payment_tasks_id",
     DROP COLUMN "payment_events_id";
   ```

Do not commit the second file earlier. `payload migrate` and `prodMigrations` run every migration that is still open. After it, the old CMS version cannot run on this database any more.

### Deploy order

| # | Step | Why here |
| --- | --- | --- |
| 1 | Change scrapers and monitors to `Authorization: Bearer <token>` | Old and new versions accept it |
| 2 | First migration | The old CMS works with the new columns. The new one needs them |
| 3 | Web app | It then sends numbers and full datetimes before the CMS asks for them, and its prebuilt pages are ready for `expire` |
| 4 | CMS | |
| 5 | API, soon after | Until then, a sensitive message that the old API claimed and did not send ends as `CLAIM_LIMIT` |
| 6 | Wait until no old process runs, in all services | |
| 7 | Second migration | |
| 8 | Rebuild the search keys, and run the clean-up below | An old service does not find a rebuilt key |

The contracts between web, CMS and API work in any order. The order above only avoids the gaps in between. Wait with two things until CMS and API are both new: the first payment method with a negative `adjustmentPercent`, and `blockWhileVerifying`.

### Rebuild the search keys

Only if you store keys of `persian`: a `searchKeyField`, a column of your own, or an external index. `آینه`, `مؤسسه` and `پائیز` now give `اینه`, `موسسه` and `پاییز`. Until the rebuild, a search with one of these letters can miss a row.

Use SQL. Do not save the documents: an empty update of a published document that has a newer draft takes it offline.

```sql
UPDATE products
SET search_key = btrim(regexp_replace(translate(search_key,
  U&'\0622\0623\0625\0671\0624\0626\0629\06C0\0640',
  U&'\0627\0627\0627\0627\0648\06CC\0647\0647'), ' +', ' ', 'g'))
WHERE search_key ~ U&'[\0622-\0626\0629\0640\0671\06C0]';
```

Run it for `products_locales` when the key is localized. With versions, also for `_products_v` and `_products_v_locales`, where the column is `version_search_key`. For a large table, add a range of `id`. For another database, see [Rebuild stored keys](/nexload-sdk/packages/payload-fields/guides/#rebuild-stored-keys-after-an-update).

### Clean up once

Nothing breaks without these.

```sql
-- sms: the claim query then leaves out the messages that the old version finished
UPDATE sms_messages SET next_attempt_at = NULL WHERE status IN ('sent', 'failed');
-- sms: tokens that a lost process of the old version left behind
UPDATE sms_messages SET tokens = NULL WHERE sensitive = true AND mode = 'queued' AND status IN ('sent', 'failed');
-- payment: values of a failed query in the last error of an event
UPDATE payment_events SET last_error = NULL WHERE last_error LIKE '%Failed query:%';
```

* **Payment events.** If a handler queries through the driver itself, such as `payload.db.pool.query`, run the last statement without its `WHERE`.

* **Attempts that stay `verifying`.** The engine asks about them at most every 6 h and does not end them. When you have checked at the provider that nobody paid, you can end them by hand:

  ```sql
  UPDATE payment_attempts SET status = 'expired', next_reconcile_at = NULL, updated_at = now()
  WHERE status = 'verifying' AND reconcile_tries >= 10 AND created_at < now() - interval '30 days';
  ```

* **Redirects.** Rows from before the upgrade count as manual, and a `from` such as `/old/` matches only after its next save. The [script](https://github.com/gecut/nexload-sdk/blob/main/skills/seo/references/migration-v1-v2.md#redirects) repairs all of them. Look at rows with a literal `?`, `#` or a space at the end first.

* **Public dates.** A published document that is older than the `seo` plugin gets its `publishedAt` at the next public save. The [script](/nexload-sdk/packages/seo/guides/#documents-older-than-the-plugin) fills all at once. Do not use `payload.update` for it.

## Checks after the deploy

Requests:

```bash
curl -i -H "Authorization: Bearer $HEALTH_TOKEN" https://shop.example/api/health/readiness # 200
curl -i https://shop.example/robots.txt    # the site URL of this server
curl -i https://shop.example/sitemap.xml   # as many URLs as before
curl -i https://shop.example/blog/unknown  # 404 and Cache-Control: no-store
curl -i https://shop.example/blog/old-slug # 308 and Cache-Control: no-store
```

By hand:

* Save a document in the panel. Filter a list by a date and by an amount.
* Rename a published test document, then unpublish it. Its old address must not show the old page.
* Search for a word with `آ` or `ئ`.
* Send one SMS through the queue and one with `sendNow`. Read `status()` of both workers: `state` is `started`, and `lastPass.outcome` is no failure.
* Pay one test invoice, and let one attempt end without a payment. It becomes `expired` some minutes after its window.
* Stop one container of each application, and look for `stop_timed_out`, `reports_lost` and `revalidate.flush.timeout`.

Data that the old versions could store wrong:

| Look for | Why |
| --- | --- |
| amounts under 1,000 in a table of large ones | `"125,000 تومان"` was stored as `125` |
| dates in the Gregorian years 1200 to 1599 | Jalali text with dashes was read as Gregorian |
| drafts with a number that ends in " - Copy" | duplicates of a unique number |
| documents without a slug or a search key after a write with `locale: "all"` | the old hooks skipped them. Save them again, but no published document with a newer draft |
| an active row in `sms-providers` with `hasCredentials: false` | no message goes out through it |
| an enabled row in `payment-methods` with `hasCredentials: false`, except card-to-card | each start fails |

## Optional improvements

* Queue an SMS once for each event with an [`idempotencyKey`](/nexload-sdk/packages/sms/guides/#idempotency-key), and delete old messages with [`purgeSmsMessages`](/nexload-sdk/packages/sms/guides/#retention).
* Let Payload redispatch payment events with [`schedules`](/nexload-sdk/packages/payment/guides/#scheduling-jobs). It needs a migration.
* Give a [discount](/nexload-sdk/packages/payment/guides/#payment-methods) for a payment method with a negative `adjustmentPercent`.
* Save several writes together with [`withTransaction`](/nexload-sdk/packages/payload-hooks/guides/#save-several-writes-together).
* Show Jalali dates in every collection with [`jalaliDates: true`](/nexload-sdk/packages/payload-fields/guides/#jalali-dates-everywhere).
* Replace the B-tree index of a long search key by a [trigram index](/nexload-sdk/packages/payload-fields/guides/#index-on-postgresql).
* Cache a call in `"use cache"` with [`toResult`](/nexload-sdk/packages/payload-operations/guides/#reading-operations-in-use-cache), and observe all calls with [`onSettled`](/nexload-sdk/packages/payload-operations/guides/#observe-every-call-with-onsettled).
* Turn on `cacheComponents` in the storefront. The documented routes of `healthcheck-next`, `seo` and `logger` support it.
* Refuse a state without credentials with [`willHoldCredentials`](/nexload-sdk/packages/seal/guides/#payload-sealed-credentials-field).
* Test log lines with [`captureLogs()`](/nexload-sdk/packages/logger/guides/#capture-the-shared-logger).
