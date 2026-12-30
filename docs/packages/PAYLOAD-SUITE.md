# Payload CMS Suite

The **Payload CMS Suite** includes field factories, semantic editor presets, canonical schema compilation, typed custom operations, operation logging, and shared CMS configuration.

---

## 1. Suite Overview & Responsibilities

| Package | Owns | Does NOT Own |
| --- | --- | --- |
| **`@nexload-sdk/payload-schema`** | Defining canonical field validation once; compiling to Payload fields and reusable Zod schemas. | Collections, access control rules, database persistence, CRUD DTO inference. |
| **`@nexload-sdk/payload-operations`** | Typed custom operation contracts, Payload endpoints, client SDK facade, and standardized errors. | CRUD replacement, collection configuration, database transactions, retry policies. |
| **`@nexload-sdk/payload-editor`** | Semantic Lexical editor configuration, presets (`compact`, `standard`, `structured-content`, `article`, `product-description`), and feature policies. | Rich-text presentation, React rendering, custom blocks schemas, theme styling. |
| **`@nexload-sdk/payload-fields`** | Semantic field factories and Admin UI components (Unicode slugs, Jalali datepicker, integer money). | General schema compilation or editor feature policies. |
| **`@nexload-sdk/payload-hooks`** | Side effects after the commit, writes that are saved together, and audit logging of collections and globals. | Domain mutations, access validation, data manipulation. |
| **`@nexload-sdk/payload-preset`** | Composing Persian admin defaults, SDK logging settings, after-commit hooks, field hooks, and audit logging (preset changes top-level config only; fields belong to payload-schema / payload-fields). | Admin branding, font setup, database adapter configuration. |
| **`@nexload-sdk/payload-revalidate`** | Payload CMS cache revalidation after the commit (`createRevalidator`, with `hooks()`, `enqueue()` and `send()`) and the Next.js App Router receiver (`createRevalidateHandler`). | Durable delivery queues, multi-target fan-out, or automatic `localizeStatus` handling. |
| **`@nexload-sdk/seo`** | Portable SEO contracts (`toSeoSite`, `toSeoDocument`, `toRedirectKey`), Next.js `Metadata`/JSON-LD/sitemap/robots (`resolveMetadata`, `resolveJsonLd`, `createSitemap`, `createRobots`), and Payload `nexloadSeo` plugin (`seo-settings`, `meta` fields, public dates, auto redirects). | HTTP route ownership, cache directives and invalidation, content localization, or splitting a sitemap. |

---

## 2. Package Deep Dives

### A. `@nexload-sdk/payload-schema`
- **Location:** `packages/payload-schema`
- **Problem Solved:** Duplicating validation logic between Payload collection fields (which run server-side in CMS) and Zod contracts (which run client-side in forms, BFF contracts, or server actions).
- **Core Mechanism:**
  - Define intrinsic entity fields once using `defineEntity` and `field` from the browser-safe root `@nexload-sdk/payload-schema`.
  - Derive pure Zod schemas for forms, RPC, and server actions using `entity.schema(({ pick, fields }) => ...)`.
  - In Node/Payload configuration, compile fields using `payloadFields(entity).all()` (or `.field(key)`, `.pick(keys)`) from `@nexload-sdk/payload-schema/payload` (Node-only). A `beforeValidate` hook normalizes the value, and `validate` reports a wrong one, so Payload lists all wrong fields together with their labels. Drafts follow Payload's rule: a wrong value is stored in a draft and refused at publishing.
  - Import Zod with `import * as z from "zod"` in browser code: one `import { z } from "zod"` keeps all of Zod in the bundle.
  - A transform must be idempotent, and a tighter rule needs a data migration, because Payload checks stored values with every update.
- **Example:**
  ```typescript
  import { defineEntity, field } from '@nexload-sdk/payload-schema';
  import { payloadFields } from '@nexload-sdk/payload-schema/payload';

  export const userEntity = defineEntity({
    name: 'User',
    fields: {
      username: field.text({
        required: true,
        trim: true,
        minLength: 3,
        maxLength: 32,
        pattern: /^[a-z0-9_-]+$/i,
      }),
      email: field.text({ required: true, lowercase: true, trim: true }),
    },
  });

  // In Payload collection (Node / Payload config only):
  export const UsersCollection = {
    slug: 'users',
    fields: payloadFields(userEntity).all(),
  };

  // In Zod contract / API schema (browser or server):
  export const createUserSchema = userEntity.schema(({ pick }) =>
    pick(['username', 'email'], { optional: 'auto' })
  );
  ```

