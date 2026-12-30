---
name: payload-revalidate
description: "Use when wiring, reviewing, testing or debugging Payload CMS to Next.js cache revalidation with @nexload-sdk/payload-revalidate: createRevalidator, hooks(), globalHooks(), enqueue(), send(), flush(), tag, path and expire rules, removed pages that stay visible, createRevalidateHandler, signed vs allowUnsigned, isPublic, createTestRevalidator."
metadata:
  package: "@nexload-sdk/payload-revalidate"
  audience: consumer
---

# Payload Revalidate

## Purpose

Wire Payload CMS cache revalidation (`hooks()`, `globalHooks()`, `enqueue()`, `send()`) and the Next.js App Router receiver (`createRevalidateHandler`), so that a removed document leaves the site, no committed change is lost, no draft leaks, and no save waits for the web app.

## Trigger boundary

- Use when setting up `createRevalidator` in Payload CMS and composing `hooks()` or `globalHooks()` with existing collection/global hooks.
- Use when designing tag, path and `expire` rules (including localized collections), overriding `isPublic`, revalidating after raw SQL with `enqueue()`, or skipping per-doc hooks in bulk jobs via `skipRevalidate` + `send()`.
- Use when a removed or changed page stays old, or when a target was dropped or given up.
- Use when mounting `createRevalidateHandler` in Next.js (`app/api/revalidate/route.ts`), choosing `secret` vs `allowUnsigned`, or rotating secrets.
- Use when testing revalidation rules in memory with `createTestRevalidator`.
- Do not use for top-level Payload presets or audit logging (use `payload-preset` or `@nexload-sdk/payload-hooks` `auditPlugin`).
- Do not use for general `@nexload-sdk/logger` setup or log boundary rules (use `logger`).
- Do not use for Persian text normalization, `toSearchKey`, or slug helpers (use `persian`).
- Do not use for standalone Next.js ISR/cache setups unrelated to Payload CMS.

## Source of truth

Outside the nexload-sdk repository the `packages/` paths in this skill do not exist. Read the installed package instead: `node_modules/@nexload-sdk/payload-revalidate/`, using its `README.md` for behavior and its `dist/**/*.d.ts` for the exported API. Other `@nexload-sdk/*` packages cited by source path map to their own folder under `node_modules/@nexload-sdk/`. Use the `packages/` paths only when working inside nexload-sdk itself.

Treat package implementation and README as authoritative:
- `packages/payload-revalidate/README.md`: setup, expiry, prebuilt pages, delivery, proxy blocking snippets, shared tag map, limitations.
- `packages/payload-revalidate/src/revalidator.ts`: `createRevalidator`, `hooks()`, `globalHooks()`, `enqueue()`, `send()`, `flush()`.
- `packages/payload-revalidate/src/own-tags.ts`: which tags name a document that is gone.
- `packages/payload-revalidate/src/visibility.ts` & `src/lookups.ts`: `defaultIsPublic`, which public documents a write affects, reads of older versions.
- `packages/payload-revalidate/src/batch.ts`: one batch for each transaction with `afterCommitPlugin()`; polling with a limit of 5000 ms without it.
- `packages/payload-revalidate/src/lane.ts`: one request at a time, merging, retries, bounds.
- `packages/payload-revalidate/src/wire.ts`: HMAC signing/verification, target normalization, chunking, limits.
- `packages/payload-revalidate/src/next/handler.ts`, `src/next/index.ts` & `src/next/expired-tags.ts`: `createRevalidateHandler`.
- `packages/payload-revalidate/src/testing.ts`: `createTestRevalidator`.

## Required inspection

1. Read `packages/payload-revalidate/README.md` and `packages/payload-revalidate/src/index.ts`.
2. Inspect consumer `revalidator` setup, target collections/globals (`versions`, `maxPerDoc`, `localization`, `trash`, `forceSelect`, custom status flags, existing `hooks`), raw SQL writes, and bulk jobs.
3. Inspect consumer Next.js route (`app/api/revalidate/route.ts`), `WEB_URL` / `WEB_REVALIDATION_SECRET` usage, reverse proxy rules if `allowUnsigned: true` is set, the `matcher` of `proxy.ts`, and pages with `generateStaticParams` together with `cacheComponents` and `partialPrefetching` in `next.config`.

## Decision flow

