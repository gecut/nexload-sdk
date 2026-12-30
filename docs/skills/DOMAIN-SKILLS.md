# Domain Operational Skills

This document details the domain-specific operational Agent Skills provided by `nexload-sdk` under `skills/`. These skills empower autonomous coding agents to build, configure, and maintain Payload CMS collections and Healthcheck subsystems with expert-level precision.

---

## 1. Domain Skills Catalog

All skills comply with the **Agent Skills Specification v1.0**, featuring progressive disclosure (`SKILL.md` + detailed `references/` and `evals/fixtures/`).

### A. Healthcheck Skills (`skills/healthcheck/*`)
- **`healthcheck/core`:** Guides configuring the central `HealthManager`, scopes (`liveness`, `readiness`, `startup`), timeouts, and status aggregation.
- **`healthcheck/custom-checks`:** Patterns for writing reliable custom checks vs collectors, retry handling, and error mapping.
- **`healthcheck/container-resources`:** Detecting and parsing Linux cgroups (v1/v2) memory and CPU limits in containerized workloads.
- **`healthcheck/nextjs-routes`:** Creating Next.js App Router health and metrics routes that run at request time without segment config, with `no-store` headers and proxy protection.
- **`healthcheck/monitoring-exporters`:** Mapping health reports to Prometheus and OpenTelemetry formats.
- **`healthcheck/payload`:** Configuring Payload Local API readiness checks.
- **`healthcheck/diagnostics-security`:** Hardening health endpoints against information leaks, sensitive data redaction, and access exposure rules.
- **`healthcheck/bun`:** Wiring the manager and its routes into a `Bun.serve` service with `bunRuntimeAdapter`, `createHealthRoute`, `bunRuntimeInfoCheck`, and `bunServerMetricsCheck`, including memory limits and shutdown.

### B. Payload Field Skills (`skills/payload-fields/*`)
- **`payload-fields/core`:** Architecture of custom semantic field factories and override contracts.
- **`payload-fields/slug`:** Generating and synchronizing secure, URL-safe Unicode slugs from non-Latin titles (Persian, Arabic).
- **`payload-fields/jalali-date`:** Integrating Jalali (Solar Hijri) date pickers with timezone normalization and persistence integrity.
- **`payload-fields/money`:** Minor-unit integer money fields (preventing floating point corruption in Tomans/Rials) with Admin UI formatting.
- **`payload-fields/iranian-fields`:** Iranian mobile, landline, national code, legal ID, postal code, bank card, Sheba and address factories, plus `searchKeyField`, `ltrTextField` and `sortOrderField`: canonical stored values, storage format, uniqueness, Persian search and backfill.

### C. Payload Schema Skills (`skills/payload-schema/*`)
- **`payload-schema/develop`:** Extending canonical schema factories and maintaining type-level invariants.
- **`payload-schema/use`:** Integrating canonical schemas into Payload collections and generating reusable Zod validation contracts.

### D. Payload Editor Skills (`skills/payload-editor/*`)
- **`payload-editor/core`:** Core semantic contract for Lexical feature configuration.
- **`payload-editor/presets`:** Applying declarative editor presets (`compact`, `standard`, `structured-content`, `article`, `product-description`).
- **`payload-editor/extensions`:** Adding custom blocks and features without plugin collisions.

### E. Payload Operations Skills (`skills/payload-operations/*`)
- **`payload-operations/core`:** Designing contract-first custom operations.
- **`payload-operations/server`:** Registering operation endpoints and handling execution boundaries inside Payload.
- **`payload-operations/client`:** Constructing typed SDK facades and handling transport pipelines.

### F. Payload Collection Architecture (`skills/payload/collection-design`)
- **`payload/collection-design`:** Canonical collection naming, field semantics, relation design, delete constraints, snapshot preservation, and event access control.

### G. Logger Skill (`skills/logger`)
- **`logger`:** Required before changing or reviewing logging, error handling, jobs, outbound calls, route handlers, or observability code in projects using `@nexload-sdk/logger`. Covers boundary logging, event names and levels, safe fields, and request correlation.

### H. Persian Skill (`skills/persian`)
- [`persian`](../../skills/persian/SKILL.md) covers Iranian identifiers, money, and Jalali dates in projects using `@nexload-sdk/persian`.

### I. Payload Preset Skill (`skills/payload-preset`)
- [`payload-preset`](../../skills/payload-preset/SKILL.md) covers top-level Payload CMS preset configuration, Persian defaults, logger bridge, after-commit callbacks (`afterCommit`), field hooks, and collection audit logging (`auditPlugin`).

