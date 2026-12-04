---
name: payload-revalidate
description: "Use when wiring, reviewing or testing Payload CMS to Next.js cache revalidation with @nexload-sdk/payload-revalidate: createRevalidator, hooks() and globalHooks(), tag and path rules, bulk skipRevalidate + send(), createRevalidateHandler, signed vs allowUnsigned receivers, locale tags, isPublic, flush() and createTestRevalidator."
metadata:
  package: "@nexload-sdk/payload-revalidate"
  audience: consumer
---

# Payload Revalidate

## Purpose

Wire per-transaction Payload CMS cache revalidation hooks (`hooks()`, `globalHooks()`), bulk `skipRevalidate` + `send()` jobs, and the Next.js App Router receiver (`createRevalidateHandler`) without awaiting HTTP in hooks, leaking drafts, or exposing unsigned routes.

## Trigger boundary

- Use when setting up `createRevalidator` in Payload CMS and composing `hooks()` or `globalHooks()` with existing collection/global hooks.
- Use when designing tag/path rules (including localized collections), overriding `isPublic`, or skipping per-doc hooks in bulk jobs via `skipRevalidate` + `send()`.
- Use when mounting `createRevalidateHandler` in Next.js (`app/api/revalidate/route.ts`), choosing `secret` vs `allowUnsigned`, or rotating secrets.
- Use when testing revalidation rules in memory with `createTestRevalidator`.
- Do not use for top-level Payload presets or audit logging (use `payload-preset` or `@nexload-sdk/payload-hooks` `auditPlugin`).
- Do not use for general `@nexload-sdk/logger` setup or log boundary rules (use `logger`).
- Do not use for Persian text normalization, `toSearchKey`, or slug helpers (use `persian`).
- Do not use for standalone Next.js ISR/cache setups unrelated to Payload CMS.

## Source of truth

Outside the nexload-sdk repository the `packages/` paths in this skill do not exist. Read the installed package instead: `node_modules/@nexload-sdk/payload-revalidate/`, using its `README.md` for behavior and its `dist/**/*.d.ts` for the exported API. Other `@nexload-sdk/*` packages cited by source path map to their own folder under `node_modules/@nexload-sdk/`. Use the `packages/` paths only when working inside nexload-sdk itself.

Treat package implementation and README as authoritative:
- `packages/payload-revalidate/README.md`: setup, proxy blocking snippets, shared tag map, limitations.
- `packages/payload-revalidate/src/revalidator.ts`: `createRevalidator`, `hooks()`, `globalHooks()`, `send()`, `flush()`.
- `packages/payload-revalidate/src/visibility.ts`: `defaultIsPublic`, `resolveSnapshots` version recovery.
- `packages/payload-revalidate/src/batch.ts`: per-request transaction batching; commit-exact mode with `afterCommitPlugin()`, polling fallback with 5000 ms wait cap without it.
- `packages/payload-revalidate/src/wire.ts`: HMAC signing/verification, target normalization, chunking, limits.
- `packages/payload-revalidate/src/next/handler.ts` & `src/next/index.ts`: `createRevalidateHandler` (`revalidateTag(tag, "max")`, `revalidatePath`).
- `packages/payload-revalidate/src/testing.ts`: `createTestRevalidator`.

## Required inspection

1. Read `packages/payload-revalidate/README.md` and `packages/payload-revalidate/src/index.ts`.
2. Inspect consumer `revalidator` setup, target collections/globals (`versions`, `localization`, `deletedAt`, custom status flags, existing `hooks`), and bulk jobs.
3. Inspect consumer Next.js route (`app/api/revalidate/route.ts`), `WEB_URL` / `WEB_REVALIDATION_SECRET` usage, and reverse proxy rules if `allowUnsigned: true` is set.

## Decision flow

