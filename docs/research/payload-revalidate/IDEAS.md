# `@nexload-sdk/payload-revalidate` — idea round synthesis (2026-11-26)

Sources: Codex (`gpt-6.2-astra`, low) and Antigravity (Gemini 4 Hydrogen, xhigh), both given
[BRIEF.md](./BRIEF.md). Claims below were checked against source before inclusion.

## Verified facts behind the ideas

- Payload 3.86 runs `afterChange`, `afterDelete` and `afterOperation` **before**
  `commitTransaction` (`collections/operations/updateByID.js:152,165`, `create.js:306,324`,
  `deleteByID.js:204,217`). `packages/payload-hooks/README.md` already warns about this.
- Payload exposes no post-commit hook. Both `commitTransaction` and `killTransaction` end with
  `delete req.transactionID` (`utilities/commitTransaction.js`, `utilities/killTransaction.js`).
- Trash/restore flows go through update, keyed on `deletedAt`
  (`collections/operations/utilities/update.js:57,156`), so `afterDelete` alone misses soft delete.
- `@nexload-sdk/logger` ships `./testing` and `traceHeaders`/`resolveTraceId`.

## v1 (must-have)

1. **Send after the transaction settles.** Hooks wait until `req.transactionID` is gone
   (commit or rollback), then send. Revalidating after a rollback is harmless: the cache is
   rebuilt from the unchanged data. Wait has a cap; `send()` remains the explicit path for
   caller-owned transactions. Needs a SQLite/Postgres integration test. (Codex, Antigravity;
   mechanism is the synthesizer's call.)
2. **Public-visibility transitions.** Default predicate covers `_status` and `deletedAt`:
   autosave/draft => nothing; publish/restore => new doc; rename => both; unpublish/trash/delete
   => last public doc; collections without drafts => untrashed is public. Optional
   `isPublic(doc)` override for flag-based collections (`isActive`). (both)
3. **Typed resolver context.** `hooks<Product>({ tags: ({ doc, locale, operation, req }) => … })`,
   evaluated for each affected public snapshot (covers category move = `affectedParents`).
   Union is deduplicated before limits. (both)
4. **Batch limits on the sender.** `send()` dedupes and chunks above the receiver cap. Receiver
   validates the whole batch before the first cache call; cap measured in bytes. (both)
5. **Hook composition.** `hooks()` returns plain arrays; README shows merging with existing
   hooks instead of object spread that overwrites. (Codex)
6. **Fail-closed secrets + rotation.** Startup throws on empty, short (<32) or placeholder
   secrets. Receiver accepts `secret: string | string[]` for overlap rotation; no key-id header.
   (Antigravity v1, Codex later; synthesizer's call: v1, it is a few lines.)
7. **`enabled` + `./testing`.** `enabled: false` makes hooks no-ops (seeding, migrations, CI)
   with one debug log. `createTestRevalidator()` records calls for unit tests, following
   `@nexload-sdk/logger/testing`. (Antigravity; Codex rejected a separate dry-run API, so no
   `dryRun` flag.)
8. **Logger contract.** Events `revalidate.request.sent|retried|failed`, `err` key,
   `durationMs`, `attempt`; outbound `traceHeaders()`, receiver `resolveTraceId`. (Antigravity)
9. **Wire-contract fixtures with Unicode targets.** Persian slug in tag and encoded path must
   round-trip through sign and verify. (Codex)

## Later

- Multi-target fan-out (`url: string[]`): only faralist needs it (rule of three).
- Outbox / guaranteed delivery: belongs to the planned outbox pattern, not this package.

## Rejected

Built-in queue, Redis, rate limiter or nonce store · key-id header · `delayMs` workaround ·
health probe that revalidates real content · auto-registration in `payload-preset` ·
collection-wide plugin with tag lambdas in `payload.config.ts` · skipping when tags match
`previousDoc` · awaited hooks by default · `defineCacheTags` helper (plain `as const` map is
enough).