```
1. Sender setup (@nexload-sdk/payload-revalidate):
   ├── Signed mode    ──► Share one createRevalidator({ enabled: !isBuild, url: process.env.WEB_URL, secret }) on globalThis, with isBuild = process.env.NEXT_PHASE === "phase-production-build". Throw when WEB_REVALIDATION_SECRET is missing or empty and isBuild is false: next build of the CMS loads this file without the secret. WEB_URL is http or https without a username or password, else it throws
   ├── Unsigned mode  ──► Leave secret out only when the receiver uses allowUnsigned: true and the public reverse proxy blocks /api/revalidate
   └── Disabled env   ──► enabled: false (nothing is sent; url not required)

2. Commit detection:
   ├── afterCommitPlugin() installed (nexloadPreset() installs it; or add it from @nexload-sdk/payload-hooks)
   │     ──► One batch for each transaction, sent after the commit, never after a rollback. No time limit.
   └── Not installed
         ──► One batch for each request object. A rolled-back write is sent too. Dropped when the transaction stays open > 5000 ms.
   Recommend the plugin for every production setup.

3. Rules:
   ├── Collection ──► afterChange: [...existingAfterChange, ...r.afterChange], afterDelete: [...existingAfterDelete, ...r.afterDelete] (r = hooks(...))
   ├── Global     ──► afterChange: [...existingAfterChange, ...gr.afterChange] (gr = globalHooks(...))
   ├── Localized? ──► Map across ctx.locales with a non-localized id (product:${l}:${doc.id})
   ├── Relation?  ──► Accept an ID and a document: typeof doc.category === "object" ? doc.category?.id : doc.category
   ├── Callers use select? ──► forceSelect for _status, deletedAt, updatedAt, slug and every field that a rule reads
   ├── Custom flag? ──► rules.isPublic (the default only checks deletedAt == null && _status !== "draft")
   ├── Dynamic path? ──► { path: "/shop/[slug]", type: "page" }; without a type it is dropped. Route groups count. No query strings
   └── localizeStatus: true? ──► isPublic must handle _status as a string (single-locale request) and as a per-locale map (locale "all").
                                 After an unpublish or a renamed draft, send the old targets yourself (enqueue() in the transaction, send() after it)

4. Expire or "max"?
   ├── Tag names the id or slug of a removed document, or the id or old slug of a renamed one ──► expires without a rule
   ├── URL comes from another field (code, sku) ──► rules.expire: ({ doc }) => [`item:${doc.code}`]
   ├── Must never be shown once more (price) ──► rules.expire
   ├── List must drop a removed document at once ──► rules.expire: ({ removed }) => (removed ? ["products"] : [])
   ├── Everything else ──► leave it on "max": the old page is shown once more
   └── Shared tag ──► no bare ID or slug of another thing between separators (tenant:1:catalog expires when document 1 is deleted or renamed)

5. Pages with generateStaticParams (cacheComponents: true)?
   ├── Default advice ──► partialPrefetching: true, and never send the typed pattern (HTTP 500 on a page that reads params at the top)
   └── Option stays unset ──► return the typed pattern next to the tag; with expire alone, a page that reads params inside <Suspense> keeps its build content

6. A write that is not a normal save:
   ├── Raw SQL or an adapter write in a transaction ──► revalidator.enqueue(req, { tags }) after it. Not runAfterCommit(() => send()): the commit would wait
   ├── Bulk write ──► with the plugin nothing special; for one shared tag use context: { skipRevalidate: true }, then await send({ tags }) after the commit
   ├── Inside a hook or an open transaction ──► never send() (posts before the commit, throws) and never flush()
   └── End of a script, shutdown, test ──► if (!(await revalidator.flush({ timeoutMs }))) report it

7. Receiver (@nexload-sdk/payload-revalidate/next at app/api/revalidate/route.ts):
   ├── Signed mode (publicly reachable Next.js) ──► read the secret inside POST, throw when it is missing, and keep one createRevalidateHandler({ secret }) (or secret: [newSecret, oldSecret]) in a variable of the file. Not at the top of the file: next build loads it without the secret
   ├── Unsigned mode (private network + proxy block) ──► createRevalidateHandler({ allowUnsigned: true }); no signature or timestamp check
   └── Several replicas ──► shared cache handler, or one revalidator for each replica
```

Keep tag builders in a shared `as const` `CACHE_TAGS` object across Payload hooks and Next.js `"use cache"` / `cacheTag()` calls. Use `createTestRevalidator()` from `@nexload-sdk/payload-revalidate/testing` (`{ revalidator, calls, clear }`) for zero-network tests.

## Invariants and Guarantees

- **Hooks never wait for the web app,** and a web app that is down never fails a save. An error in a rule is logged as `revalidate.hook.failed`.
- **One error fails the save:** a read of the hook that fails inside a transaction, because that transaction is lost. Do not catch it.
- **A removed or renamed document expires its own tags,** the ones with its `id` or old `slug`. A slug that changes in another locale than the one of the save expires the tags with the `id` only: the rule never gets that slug. `rules.expire` adds tags and never turns this off. An expired tag wins in every merge, and the receiver remembers the last 1,000 of them, so a later `"max"` does not bring the old page back.
- **Draft isolation:** Without `localizeStatus`, a draft save or autosave sends nothing, over a live and over an unpublished document. Trashed documents count as removed.
- **Delivery:** One request at a time, merged. Temporary errors (`408`, `429`, `5xx`, network, timeout) are tried again for `retryForMs` (60 s). At most 50,000 targets wait. `flush()` gives `true` only when nothing waits and nothing was given up meanwhile.
- **`send()` is strict:** It posts at once, does not use that queue, tries `retries` times more, and throws for an invalid target or a failed request.
- **Atomic receiver gate:** `createRevalidateHandler` checks the method (`405`), `application/json` (`415`), body presence (`400`) and size (`413`), in signed mode the signature and the `±60` s window (`401`), then schema, `1..50` targets, patterns, and that each `expire` tag is in `tags` (`400`). One invalid target means zero cache calls. With `allowUnsigned: true` there is no signature or timestamp check, so block the route at the public proxy.
- **`200` means accepted:** Next.js applies the change after the response.
- **Both sides deploy on their own:** Version 1 ignores the wire field `expire`. Prepare pages with `generateStaticParams` in the web app before the CMS starts to send it.