```
1. Sender Setup (@nexload-sdk/payload-revalidate):
   ├── Signed mode    ──► Read WEB_REVALIDATION_SECRET, fail fast at startup if missing/empty (if (!secret) throw new Error(...)), then share createRevalidator({ url: process.env.WEB_URL, secret })
   ├── Unsigned mode  ──► Leave secret out only when the receiver uses allowUnsigned: true and the public reverse proxy blocks /api/revalidate
   └── Disabled env   ──► enabled: false (no-op hooks/send/flush; url not required)

2. Hook Composition & Rules:
   ├── Collection ──► hooks: { afterChange: [...existingAfterChange, ...r.afterChange], afterDelete: [...existingAfterDelete, ...r.afterDelete] } (r = hooks(...))
   ├── Global     ──► hooks: { afterChange: [...existingAfterChange, ...gr.afterChange] } (gr = globalHooks(...))
   ├── Localized? ──► Map across ctx.locales using non-localized id (e.g. product:${l}:${doc.id})
   ├── Custom flag? ──► Pass custom rules.isPublic (default only checks deletedAt == null && _status !== "draft")
   └── localizeStatus: true? ──► _status arrives as a string on normal single-locale requests (flattened) and a per-locale map on locale "all":
                                 • Custom rules.isPublic must handle both (string: === "published"; map: check the locale(s) you care about)
                                 • Snapshot resolution and published-version recovery are not guaranteed to be correct in v1
                                 • After unpublishing or publishing a renamed draft, call await revalidator.send({ tags, paths }) with the old targets only after the owning transaction commits: when a top-level Local API call without an open-transaction req returns, or after await commitTransaction(req) if you passed a req whose transaction you opened (initTransaction). Never call send() inside someone else's transaction (such as a hook or a job step sharing req), because it posts before commit and throws on failure; stable or id-based tags alone also emit nothing when no snapshot is public

3. Commit Detection (decide first):
   ├── afterCommitPlugin() installed (nexloadPreset() installs it by default; or add afterCommitPlugin() from @nexload-sdk/payload-hooks)
   │     ──► Batch is sent exactly on commit from a runAfterCommit callback. No 5000 ms cap. A rollback discards the batch silently.
   └── Plugin not installed
         ──► Sender polls req.transactionID. It cannot tell commit from rollback (a rolled-back write still sends),
             and a transaction open longer than 5000 ms after the hook drops the batch with revalidate.batch.dropped.
   Recommend the plugin for every production setup. Mode is chosen per batch when it is created.

4. Bulk Jobs & Flush:
   ├── Bulk update/delete ──► context: { skipRevalidate: true }, then call await revalidator.send({ tags, paths }) only after the owning transaction commits: when a top-level Local API call without an open-transaction req returns, or after await commitTransaction(req) if you passed a req opened with initTransaction. Never call send() inside someone else's transaction (such as a hook or a job step sharing req)
   ├── Inside any hook    ──► NEVER call flush() (without the plugin it deadlocks the open DB transaction until the 5000 ms cap drops the batch; with the plugin it returns before anything was sent) or send() (posts immediately before commit and throws on failure, which would fail the save)
   └── Tests / CLI / after() / waitUntil() ──► await revalidator.flush()

5. Receiver Mode (@nexload-sdk/payload-revalidate/next at app/api/revalidate/route.ts):
   ├── Signed mode (publicly reachable Next.js) ──► createRevalidateHandler({ secret }) or secret: [newSecret, oldSecret] (checks HMAC + ±60 s window)
   └── Unsigned mode (private network + proxy block) ──► createRevalidateHandler({ allowUnsigned: true }) (omit secret on sender; NO signature/timestamp check — block /api/revalidate at public proxy)
```

Keep tag builders in a shared `as const` `CACHE_TAGS` object across Payload hooks and Next.js `"use cache"` / `cacheTag()` calls. Use `createTestRevalidator()` from `@nexload-sdk/payload-revalidate/testing` (`{ revalidator, calls, clear }`) for zero-network tests.

## Invariants and Guarantees

- **Non-blocking hooks:** When `enabled !== false`, hooks resolve public snapshots, enqueue per `req` + `transactionID`, and return `doc` without awaiting HTTP or throwing on network errors (when `enabled: false`, hooks, `send()`, and `flush()` are no-ops).
- **Draft isolation:** Without `localizeStatus`, `defaultIsPublic` excludes drafts (`_status === "draft"`) and trashed docs (`deletedAt != null`); saving a draft or autosave over a live published doc triggers zero revalidations.
- **Atomic receiver gate:** `createRevalidateHandler` checks `POST` method (`405`), `application/json` content type (`415`), body presence (`400`) and `<= 8192` bytes UTF-8 (`413`), **in signed mode only (`secret` set)** HMAC signature + `±60` s timestamp window (`401`), then JSON schema, `1..50` targets, and safe tag/path patterns (`400`) before calling `revalidateTag` or `revalidatePath`. With `allowUnsigned: true`, there is no signature or timestamp check (only method, content type, body presence/size, schema, target count, and safe-pattern checks run), so anyone who can reach the route can trigger invalidations and `/api/revalidate` must be blocked at the public proxy.
- **Strict `send()` vs forgiving hooks:** When `enabled !== false`, hooks enqueue per transaction, drop invalid targets with `revalidate.target.dropped` warnings, and never throw on HTTP failures, whereas `send()` posts immediately and rejects (throws when awaited) on failure (`TypeError` on invalid targets or request errors on HTTP/network failure; when `enabled: false`, both are no-ops). Call `send()` only after the transaction that owns the write has committed (when a top-level Local API call without an open-transaction `req` returns, or after `await commitTransaction(req)` if you passed a `req` opened with `initTransaction`), and never inside someone else's transaction (such as a hook or a job step sharing `req`).

## Caveats

