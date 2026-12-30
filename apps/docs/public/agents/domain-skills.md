# Domain Specialists (Tier 3) | Nexload SDK

Production package skills for Healthcheck, Payload CMS, and Persian data.

**Topic:** agents
**Canonical page:** https://gecut.github.io/nexload-sdk/agents/domain-skills/
Tier 3 skills encode **deep operational invariants** for specific packages within the Nexload ecosystem. When your coding assistant works on health checks or Payload CMS, these skills ensure immediate, zero-shot compliance with runtime safety contracts.

## Skill index and shipped copies

* **`nexload-sdk`** (`--skill nexload-sdk`) maps every package and task to the skill that owns it. Install it first.
* **`payload-feature-workflow`** (`--skill payload-feature-workflow`) sequences the domain skills for an end-to-end Payload feature.
* Every published package also ships its own skills at `node_modules/@nexload-sdk/<package>/skills/<skill-name>/SKILL.md`, matching the installed version. Point your agent there from `AGENTS.md`, for example: load `node_modules/@nexload-sdk/logger/skills/logger/SKILL.md` before changing logging.

```bash
npx skills add gecut/nexload-sdk --skill nexload-sdk
```

***

## 1. Healthcheck & Observability Skills

Designed to accompany `@nexload-sdk/healthcheck` across containerized and cloud environments:

### Core & Runtime Probes

* **`healthcheck-core`** (`--skill healthcheck-core`)
  * **Mission**: Defines health managers, collectors, checks, timeouts, status aggregation (`ok`, `degraded`, `unhealthy`), report serialization, and the framework-neutral routes of `@nexload-sdk/healthcheck/http`.
  * **Trigger**: Initializing health check architectures; defining system check scopes; orchestrating health managers; health routes on another server that speaks `Request` and `Response`.
  * **Boundary**: Next.js and Bun route files; parsing Linux cgroup files.

* **`healthcheck-container-resources`** (`--skill healthcheck-container-resources`)
  * **Mission**: Guides Node.js container resource detection, cgroup memory and CPU limits, readiness thresholds, and collector selection.
  * **Trigger**: Bare-metal or containerized Node.js services; checking memory/CPU pressure; diagnosing container restarts.
  * **Boundary**: Bun runtime environments; frontend React components.

* **`healthcheck-nextjs-routes`** (`--skill healthcheck-nextjs-routes`)
  * **Mission**: Implements `no-store` route handlers (`/api/health`, `/api/ready`) in Next.js App Router that run at request time without segment config, with proxy protection.
  * **Trigger**: Next.js health endpoints; Kubernetes/Dokploy liveness and readiness probes; proxy authorization.
  * **Boundary**: Express/Fastify apps; creating custom database checks from scratch.

* **`healthcheck-bun`** (`--skill healthcheck-bun`)
  * **Mission**: Wires the manager and its routes into `Bun.serve({ routes })` with `bunRuntimeAdapter`, `createHealthRoute`, `bunRuntimeInfoCheck`, and `bunServerMetricsCheck`, including shutdown and the memory limit that Bun reports.
  * **Trigger**: Bun HTTP services; Bun health and metrics routes; readiness during a Bun shutdown; Bun diagnostics.
  * **Boundary**: CPU limits and the usage of a whole container (the Bun adapter reads no cgroup files); Next.js routes.

```bash
npx skills add gecut/nexload-sdk --skill healthcheck-nextjs-routes
```

### Custom Checks, Security & Exporters

* **`healthcheck-custom-checks`** (`--skill healthcheck-custom-checks`)
  * **Mission**: Implements custom check contracts for databases (Postgres, MongoDB), Redis, disk storage, and external SaaS with strict timeouts and error masking.
  * **Trigger**: Adding database or cache health checks; handling network timeouts safely.

* **`healthcheck-diagnostics-security`** (`--skill healthcheck-diagnostics-security`)
  * **Mission**: Protects diagnostic endpoints from unauthorized access, masks internal IP addresses and connection strings, and configures authorization tokens.
  * **Trigger**: Hardening public or internal health endpoints; implementing Bearer token, basic or IP address protection.

* **`healthcheck-monitoring-exporters`** (`--skill healthcheck-monitoring-exporters`)
  * **Mission**: Serializes health reports into Prometheus text, OpenMetrics, and OpenTelemetry attributes without bloated external SDKs.
  * **Trigger**: Integrating with Prometheus scrapers, Datadog agents, or Grafana OpenTelemetry collectors.

* **`healthcheck-payload`** (`--skill healthcheck-payload`)
  * **Mission**: Checks Payload CMS readiness and database availability via controlled, lightweight Local API queries.
  * **Trigger**: Payload CMS deployments; verifying database connectivity and collection accessibility at boot.

***

## 2. Payload CMS Specialist Skills

Domain-specific skills for building robust enterprise CMS solutions with Payload CMS and Lexical:

### Semantic Field Factories (`@nexload-sdk/payload-fields`)

* **`payload-fields-core`** (`--skill payload-fields-core`)
  * Builds reusable semantic field factories with validation hooks, database indexing, and custom Admin UI controls.

* **`payload-fields-slug`** (`--skill payload-fields-slug`)
  * Creates managed, collision-resistant Unicode slugs for internationalized content that follow their source until an editor changes them.

* **`payload-fields-jalali-date`** (`--skill payload-fields-jalali-date`)
  * Manages Persian/Jalali solar calendar dates, formatting, and dual-calendar storage in Payload CMS.

* **`payload-fields-money`** (`--skill payload-fields-money`)
  * Implements integer minor-unit money fields (Rials, Cents) to prevent floating-point rounding errors in transactions.

* **`payload-fields-iranian-fields`** (`--skill payload-fields-iranian-fields`)
  * Covers Iranian mobile, landline, national code, legal ID, postal code, bank card, Sheba and address fields, plus `searchKeyField`, `ltrTextField` and `sortOrderField`.

```bash
npx skills add gecut/nexload-sdk --skill payload-fields-core
```

### Rich Text & Lexical Editor (`@nexload-sdk/payload-editor`)

* **`payload-editor-core`** (`--skill payload-editor-core`)
  * Configures deterministic Payload Lexical rich-text editors from explicit presets and clean feature sets.
* **`payload-editor-presets`** (`--skill payload-editor-presets`)
  * Standardizes editor configurations into predictable presets (`compact`, `standard`, `structured-content`, `article`, `product-description`).
* **`payload-editor-extensions`** (`--skill payload-editor-extensions`)
  * Adds native Lexical features and Blocks through `extendFeatures` without duplicate keys.

### Schemas & Custom Operations

* **`payload-schema-use`** (`--skill payload-schema-use`)
  * Consumes canonical field schemas, derives Zod validations, and builds collection definitions without duplicated types.
* **`payload-schema-develop`** (`--skill payload-schema-develop`)
  * Develops and tests internal schema derivation compilers, adapters, and TypeScript type transformers.
* **`payload-operations-core`** (`--skill payload-operations-core`)
  * Defines typed Payload operation contracts, shared Zod schemas, and client/server transports.
* **`payload-operations-client`** (`--skill payload-operations-client`)
  * Generates frontend SDK clients that interact with Payload custom operations with full type inference.
* **`payload-operations-server`** (`--skill payload-operations-server`)
  * Implements secure custom server endpoints in Payload with RBAC access control and error masking.

### Payments (`@nexload-sdk/payment`)

* **`payment-cms`** (`--skill payment-cms`)
  * Wires the Payload side: `paymentPlugin`, invoices in the order transaction, idempotent event handlers, card-to-card receipts and the two payment jobs.
* **`payment-api`** (`--skill payment-api`)
  * Builds the API service: `createPaymentServer`, list/start/callback routes, POST redirects and the reconciler worker.
* **`payment-adapter`** (`--skill payment-adapter`)
  * Writes gateway adapters: descriptor/implementation split, verify statuses with `verifiedAmount`, idempotent tasks and the contract suite.

***

### SMS (`@nexload-sdk/sms`)

* **`sms-cms`** (`--skill sms-cms`)
  * Wires the Payload side: shared templates module, `smsPlugin`, `enqueueSms` on the request, providers and sensitive OTP templates.
* **`sms-api`** (`--skill sms-api`)
  * Builds the API service: `createSmsServer`, the operations client, the queue worker and `sendNow` for OTP.
* **`sms-adapter`** (`--skill sms-adapter`)
  * Writes provider adapters: descriptor/implementation split, failed versus thrown results, `redact` and the contract suite.

***

### Sealed credentials (`@nexload-sdk/seal`)

* **`seal`** (`--skill seal`)
  * Keeps secrets unreadable by CMS: openssl X25519 keys, `createSealer` / `createOpener` with a purpose, key rotation and `sealedCredentialsField`.

***

### Transactions & Audit (`@nexload-sdk/payload-hooks`)

* **`payload-hooks`** (`--skill payload-hooks`)
  * Runs side effects only after the database transaction commits (`afterCommitPlugin`, `runAfterCommit`) and keeps audit logging truthful on rollback.

```bash
npx skills add gecut/nexload-sdk --skill payload-hooks
```

## 3. Persian Data

Use the `persian` skill with `@nexload-sdk/persian` for Iranian identifiers, Rial and Toman amounts, Jalali dates, and Persian text. It covers canonical storage, display formatting, and Zod validation.

```bash
npx skills add gecut/nexload-sdk --skill persian
```

***

## Next Steps

* [Healthcheck Package Docs](/packages/healthcheck/core/) — Inspect the runtime implementation of @nexload-sdk/healthcheck.

- [Payload Suite Overview](/start/payload-packages/) — Learn about the design principles of the Nexload Payload suite.
