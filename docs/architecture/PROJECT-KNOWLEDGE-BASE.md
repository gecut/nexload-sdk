# Project Knowledge Base

This document is the compact, cross-domain map for an LLM or coding agent working in `nexload-sdk`. Package-level API truth remains in each package's `src/index.ts` and `package.json`; documentation site truth remains in `apps/docs`; workspace dependencies remain in `pnpm-lock.yaml`.

---

## Status Vocabulary

- **Implemented:** Evidenced by current source code in `packages/`, `tools/`, or `skills/`, built, tested, and actively usable.
- **Internal Tooling:** Code supporting workspace developer ergonomics, bundling, linting, or documentation building, not published as external client SDKs.
- **External:** Packages or services referenced by the broader Nexload ecosystem (e.g., `@nexload-sdk/jwt`) that are published or maintained in separate repositories.
- **TBD / Planned:** A confirmed requirement or package capability not yet implemented in source code; do not infer APIs, schemas, or exports.

---

## Repository Architecture & Areas

`nexload-sdk` is a `pnpm` + `Turborepo` monorepo containing standalone TypeScript packages, internal development tools, an Astro Starlight documentation website, and production-grade Agent Skills.

| Area | Purpose | Location | Key Packages / Output |
| --- | --- | --- | --- |
| **Healthcheck Suite** | Framework-agnostic service health, runtime probes, and observability serializers. | `packages/healthcheck/*` | `@nexload-sdk/healthcheck`, `-node`, `-bun`, `-next`, `-prometheus`, `-otel`, `-payload` |
| **Payload CMS Suite** | Type-safe field factories, Lexical editor presets, custom operations, canonical schemas, logging hooks, cache revalidation, and SEO publishing. | `packages/payload-*`, `packages/seo` | `@nexload-sdk/payload-schema`, `@nexload-sdk/payload-operations`, `@nexload-sdk/payload-editor`, `@nexload-sdk/payload-fields`, `@nexload-sdk/payload-hooks`, `@nexload-sdk/payload-preset`, `@nexload-sdk/payload-revalidate`, `@nexload-sdk/seo` |
| **Payment Engine** | Invoices, attempts, verified payments, refunds, events and card-to-card; Payload plugin (CMS state) plus API server (provider traffic) with sealed credentials. Details: `docs/packages/payment.md`. | `packages/payment` | `@nexload-sdk/payment` |
| **Seal** | Seals JSON values to a project public key (JWE, X25519) so only the API opens them; purpose binding, key rotation and a Payload sealed-credentials field. Details: `docs/packages/seal.md`. | `packages/seal` | `@nexload-sdk/seal` |
| **SMS** | Transactional SMS: typed templates shared by CMS and API, Payload plugin (sealed provider credentials, queue and log), API worker and immediate sends, Kavenegar and Melipayamak adapters. Details: `docs/packages/sms.md`. | `packages/sms` | `@nexload-sdk/sms` |
| **Payload DB (internal)** | Unpublished (`private`) atomic status transitions, lease claims (one row or a batch in one statement), row holds and `withTransaction` on Payload's SQL adapters. A hold needs a real transaction, and `withTransaction` rejects when its transaction was rolled back or has already ended. Bundled into payment, sms and payload-hooks through `devDependencies`; the copies share the transactions of a request through a versioned `Symbol.for` key; no public type may reference it. Details: `packages/payload-db/README.md`. | `packages/payload-db` | `@nexload-sdk/payload-db` (private) |
| **Plugin Kit (internal)** | Unpublished (`private`) runtime pieces shared by payment and sms: worker loop (drains a full queue, stops within a time limit, reports its status, gives each pass its own trace id), deadlines, CMS calls with a deadline and error translation, credentials opening, service-token check and admin endpoint wrapper. Two entries: `./api` (no `payload` import) and `./cms`. Bundled into both through `devDependencies`; no public type or built file may reference it. Details: `packages/plugin-kit/README.md`. | `packages/plugin-kit` | `@nexload-sdk/plugin-kit` (private) |
| **Core Primitives** | Structured logging and Persian/Iranian utilities. Environment validation is left to `@t3-oss/env-core` (`@nexload-sdk/env` is deprecated). | `packages/logger` | `@nexload-sdk/logger`, `@nexload-sdk/persian` |
| **Shared Tooling** | Workspace build pipeline, ESLint configurations, and TypeScript presets. | `tools/*` | `@nexload-sdk/bundler`, `@nexload-sdk/eslint-config`, `@nexload-sdk/typescript-config` |
| **Agent Skills** | The 6+1 Cognitive Graph reasoning framework and repo engineering standards. | `skills/*`, `.agents/skills/*` | `nexload-reasoning`, `nexload-way`, `nexload-package`, `nexload-cto-review`, domain skills |
| **Public Docsite** | Astro Starlight documentation portal. | `apps/docs` | Published to `https://gecut.github.io/nexload-sdk/` |
| **Demo Playground** | Minimal Vite client for development verification. | `apps/web` | Internal playground |
| **Fixture App** | Next.js app with `cacheComponents` that uses the packages as a host does. Its suite `test:app` builds it once and tests the running server. | `apps/next-fixture` | Tests only |
| **Lifecycle Tests** | One API and one CMS process that use the packages together. The suite proves that repeated work does not grow and that an ordered shutdown ends the process. | `tools/lifecycle` | Tests only |