### B. `@nexload-sdk/payload-operations`
- **Location:** `packages/payload-operations`
- **Problem Solved:** Exposing typed custom operation contracts and mounting them as secure Payload CMS REST endpoints, with matching RPC client methods beside or independent of the native `PayloadSDK`.
- **Core Mechanism:**
  - Define shared operation contracts using `defineCMSOperations` and `operation` from `@nexload-sdk/payload-operations` (or `./contract`) with Zod input, output, and defined domain errors.
  - In Payload config (server / Node): mount endpoints using `createPayloadEndpoints` from `@nexload-sdk/payload-operations/server`. Requires `access.default` (enforces explicit access control; throws `TypeError` if omitted), with optional per-operation `access.overrides` and a request size limit `maxBodyBytes` for the set or per operation (default 1 MiB / `1_048_576`, returning 413 `PAYLOAD_TOO_LARGE`). The set becomes one `POST` and one `OPTIONS` endpoint with a path pattern. `basePath` (default `/operations`) does not contain Payload's API route and does not start with a collection slug; the `baseURL` of a client ends with the API route (`https://cms.example.com/api`).
  - Codec wire model: Handlers return `z.output<output>`. The server encodes output with the output schema, dropping unknown object keys so internal or secret fields never leak (`z.looseObject` allows extras as an explicit opt-in). Clients pre-validate and send original input (`z.input`, JSON-serializable; transforms/defaults execute once on the server) and decode responses with the same schema. Schemas run synchronously; an operation with an asynchronous refinement, transform or codec sets `async: true`. Outputs and defined error data must be codec-safe (e.g. `z.codec` for `Date` objects).
  - In frontend / BFF clients: Invoke operations with full type safety using `createOperationsClient` from `@nexload-sdk/payload-operations/client` (pure RPC client with zero Payload SDK dependency), or `createCMSClient` from `@nexload-sdk/payload-operations/cms` (unified transport shared between Payload REST SDK and custom operations; `@payloadcms/sdk` is an optional peer dependency). `timeoutPlugin` takes milliseconds or a function of the request.
  - Observability: every request that ends in `500 INTERNAL_SERVER_ERROR` is logged once through `req.payload.logger.error` with event `payload_operations.operation.failed` (fields `err`, `operation`, `outcome`); 4xx responses are not logged. `onSettled` observes every call once with name, duration, status, code and error; with it, `logFailures: false` turns the built-in log off.
  - Error Standard & Handling: Safe error handling via `safe()`, `isDefinedError()`, and `isTimeoutError()`. Only errors that the contract declares leave a handler; every other one is a logged 500. Discriminated domain errors carry typed `data` payloads. Any other failure keeps its HTTP status with the matching code and `defined: false`. `toResult()` turns a declared error into plain data for a `"use cache"` function and throws everything else. `safe()` lets the errors of `redirect()` and `notFound()` pass.
- **Known Limitations:** No automatic database transactions (handlers manage transactions explicitly if needed); Payload Local API calls in handlers (`req.payload`) default to `overrideAccess: true` unless `overrideAccess: false` is passed. An access function must not read the request body. Files travel only as part of the JSON body, because there is no binary input or output.

### C. `@nexload-sdk/payload-editor`
- **Location:** `packages/payload-editor`
- **Problem Solved:** Inconsistent Lexical editor configurations across collections, leading to unexpected HTML outputs or bloated toolbars.
- **Core Mechanism:** Provides declarative presets (`compact`, `standard`, `structured-content`, `article`, `product-description`) and clean toggles for enabling specific Lexical features (headings, lists, quotes, links, uploads, relationships) without manually importing dozens of Lexical sub-plugins. An undefined preset throws. `translations` gives the editor your own words: every editor of one config needs the same value. `lexical` sets the namespace and theme. `allowedCollections` of `upload` and `relationship` is enforced on the server, on save and on population. Features of your own go through `extendFeatures` and import Lexical through `@payloadcms/richtext-lexical/lexical/*`.

