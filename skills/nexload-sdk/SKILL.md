---
name: nexload-sdk
description: "Index of the nexload-sdk agent skills. Use when a task touches any @nexload-sdk/* package or Nexload engineering standard and you need the skill that owns it, or to find a skill shipped inside an installed package. Routes only; load the named skill for the work itself."
---

# nexload-sdk skill index

Load the one skill that owns the task. Load a second skill only when the row says to compose.

## Where the skills are

- Inside an installed package: `node_modules/@nexload-sdk/<package>/skills/<skill-name>/SKILL.md`. These copies match the installed package version; prefer them.
- From the repository: `npx skills add gecut/nexload-sdk --skill <skill-name>`.
- Reasoning and the remaining engineering skills are not shipped in packages; `nexload-way` ships in `@nexload-sdk/eslint-config`.

## By package

| Package | Skill | Owns |
| --- | --- | --- |
| `@nexload-sdk/eslint-config` | `nexload-way` | File roles, module layout, helper placement, exports, branching |
| `@nexload-sdk/logger` | `logger` | Log calls, catch blocks, jobs, outbound calls, event names and levels |
| `@nexload-sdk/persian` | `persian` | Iranian identifiers, money, Jalali dates and Persian text outside Payload fields |
| `@nexload-sdk/seo` | `seo` | Metadata, JSON-LD, sitemap, robots, redirects |
| `@nexload-sdk/payload-preset` | `payload-preset` | Top-level Payload config composition |
| `@nexload-sdk/payload-hooks` | `payload-hooks` | After-commit side effects and audit logging |
| `@nexload-sdk/payload-revalidate` | `payload-revalidate` | Payload to Next.js cache revalidation |
| `@nexload-sdk/payload-fields` | `payload-fields-core` | Factory architecture, overrides, Import Map, migration |
| | `payload-fields-iranian-fields` | Mobile, national code, postal code, card, Sheba, address, search key fields |
| | `payload-fields-jalali-date` | Jalali date fields |
| | `payload-fields-money` | Minor-unit money fields |
| | `payload-fields-slug` | Managed slug fields |
| `@nexload-sdk/payload-schema` | `payload-schema-use` | Consumer entities, canonical schemas, `payloadFields` |
| | `payload-schema-develop` | Changing the package itself (maintainers) |
| `@nexload-sdk/payload-editor` | `payload-editor-core` | Public interface and feature definitions |
| | `payload-editor-presets` | Built-in and custom presets |
| | `payload-editor-extensions` | Native Lexical feature providers, Blocks |
| `@nexload-sdk/payload-operations` | `payload-operations-core` | Contracts, codecs, declared errors |
| | `payload-operations-client` | Clients, transport plugins, timeouts |
| | `payload-operations-server` | `createPayloadEndpoints` and server handling |
| `@nexload-sdk/payment` | `payment-cms` | Payload plugin, invoices, events, card-to-card, jobs |
| | `payment-api` | Payment server, routes, callback, worker |
| | `payment-adapter` | Gateway adapters, contract suite, mock adapter |
| `@nexload-sdk/seal` | `seal` | Sealed credentials: sealer, opener, rotation, Payload sealed-credentials field |
| `@nexload-sdk/sms` | `sms-cms` | Payload plugin, templates, enqueueSms, providers, sensitive templates |
| | `sms-api` | SMS server, worker, sendNow |
| | `sms-adapter` | Provider adapters, contract suite, mock adapter |
| `@nexload-sdk/healthcheck` | `healthcheck-core` | Manager, scopes, aggregation, serialization |
| | `healthcheck-custom-checks` | One custom check or collector |
| | `healthcheck-diagnostics-security` | Exposure, redaction, route protection (compose with the route skill) |
| `@nexload-sdk/healthcheck-node` | `healthcheck-container-resources` | cgroup memory and CPU limits |
| `@nexload-sdk/healthcheck-bun` | `healthcheck-bun` | Bun adapter and Bun server checks |
| `@nexload-sdk/healthcheck-next` | `healthcheck-nextjs-routes` | Next.js App Router health routes |
| `@nexload-sdk/healthcheck-payload` | `healthcheck-payload` | Payload readiness check |
| `@nexload-sdk/healthcheck-prometheus`, `@nexload-sdk/healthcheck-otel` | `healthcheck-monitoring-exporters` | Report export and metric cardinality |

## By task

| Task | Skill |
| --- | --- |
| Build a Payload feature end to end (collection, fields, side effects, cache, SEO, health) | `payload-feature-workflow` |
| Model collections, relations, indexes, deletion behavior | `payload-collection-design` |
| Public package contract, exports, packaging | `nexload-package` |
| Create, name, move or split files, components, helpers; React component behavior | `nexload-way` |
| Visual and CSS-system rules | `nexload-design` |
| Context gathering before a design | `nexload-design-context` |
| Explicit request to judge or score engineering work | `nexload-cto-review` |

## Reasoning specialists

Use `nexload-reasoning` to pick depth and a specialist for an ambiguous or high-stakes task. Specialists: `nexload-reasoning-discovery`, `nexload-reasoning-investigation`, `nexload-reasoning-ideation`, `nexload-reasoning-design`, `nexload-reasoning-evaluation`, `nexload-reasoning-execution`. When the superpowers plugin is installed, its process skills own the workflow; see the coexistence section in each specialist.
