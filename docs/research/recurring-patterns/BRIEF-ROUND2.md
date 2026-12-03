# Brief: recurring-pattern discovery, round 2 (need-first)

Read-only. Do not edit, create or delete any file. Do not run builds, installs, or network
calls. Never copy secret values into your answer (env var names are fine).

## The method we follow (apply it exactly)

We just finished one full cycle for a package, and we want you to repeat its first half across
every project. The cycle, with the real example:

1. **Spot a recurring action.** Something a team does again and again in many projects.
   Example: "a Payload hook calls the Next.js web app to revalidate pages or tags".
2. **Find every copy and compare.** Read each implementation, cite `file:line`, and note how the
   copies drifted. Example: choobinoo had sender + receiver with HMAC but no fetch timeout;
   faralist used a BullMQ worker, Bearer auth, path-only, handled `oldSlug`; nexload-e-commerce
   had a receiver with a different HMAC format and **no sender at all**.
3. **Name the need, not the code.** State the user-level need in one line and the silent
   mistakes the copies make. Example need: "a CMS change must refresh exactly the affected web
   caches, after commit, without slowing saves". Silent mistakes: pre-commit invalidation,
   missed old slug, draft autosave triggering, blocking hooks, two wire formats.
4. **Check it is not already solved.** Compare against the solved and planned list below.
5. **Sketch the smallest shape that fixes the need**, with one consumer usage example.
6. (Later, not your job now: idea rounds, design doc, plan.)

Your job is steps 1–5 for **new** patterns. Mindset is `superpowers:brainstorming`: understand
the why first, evidence before ideas, drop weak candidates, prefer the simplest shape, YAGNI,
everything you fill in is a proposal with a reason. Do not ask questions; decide and justify.

## Project goal (from `nexload-sdk` docs)

`nexload-sdk` extracts reusable, minimal, safe-by-default primitives that were duplicated across
apps of the Nexload modular monolith (`apps/web` Next.js App Router with Cache Components,
`apps/api` Bun + oRPC, `apps/cms` Payload CMS + PostgreSQL). Packages are independently
installable and compose inside that architecture. Logging goes through `@nexload-sdk/logger`.
Rule of three: a pattern needs evidence in at least 3 independent projects to be a package
candidate (2 is "watch"). Sources: `~/Codes/nexload-sdk/docs/architecture/PROJECT-KNOWLEDGE-BASE.md`,
`~/Codes/nexload-sdk/docs/README.md`.

## Already solved or planned (do NOT report these again)

Existing packages in `~/Codes/nexload-sdk/packages`: `logger`, `healthcheck` suite (core, node,
bun, next, prometheus, otel, payload), `payload-schema`, `payload-operations`, `payload-editor`,
`payload-fields` (Unicode slug, Jalali date, Toman money fields), `payload-hooks` (audit/logging
hooks), `payload-preset` (Persian admin, RTL, Tehran timezone, logger bridge), `persian`
(digits, phone, Jalali, currency, national code, Sheba). Tooling: `bundler`, `eslint-config`,
`typescript-config`.

Planned (round-1 discovery in `~/Codes/nexload-sdk/docs/research/recurring-patterns/SYNTHESIS.md`,
read it): payment gateway adapters, SMS transport + delivery queue, phone OTP auth, orders +
inventory reservation, catalog/variants primitives, discounts + shipping, outbox/worker
dispatcher, Telegram notify + Umami reporting, and now `payload-revalidate` (CMS to Next.js
cache invalidation; `~/Codes/nexload-sdk/docs/superpowers/specs/2026-11-26-payload-revalidate-design.md`).

A pattern that is a **missing need inside** one of these (for example a gap the planned SMS spec
does not cover) is allowed if you say which item it extends and why the gap matters.

## Where to look

All projects in `~/Codes` (skip `node_modules`, `dist`, `.next`, `build`, `.turbo`, generated
`payload-types.ts`, migrations, lockfiles). To cover everything with depth, each reviewer goes
deep on a primary group and skims the rest for cross-project evidence:

- **Group A:** `choobinooo.ir`, `nexload-e-commerce`, `faralist.com`, `faralist-catalog`,
  `faralist-landing`, `fara-list-landing`, `cloud-app`, `rasad-srm`, `umami-stats`,
  `calc.gecut.ir`, `MultiCodex`.
- **Group B:** `persianpartshop.ir`, `old-persianpart`, `ic.persianpartshop.ir`,
  `persianpart-video`, `kolahatbox.com`, `mechatron.ir`, `zarbit`, `story-frame`,
  `eligibility-antigravity-patcher`.
- Optional skim: `_gh-mirror` (shallow clones), only to strengthen evidence.

Good hunting grounds (not a script): Next.js data/cache layer and route handlers, Payload
access control and hooks, admin UI components, oRPC/Bun API middleware (auth, rate limit,
errors), env/config loading, file/media upload and image processing, search and filtering,
SEO/metadata/sitemap/robots/structured data, i18n/RTL UI, error pages and error mapping,
Docker/Compose/CI/deploy scripts, backups, seeding, migrations helpers, feature flags,
analytics, cron/jobs, email, PDF/invoice generation, webhooks in, idempotency, pagination,
testing fixtures.

## Output contract (enforced)

Return markdown, no preamble. An item missing any field, or citing fewer than 2 projects with
`file:line`, is invalid: drop it before answering.

```
## Candidates (ranked by value)

### <n>. <working name>
- Recurring action: <one line>
- Need: <one line, user-level>
- Evidence: <project — path:line — what it does> (one bullet per copy, at least 2 projects)
- Drift / silent mistakes: <bullets, each with file:line>
- Not already solved because: <compare with the solved/planned list>
- Smallest shape: <one line: package or extension of an existing/planned item>
- Usage sketch: <TypeScript, at most 10 lines>
- Count: <independent projects> | Verdict: candidate (>=3) | watch (2) — reason
```

Then `## Rejected` (one line each: name, why dropped), then `## Coverage` (which projects you
read deeply, which you skimmed, which you could not read and why). Under 2500 words.