## Caveats

- **Node.js runtime required for `./next`.** Never set `runtime = "edge"`. Root `.` never imports `next`. Keep the route out of the `matcher` of `proxy.ts`: a redirect counts as a failed request.
- **`versions.maxPerDoc`** below the number of draft saves since the last publish loses the old tags (`revalidate.version.pruned`).
- **`localizeStatus: true`:** It is not guaranteed that the hook finds the last public document. A tag with the `id` alone does not help, because a write without a public document sends nothing.
- **`locale: "all"`:** A localized `slug` is an object there, so tags with the slug do not expire on their own. Tags with the `id` do, also after a rename. Use them or `rules.expire`.
- **Optional sender `secret`:** A missing `WEB_REVALIDATION_SECRET` makes the CMS send unsigned requests, which a signed receiver rejects with `401`. Hooks only log that. Throw on the server, but not in `next build`.
- **After a tag expired once,** the next visitor waits at each later change of it, until 1,000 newer tags have expired.
- **Reading side:** 128 tags in one `cacheTag()` call and 256 characters in one tag. Next.js leaves out the others.
- **No durable delivery or fan-out:** What waits lives in memory, and each `createRevalidator` has one `url`. A script that never calls `flush()` stays alive for about 60 s when the web app is down. After a `flush()` that reached its limit it can end, and what waits is lost.
- **`flushAfterCommit()`** of `@nexload-sdk/payload-hooks` does not wait for these requests. Call it first and `revalidator.flush()` after it, because a callback can add targets: [Shutdown order](https://github.com/gecut/nexload-sdk/blob/main/docs/architecture/SHUTDOWN.md), also for a CMS in `next start`.
- **`instrumentation.ts` has its own copy of the sender file.** Keep the revalidator on `globalThis`, or a `flush()` there gives `true` at once and loses the changes of the routes. Each revalidator needs a name of its own there, or the second one is the first with its `url`.

## Review checklist for consumer setup

1. Is one `createRevalidator` shared and kept on `globalThis`, does the server throw when `WEB_REVALIDATION_SECRET` is missing in signed mode, and does `next build` of the CMS work without the secret and `WEB_URL`?
2. Is `afterCommitPlugin()` installed (directly or through `nexloadPreset()`)?
3. Are existing `afterChange` and `afterDelete` hooks kept with a spread?
4. Do the tags hold the `id` or `slug` between separators? If the URL comes from another field, does `rules.expire` name its tag? Are shared tags free of bare IDs and slugs of other things?
5. Do localized collections emit tags for all `locales` from `doc.id`, matching a shared `CACHE_TAGS` map?
6. Do rules accept a relation as an ID and as a document? Does `forceSelect` cover `_status`, `deletedAt`, `updatedAt`, `slug` and the fields of the rules?
7. Do active-flag and `localizeStatus` collections define `rules.isPublic`? Is `maxPerDoc` well above the number of drafts between two publishes?
8. Does each raw SQL write call `enqueue(req, …)`, and does no `runAfterCommit` callback await `send()`?
9. Do `send()` and `flush()` stay out of hooks and open transactions? Do scripts and shutdown handlers check the result of `flush()`?
10. Does the web app have pages with `generateStaticParams`? Is `partialPrefetching: true` set without a typed pattern, or unset with one?
11. Does `app/api/revalidate/route.ts` use the Node.js runtime, pass either `secret` (read when a request comes, not at the top of the file) or `allowUnsigned: true`, stay out of `proxy.ts`, and is it blocked at the public proxy in unsigned mode?
12. Do tests use `createTestRevalidator` with `await revalidator.flush()`, and check `expire` after a removal?

## Reference routing

- Read [API contract](references/api-contract.md) for `.`, `./next`, and `./testing` signatures, options, defaults, wire format, and log events.
- Read [Deployment & security](references/deployment-security.md) for prebuilt pages (measured table), deploy order, replicas, signed vs unsigned mode, secret rotation, proxy blocking pointers, limits, and limitations.

## Verification

Run package tests, lint, and typecheck:
```bash
pnpm exec turbo run test lint --filter=@nexload-sdk/payload-revalidate
pnpm -C packages/payload-revalidate exec tsc --noEmit -p tsconfig.json
```
