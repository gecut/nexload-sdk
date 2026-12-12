---
name: payload-feature-workflow
description: "Use when building a Payload CMS feature end to end with @nexload-sdk packages (for example a products, orders or vendors module): the order in which to model the collection, choose fields and schemas, wire side effects, custom endpoints, cache revalidation, SEO, logging and health. Sequences the owning skills; each step loads its own skill."
---

# Payload feature workflow

## Purpose

Build one Payload feature across the nexload-sdk packages in an order where each step's decisions are settled before the next step depends on them. This skill owns the sequence and the gates only; every step loads the skill that owns it.

## Trigger boundary

- Use for a new or substantially changed Payload feature that spans data model, fields and at least one of: side effects, custom endpoints, cache, SEO, health.
- Do not use for a change inside one package or one concern; load that concern's skill directly (see the `nexload-sdk` index).
- Do not use for changing the nexload-sdk packages themselves.

## Workflow

Skip a step only when the feature does not need it, and say so in the handoff.

0. **Place files**: name each new file with `nexload-doctrine suggest <path> --kind <role>` (ST-12: Payload files live in `modules/<domain>/`).
1. **Model the data** with `payload-collection-design`: collection or Global, ownership, cardinality, relations, indexes, deletion behavior, historical snapshots. Gate: names and relations are fixed before fields are written.
2. **Choose fields.**
   - Iranian identifiers, addresses, search keys: `payload-fields-iranian-fields`.
   - Money: `payload-fields-money`. Dates shown in Jalali: `payload-fields-jalali-date`. Slugs: `payload-fields-slug`.
   - A Zod contract shared with clients or other services: `payload-schema-use`.
   - Gate: if any existing stored value changes format, plan a data migration with a read-only inspection first.
3. **Compose the config** with `payload-preset`: Persian admin defaults, logger bridge, after-commit installation, audit logging. Gate: plugin order verified.
4. **Side effects** with `payload-hooks`: SMS, email, webhooks and queue jobs run through `runAfterCommit`; anything that must survive a crash goes through an outbox row in the same transaction.
5. **Custom endpoints**, only when CRUD is not enough, with `payload-operations-core`, then `payload-operations-server` and `payload-operations-client`.
6. **Cache** with `payload-revalidate`: tag and path rules for every public read of the new collection, and a signed receiver in Next.js.
7. **SEO**, for public pages, with `seo`: metadata, JSON-LD, sitemap source, redirects on slug change.
   - **Payments**, when the feature sells something, with `payment-cms` (invoice in the order transaction, `onInvoicePaid`), `payment-api` (routes, callback, worker) and `payment-adapter` (only for a new gateway).
8. **Logging** with `logger`: boundary events for endpoints, side effects and failures; no PII.
9. **Health**, when the feature adds a dependency, with `healthcheck-payload` and the route skill for the runtime (`healthcheck-nextjs-routes` or `healthcheck-bun`).
10. **Verify**: run each loaded skill's verification section, regenerate Payload types, create and review the migration, and run the project's build, lint and tests.

## Invariants

- Data model decisions precede field choices; field choices precede side effects and cache rules that read those fields.
- Side effects never run inside the database transaction unless they must be atomic with it.
- Every public read path has a revalidation rule before the feature ships.
- No step adds a dependency or abstraction that the feature does not need.

## Handoff requirements

List each step as done, skipped (with the reason) or deferred, the skills loaded, migrations created, and verification commands run with their results.