### J. Payload Revalidate Skill (`skills/payload-revalidate`)
- [`payload-revalidate`](../../skills/payload-revalidate/SKILL.md) covers per-transaction Payload CMS cache revalidation hooks, bulk `skipRevalidate` + `send()` invalidation, Next.js App Router receiver setup (`createRevalidateHandler`), and in-memory testing (`createTestRevalidator`).

### K. Payload Hooks Skill (`skills/payload-hooks`)
- [`payload-hooks`](../../skills/payload-hooks/SKILL.md) covers transaction-safe side effects with `afterCommitPlugin`, `runAfterCommit` and `isAfterCommitInstalled`, callback keys, rollback behaviour, and standalone `auditPlugin` including when audit entries are written.

### L. SEO Skill (`skills/seo`)
- [`seo`](../../skills/seo/SKILL.md) covers Payload CMS + Next.js App Router SEO publishing with `@nexload-sdk/seo`: `nexloadSeo` plugin (`meta` fields, `seo-settings` global, `publishedAt`/`contentUpdatedAt` freshness, automatic redirects), `resolveMetadata` and `resolveJsonLd`, `createSitemap` and what a failed source does, `createRobots` AI crawler presets, `toRedirectKey` 308 redirect lookup, routes that work with `cacheComponents`, and the migration from version 1 to 2.

---

### M. Index and Workflow Skills
- [`nexload-sdk`](../../skills/nexload-sdk/SKILL.md) is the skill index: it maps every package and task to the skill that owns it.
- [`payload-feature-workflow`](../../skills/payload-feature-workflow/SKILL.md) sequences the domain skills for an end-to-end Payload feature: collection design, fields, preset, side effects, endpoints, revalidation, SEO, logging and health.

---

## 2. Distributing & Installing Skills

### Skills shipped inside npm packages
Each published package carries the skills that document it, in `node_modules/@nexload-sdk/<package>/skills/<skill-name>/SKILL.md`. These copies match the installed package version. `scripts/skills/pack.mjs` copies them at pack time from every skill whose frontmatter sets `metadata.package` to that package and whose `metadata.audience` is not `maintainer`. Eval suites are not shipped. Engineering, reasoning, index and workflow skills are not package-bound; install them from the repository.

To point an agent at a shipped skill, add a line such as this to the consuming project's `AGENTS.md`:

```markdown
Before changing logging, load `node_modules/@nexload-sdk/logger/skills/logger/SKILL.md`.
```

### Installing from the repository

Any external project (such as `nexload-e-commerce` or a new microservice) can adopt these skills directly using the official `skills` CLI:

```bash
# 1. View all available skills in this repository
npx skills add gecut/nexload-sdk --list

# 2. Install the 6+1 Cognitive Reasoning Kernel
npx skills add gecut/nexload-sdk --skill nexload-reasoning

# 3. Install the skill index and Payload domain skills (each flag takes one skill name)
npx skills add gecut/nexload-sdk --skill nexload-sdk
npx skills add gecut/nexload-sdk --skill payload-feature-workflow
npx skills add gecut/nexload-sdk --skill payload-operations-core
npx skills add gecut/nexload-sdk --skill payload-fields-core
npx skills add gecut/nexload-sdk --skill healthcheck-core

# 4. Install the Logger skill
npx skills add gecut/nexload-sdk --skill logger

# 5. Install the Persian skill
npx skills add gecut/nexload-sdk --skill persian

# 6. Install the Payload Preset skill
npx skills add gecut/nexload-sdk --skill payload-preset
```

### The One-Shot Adoption Pattern
When bootstrapping an AI agent in a new Nexload project, prompt the agent with:
> "Install the Nexload Reasoning ecosystem and relevant domain skills from `gecut/nexload-sdk` using `npx skills add` to guide all architectural and implementation decisions."

---

## 3. Keeping Skills Correct

`pnpm skills:check` (run in CI after `pnpm build`) fails when a skill drifts:

- frontmatter: unique kebab-case `name`, `description` of at most 350 characters, valid `metadata.package` and `metadata.audience`;
- shipped skills that cite `packages/` source paths must also say what to read under `node_modules/`;
- relative links resolve and stay inside the skill folder;
- every skill has `evals/evals.json` (at least 3 cases) and `evals/trigger-evals.json` (at least 10 queries, at least 3 positive and 3 negative);
- every `@nexload-sdk/*` specifier names a real package and export subpath, and every imported name is exported by that entry's built declarations;
- every `--skill <name>` and `<SkillInstall skill="...">` in the docs names a real skill, and the `nexload-sdk` index lists every skill.

A line that names a removed subpath on purpose (for example a migration table) can carry `skills-check-ignore`.