### D. `@nexload-sdk/payload-fields`
- **Location:** `packages/payload-fields`
- **Problem Solved:** Common e-commerce, localized Iranian data, and internationalization field deficiencies in standard CMS platforms:
  - **Unicode Slugs (`slugField`):** Generates clean, URL-safe slugs from Persian, Arabic, or non-Latin titles without percent-encoding or stripping characters. Unique by default with automatic collision suffixing (`-2` to `-50`, then a random suffix) for top-level slugs, documents in the trash included; nested slugs receive character formatting only. One query finds the free slug, and an update that keeps its slug runs none. The saves of one transaction, such as a bulk publication, never choose the same slug. A localized slug is unique in each locale: a publication, a duplicate and a write with `locale: "all"` find a free one for every locale. In a localized group or named tab Payload runs no hook for each locale, so write one locale at a time there. Two requests at the same moment can still collide: the unique index refuses one with a `ValidationError` at the slug, so run it again. A slug is never `""`: a title without a letter or a digit gives `null` on a create and keeps the stored slug on an update. A document without a slug builds one from its source. After that a locked slug follows its source; `regenerateOnSourceChange` takes a boolean or a function of the stored document. The Admin shows the slug as text with one button, whose texts come from `labels`.
  - **Jalali Solar Dates & Ranges (`jalaliDateField`, `jalaliDateRangeField`, `withJalaliTimestamps`):** Interactive Persian calendar datepicker, list cell and list filter in the Payload Admin UI (React 19 compatible). `payloadFieldsPlugin({ jalaliDates: true })` or `withJalaliDates(fields)` gives the same components to existing dates and timestamps, without a new column or index. Date text without an offset belongs to `timeZone`, never to the server: `"1404-07-02"` and `"1404/07/02"` are Jalali, `"2025-09-24"` is Gregorian, and `"2025/09/24"` is refused. `min` and `max` allow the whole day (or month), and the calendar offers no day outside them. The filter works for top-level fields only, because Payload renders it only there. Dates store standard ISO 8601 UTC strings, with `dayOnly` and `monthOnly` storing canonical local noon in `timeZone` (default `Asia/Tehran`). `jalaliDateRangeField` renders a paired row validating `endsAt >= startsAt`. The calendar opens on a click or `ArrowDown`, below the input or, when it fits only there and no scroll box cuts it off, above it, and ends with the current Jalali year; `calendarYearsAhead` offers later years. A chosen day gives the focus back to the input, except after a choice with a finger, so a phone keeps its keyboard closed. A read-only date is plain text.
  - **Integer Minor-Unit Money (`moneyField`):** Prevents floating-point rounding errors by storing money as safe integers (Tomans or Rials) while formatting currency clearly in the Admin UI and list cell. Text is read exactly or refused: `"125,5"`, `"125هزار"` and `"125,000 تومان"` never become another amount. Supports `displayCurrency` conversion between IRR and IRT, in the input, the cell and the list filter. The filter works for top-level fields only. A localized money or number field is written one locale at a time: Payload 3.90 and later refuses every update with `locale: "all"` in a collection that has one.
  - **Iranian Contact & Identity (`iranMobileField`, `iranLandlineField`, `nationalCodeField`, `legalIdField`, `postalCodeField`):** Server-side normalization in `beforeValidate`, checksum validation, LTR layout, and formatted list cells. `iranMobileField` supports national (`09XXXXXXXXX`, default) and E.164 (`+989...`) storage formats. A duplicate leaves a unique number empty.
  - **Banking & Common Fields (`bankCardField`, `shebaField`, `ltrTextField`, `sortOrderField`):** Card Luhn validation, Sheba ISO 7064 validation, forced LTR text with optional monospace styling, and non-negative integer sort ordering.
  - **Iranian Address Group (`iranAddressField`):** Comprehensive address group containing province (select with 31 Iranian provinces), city, line (textarea), postal code, and optional recipient name & mobile fields.
  - **Persian Search Key (`searchKeyField`, `@nexload-sdk/payload-fields/search`):** Hidden, read-only `text` field, indexed unless `index: false`, whose `beforeChange` hook computes `toSearchIndexText` from `sources` (reading `siblingData` when the key is present — so explicit `null` clears it — and falling back to `previousSiblingDoc` when absent so partial updates preserve the key, while overwriting client-supplied values; works at top level or inside groups, arrays, named tabs, and blocks). With `localized: true`, changes to non-localized sources refresh only the request locale. A write with `locale: "all"` gives a localized key the text of each locale and any other key the texts of all locales. Because Payload runs sibling field `beforeChange` hooks concurrently, `searchKeyField` reads each source's incoming value rather than the value after that source's own `beforeChange` hook; `toSearchIndexText` handles trimming and Persian normalization, while any other source transform must run in `beforeValidate` so the key sees the final value. Pair with `toSearchQuery` from `@nexload-sdk/persian/text`; literal `%`/`_`/`\` escaping is Postgres-only (on SQLite an escaped query containing those characters will not match, so pass `{ escape: false }` and accept that they then act as wildcards; use a `pg_trgm` GIN index in production). A B-tree index on PostgreSQL refuses a key over some 1,300 Persian characters: set `index: false` for long sources. Rebuild stored keys after a new major of `@nexload-sdk/persian`; the package README has the statement for PostgreSQL.
  - **Schema Adapter (`@nexload-sdk/payload-fields/schema`):** Subpath exposing `schemaFields` wrapping factories as `field.native()` definitions for `@nexload-sdk/payload-schema`. Note: `iranAddressField` and `jalaliDateRangeField` are not included in `./schema`.
  - **Validation Messages:** Automatically adapt to the active admin language (`req.i18n.language` or `useTranslation()`): `fa*` receives Persian messages, all other locales receive English messages (v3 was always Persian).
  - **Unreadable Admin input:** The date and money fields send `UNREADABLE_ENTRY` in place of a text they cannot read, so the server refuses the save and names the field. The field shows a message after the press or the key that leaves it. Both are refused in `beforeValidate`, also where Payload skips validation (drafts, failed conditions).

### E. `@nexload-sdk/payload-hooks`
- **Location:** `packages/payload-hooks`
- **Problem Solved:** Side effects and log entries for data that the database did not keep, saves that wait for network requests, and missing visibility into changes of documents and globals.
- **Core Mechanism:**
  - **Installation:** `afterCommitPlugin()` wraps `config.db.init`, so it instruments the adapter when Payload creates it. Scripts and migrations with `disableOnInit` have it too. Listing it twice installs it once, with the first `logger`, which needs `error` and `warn`. `isAfterCommitInstalled(payload)` lets `@nexload-sdk/payload-revalidate` pick commit-exact sending.
  - **`runAfterCommit(req, key, fn, options)`:** Runs `fn` after the commit, in registration order. The same `key` in one transaction replaces the earlier callback and keeps its position; library code uses a symbol. Callbacks are dropped on a rollback, on a failed `COMMIT`, and when Postgres has aborted the transaction. To see the last case the plugin sends one `select 1` before the `COMMIT` of a Postgres transaction that writes or has callbacks. Without a transaction, or with the ID of one that has ended, `fn` runs on the next microtask.
  - **Bulk writes:** The plugin records in which transaction each document was written. When a nested call rolls back the documents written so far, their callbacks are dropped, and those of the documents written after it run. A direct adapter write that a hook makes before its first `await` hides the write of the document; raw SQL is not seen.
  - **Network work:** `{ background: true }` starts a callback without holding up the save, at most 100 at a time for one Payload instance. `transactionValue(req, key, create)` keeps one object per transaction, so many documents share one callback. `flushAfterCommit(payload, { timeoutMs })` waits for running callbacks before `payload.destroy()`; never call it inside a callback.
  - **Log events:** `payload-hooks.after_commit.callback_failed` (`error`), `.transaction_aborted`, `.callback_dropped` and `.callback_unverified` (`warn`). Callbacks live in memory, so a crash after the commit loses them.
  - **`withTransaction(req, work)`:** Joins the transaction of `req` or opens one. The call that opened it waits for the joined ones, also those of `payment` and `sms`, and rejects when the data was not saved. A joined call can resolve for data that is rolled back later. An after-commit callback that calls it with the request of the commit is refused at once.
  - **`auditPlugin` (order 1000):** Logs changes of documents and globals, authentication, and reads when enabled, with IDs, `userId`, `userCollection` and the saved `status`, never contents. With `afterCommitPlugin()` installed, change and delete entries are written after the commit and not for a rolled-back write; read and auth entries stay immediate. `globals: false` leaves globals out, and `skipDrafts: true` leaves out drafts saved over drafts.

### F. `@nexload-sdk/payload-preset`

- **Location:** `packages/payload-preset`
- **Usage:** Add `nexloadPreset()` to Payload's plugins for Persian admin defaults, SDK logging settings, after-commit callbacks, field hooks, and audit logging of collections and globals. Preset changes top-level config only; fields belong to payload-schema / payload-fields.
- **Plugin order:** `persianPlugin`, `payloadLoggerPlugin`, `afterCommitPlugin`, `payloadFieldsPlugin` (order 900), `auditPlugin` (order 1000). `afterCommit: false` leaves `afterCommitPlugin()` out and an object passes its options, such as `logger`; by default it enables `runAfterCommit`, commit-exact `payload-revalidate` batches and audit entries written after commit.
- **Peers:** besides `payload` and `@payloadcms/translations`, the preset declares `@payloadcms/ui`, `react` and `react-dom` for the admin components of `payloadFieldsPlugin`.
- **Logger bridge:** Call `configureLogger()` before `buildConfig()`. With no host logger configured, the plugin gives Payload the SDK's logger options and explicit destination so Payload creates its own logger. The `success` threshold maps to `warn`. Set `logger: false` in the preset options to disable the bridge.

### G. `@nexload-sdk/payload-revalidate`
- **Location:** `packages/payload-revalidate`
- **Problem Solved:** A saved change reaches the Next.js cache after its commit, a removed document leaves the site, and a web app that is slow or down never holds up a save.
- **Core Mechanism:**
  - **Hooks (Node.js):** `createRevalidator` gives `hooks(slug, rules)` and `globalHooks(slug, rules)`. A hook finds the public documents that the write affects (`doc.deletedAt == null && doc._status !== "draft"` by default) and runs the rules for each. After a draft it reads the last published version. When such a read fails in a transaction, the save fails too, because the transaction is lost. When slugs are localized, build cross-locale tags from `doc.id`: a rename in any locale expires them.
  - **Expiry:** Tags that name the `id` or `slug` of a removed document, or the `id` or old slug (of the request locale) of a renamed one, expire at once (`revalidateTag(tag, { expire: 0 })`). All others use `"max"`, which shows the old page once more. `Rules.expire` and `Targets.expire` add tags, such as prices. The receiver remembers the last 1,000 expired tags, because a later `"max"` would cancel the expiry. A page from `generateStaticParams` can keep its build content after an expiry: see "Prebuilt pages" in the package README.
  - **Batches:** With `afterCommitPlugin()` from `@nexload-sdk/payload-hooks` there is one batch for each transaction, sent after the commit and never after a rollback. Without it there is one for each request object, a rollback sends it too, and it is dropped when the transaction stays open for more than 5 seconds. `enqueue(req, targets)` adds targets to the batch, for example after raw SQL.
  - **Delivery:** One request at a time for each revalidator (at most 50 targets and 8192 bytes, signed with HMAC-SHA256). What arrives meanwhile is merged. Temporary errors are tried again for `retryForMs` (60 s), at most 50,000 targets wait, and `flush({ timeoutMs })` gives `true` when all of it was delivered. Call it in scripts, tests and shutdown handlers, never in a hook. A process that ends calls `flushAfterCommit()` first: see [Shutdown order](../architecture/SHUTDOWN.md). Keep the revalidator on `globalThis`, because Next.js gives `instrumentation.ts` a copy of the file of its own.
  - **`send(targets)`:** Posts at once, tries `retries` times more and throws. Call it only after the commit, for example after a bulk job with `context: { skipRevalidate: true }`.
  - **Receiver (`./next`, Node.js runtime only):** `createRevalidateHandler` checks method, `application/json`, the body limit while streaming, the signature and the `±60` s window (or `allowUnsigned: true` behind a blocked reverse proxy) and the patterns of tags and paths, then calls `revalidateTag` and `revalidatePath`. The wire field `expire` is optional, so versions 1 and 2 of the CMS and the web app work together in either order.
  - **Tests (`./testing`):** `createTestRevalidator()` records batches in memory without network calls.
- **Known Limitations:** What waits lives in memory, so a process that ends loses it. Each revalidator has one `url`. The default cache of Next.js and the memory of expired tags live in one process, so several replicas need a shared cache handler or one revalidator each. When `versions.maxPerDoc` is smaller than the number of draft saves since the last publish, the old tags are lost, with the warning `revalidate.version.pruned`. A caller that saves with `select` needs `forceSelect` for `_status`, `deletedAt`, `updatedAt`, `slug` and the fields of the rules. With `localizeStatus`, a custom `isPublic` must handle `_status` as a string and as a per-locale map, and the hook may not find the old document: after an unpublish or a renamed draft, send the old targets with `enqueue()` in the transaction or `send()` after its commit.

### H. `@nexload-sdk/seo`
- **Location:** `packages/seo`
- **Problem Solved:** Delivering one end-to-end SEO publishing path from Payload admin (`meta` fields, `seo-settings` global, public timestamps, automatic redirects) to Next.js App Router (`Metadata`, JSON-LD `@graph`, `sitemap.xml`, `robots.txt`).
- **Core Mechanism:**
  - Root (`@nexload-sdk/seo`): portable JSON contracts (`SeoSite`, `SeoDocument`, `SeoRoute`, `SeoSettingsDoc`, `SeoSourceDoc`) and pure mappers (`toSeoSite`, `toSeoDocument`, `toRedirectKey`) with zero framework imports.
  - Next.js (`@nexload-sdk/seo/next`): `resolveMetadata` (Next.js `Metadata`), `resolveJsonLd` (escaped JSON-LD `@graph` with product identifiers, attributes and rating), `resolveSeo` (both), `createSitemap` (reads its sources at the same time; a failed source fails the sitemap unless `onSourceError: "skip"`; warns at 45,000 URLs), and `createRobots` (AI crawler presets `allow-all`, `search-only`, `block-all-ai`; `sitemaps` for a split sitemap). The entry holds no cache directive: the app calls `connection()` or its own `"use cache"` functions, so it works with `cacheComponents`.
  - Payload (`@nexload-sdk/seo/payload`): `nexloadSeo` plugin installing `@payloadcms/plugin-seo` (`tabbedUI: true`), extra `meta` fields (`canonicalUrl`, `noIndex`, `noFollow`, `noSnippet`), `publishedAt`/`contentUpdatedAt` sidebar fields, `seo-settings` global, Persian labels, the page URL in the search preview, and automatic reference redirects when `@payloadcms/plugin-redirects` is configured first. An import can give `publishedAt` with `overrideAccess: true`. The hidden field `seoAutomatic` marks the redirects of the plugin, so that a later rename replaces only those. Import `@nexload-sdk/seo/payload/admin.css` in the admin stylesheet for bidirectional preview styling.
- **Known Limitations:** Automatic redirects require database transactions and `@payloadcms/plugin-redirects` configured before `nexloadSeo` with every SEO collection in its `collections`; `config.localization`, `experimental.localizeStatus`, auth collections, existing `seo-settings` globals, existing top-level `meta`/`publishedAt`/`contentUpdatedAt` fields, an existing `seoAutomatic` field in `redirects`, and unknown `freshness` names throw at startup; a further required field without a default in the `redirects` collection refuses a rename; a slug that a field hook changes is saved without the transaction check; documents older than the plugin need a script to fill `publishedAt` at once; concurrent renames of the same document have no row locking; `payload.restoreVersion({ draft: true })` in Payload 3.97 drops the draft flag; unpublish-then-republish at a new path needs a manual redirect; a sitemap over 50,000 URLs must be split by the app.

### Payload fields: money, slug, and plugin behavior

Money values are stored strictly as integer minor units. `displayCurrency` converts between IRR and IRT in the admin; IRR displayed as IRT has one decimal in the input when the rials need it; the list cell rounds to the nearest toman.

**Important:** `payloadFieldsPlugin()` is **REQUIRED** when money values are sent through REST or Local API as strings (e.g. `"۱۲۳٬۴۵۶"` or `"123,456"`). Payload core runs `parseFloat()` on them before field hooks, so `"123,456"` would be stored as `123`. The plugin's `beforeOperation` hook reads the text first and refuses what is not exactly one amount. It does not read the blocks of a rich text, and it needs `blockType` in each row of a `blocks` field. Plain numbers work without the plugin. The plugin runs with plugin order 900 (`PAYLOAD_FIELDS_PLUGIN_ORDER = 900`, slug `"nexload-fields"`), ensuring it runs after ordinary host plugins that add collections.

Slugs are unique by default. Top-level collisions receive numeric suffixes (`-2` to `-50`) in the active locale, then a random one. Set `unique: false` to disable this behavior. Nested slugs inside arrays or groups are formatted without running collision queries; database uniqueness remains the final safeguard against concurrent writes.