- **Node.js runtime required for `./next`:** `createRevalidateHandler` uses `next/cache`; never set `runtime = "edge"`. Root `.` never imports `next`.
- **`versions.maxPerDoc: 1`:** Recovering a prior published snapshot when `previousDoc` is a draft needs at least two retained versions; `maxPerDoc: 1` blocks recovery.
- **`localizeStatus: true`:** `_status` reaches the hooks as a string for a normal single-locale request (localized fields are flattened) and as a per-locale map when the request locale is `"all"`. A custom `rules.isPublic` must handle both shapes (string: compare to `"published"`; map: check the locale(s) you care about). Snapshot resolution and published-version recovery are not guaranteed to be correct for `localizeStatus` collections in v1, and stable or `id`-based tags alone do not fix this because when no snapshot is public the hook emits no targets. After unpublishing or publishing a renamed draft, call `await revalidator.send({ tags, paths })` with the old targets only after the owning transaction commits (when a top-level Local API call without an open-transaction `req` returns, or after `await commitTransaction(req)` if you opened it with `initTransaction`), and never inside someone else's transaction (such as a hook or a job step sharing `req`), since `send()` posts before commit and throws on failure.
- **Optional sender `secret`:** On `createRevalidator`, `secret` is optional, so a missing or empty `WEB_REVALIDATION_SECRET` silently makes the CMS send unsigned requests that a signed receiver rejects with `401` (hooks only log the failure). In signed mode, read `WEB_REVALIDATION_SECRET` and fail fast at startup when it is missing or empty, then pass the defined string to `createRevalidator`. Leave `secret` out only when the receiver uses `allowUnsigned: true`.
- **`flush()` with `afterCommitPlugin()`:** `flush()` waits for in-flight sends only. A batch whose transaction has not committed yet is not waited for, so call `flush()` after the write call returns.
- **No durable delivery or fan-out:** Batches live in memory per transaction with bounded retries (default `retries: 2`, `timeoutMs: 3000`); each `createRevalidator` targets one `url`.

## Review checklist for consumer setup

1. Is one `createRevalidator` instance shared, does `url` fail fast with `TypeError` only when `enabled !== false`, and in signed mode does startup read `WEB_REVALIDATION_SECRET`, fail fast if missing or empty, and pass the defined string to `createRevalidator` (leaving `secret` out only when the receiver uses `allowUnsigned: true`)?
2. Are existing `afterChange` and `afterDelete` hooks preserved via spread (`afterChange: [...existingAfterChange, ...r.afterChange]`, `afterDelete: [...existingAfterDelete, ...r.afterDelete]`, and `afterChange: [...existingAfterChange, ...gr.afterChange]` on globals)?
3. Do localized collections emit cross-locale tags across `locales` from a non-localized `doc.id` (or resolved locale slugs), matching a shared `CACHE_TAGS` map and handling `locale === "all"` safely?
4. Do custom active-flag collections define `rules.isPublic`, do `localizeStatus: true` collections define a custom `rules.isPublic` handling both `_status` shapes (string compared to `"published"` on single-locale requests where localized fields are flattened; per-locale map checking the locale(s) you care about when locale is `"all"`) AND call `await revalidator.send({ tags, paths })` with old targets only after the owning transaction commits (when a top-level Local API call without an open-transaction `req` returns, or after `await commitTransaction(req)` if passing a `req` opened with `initTransaction`)—never inside someone else's transaction such as a hook or a job step sharing `req` (since `send()` posts before commit and throws on failure, while v1 snapshot resolution is not guaranteed and stable/`id` tags emit nothing when no snapshot is public)—and do versioned collections/globals avoid `versions: { maxPerDoc: 1 }`?
5. Do bulk jobs pass `context: { skipRevalidate: true }` and call `await revalidator.send(...)` only after the owning transaction commits (when a top-level Local API call without an open-transaction `req` returns, or after `await commitTransaction(req)` if passing a `req` opened with `initTransaction`)—never inside someone else's transaction such as a hook or a job step sharing `req`—instead of hitting per-doc hooks (and, without `afterCommitPlugin()`, the 5000 ms transaction wait cap)?
6. Are neither `flush()` nor `send()` ever called from inside any collection or global hook (`flush()` belongs only in tests, CLI scripts, or `after()`/`waitUntil()`, and `send()` belongs only after the owning transaction commits—when a top-level Local API call without an open-transaction `req` returns, or after `await commitTransaction(req)` after `initTransaction`—and never inside a job step sharing someone else's `req`)?
7. Does `app/api/revalidate/route.ts` use the Node.js runtime (not Edge), pass either `secret` or `allowUnsigned: true` (never `secret: undefined` or both), and—when `allowUnsigned: true` (no signature or timestamp check; anyone who can reach the route can trigger invalidations)—block `/api/revalidate` at the public reverse proxy?
8. Is `afterCommitPlugin()` installed (directly or through `nexloadPreset()` with `afterCommit` not set to `false`), so batches are commit-exact and long transactions are not dropped at 5000 ms?
9. Do tests use `createTestRevalidator` from `@nexload-sdk/payload-revalidate/testing` followed by `await revalidator.flush()`?

## Reference routing

- Read [API contract](references/api-contract.md) for `.`, `./next`, and `./testing` signatures, options, defaults, wire format, and log events.
- Read [Deployment & security](references/deployment-security.md) for signed vs unsigned mode, secret rotation, proxy blocking pointers, limits, and limitations.

## Verification

Run package tests, lint, and typecheck:
```bash
pnpm -C packages/payload-revalidate test && pnpm -C packages/payload-revalidate lint
pnpm -C packages/payload-revalidate exec tsc --noEmit -p tsconfig.json
```