---

## The Nexload Modular Monolith Connection

`nexload-sdk` was conceived by extracting reusable primitives, architectural contracts, and operational components from the **Nexload Modular Monolith** architecture (exemplified in applications such as `nexload-e-commerce`).

### The Nexload Architecture Triad
1. **Frontend / Storefront (`apps/web`):** Next.js App Router (RTL/Persian UI, URL state, Cache Components).
2. **Backend-for-Frontend / Gateway (`apps/api`):** Bun + oRPC (session management, OTP, third-party payment gateways, rate limiting).
3. **Data Authority & CMS (`apps/cms`):** Payload CMS + PostgreSQL (authorization, business logic, persistence, background worker jobs).

### Why the SDK Exists
In the raw modular monolith, several complex problems were duplicated across apps or tightly coupled:
- Health checking and liveness/readiness probes across heterogeneous runtimes (Bun in API, Node in CMS, Next.js in Web).
- Custom business operations needing typed contracts shared across the API and CMS boundaries without exposing PostgreSQL or Payload internals to the frontend/BFF.
- Canonical entity validation needing to be defined once and projected simultaneously into Payload collection fields and client-facing Zod schemas.
- CMS field UI ergonomics (Unicode slugs, Jalali Persian calendars, integer-toman currency fields).
- Cognitive agent workflows and repository engineering standards.

`nexload-sdk` decouples these capabilities into modular, independently installable packages. While every package can be used in any standard Node/Bun/Next/Payload project, their APIs and design assumptions are optimized to compose seamlessly within the Nexload architecture.

---

## Package Inventory & Source of Truth

```text
packages/
├── healthcheck/
│   ├── core/         -> @nexload-sdk/healthcheck         (Zero-dependency check manager & aggregator)
│   ├── node/         -> @nexload-sdk/healthcheck-node    (Node.js process, cgroups, DNS, TCP probes)
│   ├── bun/          -> @nexload-sdk/healthcheck-bun     (Bun runtime identification & server metrics)
│   ├── next/         -> @nexload-sdk/healthcheck-next    (Next.js App Router route handlers)
│   ├── prometheus/   -> @nexload-sdk/healthcheck-prometheus (Prometheus / OpenMetrics text serializer)
│   ├── otel/         -> @nexload-sdk/healthcheck-otel    (OpenTelemetry resource & metric mapper)
│   └── payload/      -> @nexload-sdk/healthcheck-payload (Payload CMS local query probe)
├── payment/          -> @nexload-sdk/payment             (Payment engine: Payload plugin, API server, adapters, card-to-card)
├── persian/          -> @nexload-sdk/persian             (Persian and Iranian utilities)
├── seal/             -> @nexload-sdk/seal                (Sealed credentials: JWE sealer/opener, Payload field)
├── sms/              -> @nexload-sdk/sms                 (Transactional SMS: templates, Payload plugin, API worker, adapters)
├── payload-db/       -> @nexload-sdk/payload-db          (Internal, unpublished: SQL status transitions and lease claims)
├── plugin-kit/       -> @nexload-sdk/plugin-kit          (Internal, unpublished: worker loop and CMS/API helpers shared by payment and sms)
├── logger/           -> @nexload-sdk/logger              (Configure-once structured logging)
├── payload-editor/   -> @nexload-sdk/payload-editor      (Payload Lexical presets and feature builder)
├── payload-fields/   -> @nexload-sdk/payload-fields      (Unicode slug, Jalali date, integer money, Iranian contact & identity)
├── payload-hooks/    -> @nexload-sdk/payload-hooks       (Audit logs, after-commit callbacks and transactions)
├── payload-operations/ -> @nexload-sdk/payload-operations (Typed custom operations, endpoints & SDK)
├── payload-preset/   -> @nexload-sdk/payload-preset      (Composed Payload plugins preset: Persian, logger, fields, audit)
├── payload-revalidate/ -> @nexload-sdk/payload-revalidate (Per-transaction Payload cache revalidation hooks & Next.js receiver)
├── payload-schema/   -> @nexload-sdk/payload-schema      (Canonical validation shared by Payload & Zod)
└── seo/              -> @nexload-sdk/seo                 (Portable SEO contracts, Next.js metadata/sitemap/robots & Payload SEO plugin)
```

---

## Supported Platform

`scripts/tests/platform.test.mjs` holds these values: the manifests, the pnpm catalog, the READMEs and the API pages must agree with them. `eslint-config` and `typescript-config` have ranges of their own.

| Item | Supported range | Tested with | Why |
| --- | --- | --- | --- |
| Payload (`payload`, `@payloadcms/*`) | `>=3.95.0 <4.0.0` | 3.95.0, 3.97.0 | Before 3.95.0 a failed `COMMIT` looks like success |
| React (`react`, `react-dom`) | `~19.0.9 \|\| ~19.1.10 \|\| ~19.2.9 \|\| ^19.3.1` | 19.3.1 | The range that Payload accepts |
| Next.js (`next`) | `>=16.4.5 <17.0.0` | 16.5.3 | An earlier Next.js 16 is outside the range of Payload itself |
| Zod (`zod`) | `>=4.6.0 <5.0.0` | 4.6.7 | Zod 4.5 keeps the last parsed value of a recursive schema in memory |
| Node.js, packages with a Payload peer | `^22.23.5 \|\| ^24.22.3 \|\| >=26.13.1` | 22, 24 | The range of Payload |
| Node.js, all other packages | `>=22.12.0` | 22, 24 | The first Node.js 22 that loads ES modules with `require()` |
| Node.js, `eslint-config` | `^22.13.0 \|\| >=24` | 22, 24 | The range of ESLint 10 |
| ESLint, for `eslint-config` | `^10.4.0` | 10.17.0 | The presets use ESLint 10 and plugins made for it |
| TypeScript, for `typescript-config` | 5.5 or later | 5.9.3, 6.0.3 | The presets use `${configDir}` |

Recommend Payload 3.97.0 and Next.js 16.5.2 or later. The versions that the repository builds with are in the catalog of `pnpm-workspace.yaml`; a manifest refers to them with `catalog:`.

Known upstream limit: Payload 3.90 and later refuses an update with `locale: "all"` in a collection that has a localized number field, `moneyField` included. Write one locale at a time.

---

## Invariant Rules for Autonomous Agents

1. **Map Before Grepping:** Use enola (`enola impact <symbol>`, `enola locate`, `enola flows`, or the enola MCP tools) before running blind file system searches.
2. **Never Edit `dist/`:** All packages bundle from `src/` to `dist/` via `esbuild.config.mjs`. Never make manual modifications in `dist/`.
3. **Build Targets:** Every package is ESM only (`buildPackage()` of `@nexload-sdk/bundler`), with declarations that resolve under NodeNext. No CommonJS build: the supported Node versions load an ES module with `require()`. One format means one module state per process.
4. **Documentation Synchronization:** Whenever modifying a package's public API or runtime behavior, update its `README.md` and the relevant file in `docs/packages/` within the same commit.
5. **Architectural Gate:** Pin a baseline before editing (`enola baseline pin`) and run `enola check` before concluding any work session that modifies code. Never commit `.enola/`.
