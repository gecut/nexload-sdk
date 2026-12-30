# @nexload-sdk/healthcheck-payload

**Payload CMS readiness health check for `@nexload-sdk/healthcheck`.**

[Documentation](https://gecut.github.io/nexload-sdk/packages/healthcheck/payload/) · [API reference](https://gecut.github.io/nexload-sdk/packages/healthcheck/payload/api/)

[![npm version](https://img.shields.io/npm/v/@nexload-sdk/healthcheck-payload)](https://www.npmjs.com/package/@nexload-sdk/healthcheck-payload)
![License: MIT](https://img.shields.io/badge/license-MIT-blue.svg)
![Module: ESM](https://img.shields.io/badge/module-ESM-green.svg)
![Runtime: Node | Payload 3](https://img.shields.io/badge/runtime-Node%20%7C%20Payload%203-lightgrey.svg)

## Table of contents

- [Overview](#overview)
- [Philosophy](#philosophy)
- [Install](#install)
- [Quick start](#quick-start)
- [Usage](#usage)
- [API](#api)
- [Configuration](#configuration)
- [Runtime and compatibility](#runtime-and-compatibility)
- [Caveats](#caveats)
- [Related packages](#related-packages)
- [Agent skills](#agent-skills)
- [License](#license)

## Overview

`@nexload-sdk/healthcheck-payload` provides `payloadHealthCheck(payload, options)` to verify that Payload CMS and its underlying database can execute a controlled Local API `payload.find()` query. It solves silent database/CMS initialization failures without importing `payload` into `@nexload-sdk/healthcheck` core. It is for Payload 3 services exposing readiness or diagnostics probes.

What it is not:

- Not a database migration or schema validation check.
- Not a liveness probe; database failures should fail readiness, not restart the process.

## Philosophy

- **Controlled minimal query:** Defaults to `limit: 1`, `depth: 0`, and `scopes: ["readiness"]` so readiness checks stay fast and predictable. Without `expectedMinDocuments` the query also counts nothing (`pagination: false`).
- **Structural `Payload` typing:** Accepts any `Pick<Payload, "find">` instance without forcing a hard runtime dependency on `payload`.

## Install

```bash
pnpm add @nexload-sdk/healthcheck @nexload-sdk/healthcheck-payload payload
# or
npm install @nexload-sdk/healthcheck @nexload-sdk/healthcheck-payload payload
```

| Package | Range | Required / Optional |
| --- | --- | --- |
| `payload` | `>=3.95.0 <4.0.0` | Optional peer, used only for types; your app supplies an initialized Payload instance |

## Quick start

```ts
import { createHealthManager } from "@nexload-sdk/healthcheck";
import { payloadHealthCheck } from "@nexload-sdk/healthcheck-payload";
import { getPayload } from "payload";
import config from "@payload-config";

const payload = await getPayload({ config });

export const health = createHealthManager({
  service: { name: "cms" },
  checks: [
    payloadHealthCheck(payload, {
      collection: "users",
      limit: 1,
      depth: 0,
    }),
  ],
});
```

## Usage

### Two checks in one manager

Names are unique, so give each check its own:

```ts
import { payloadHealthCheck } from "@nexload-sdk/healthcheck-payload";

const checks = [
  payloadHealthCheck(payload, { collection: "users" }),
  payloadHealthCheck(payload, {
    name: "payload.settings",
    collection: "settings",
    critical: false,
  }),
];
```

### Enforcing minimum document count

Use `expectedMinDocuments` only when an empty collection indicates an operationally unhealthy state (for example, unseeded required configuration):

```ts
import { payloadHealthCheck } from "@nexload-sdk/healthcheck-payload";

const seededCheck = payloadHealthCheck(payload, {
  collection: "settings",
  limit: 1,
  expectedMinDocuments: 1,
  timeoutMs: 2000,
});
```

This query counts the documents that match `where`, so keep the collection small.

## API

### Root entry (`@nexload-sdk/healthcheck-payload`)

| Export | Kind | Summary |
| --- | --- | --- |
| `payloadHealthCheck` | `function` | Creates a `HealthCheckDefinition` running `payload.find()` |
| `PayloadHealthCheckOptions` | `interface` | Options for `payloadHealthCheck` |

## Configuration

| Option | Type | Default | Description |
| --- | --- | --- | --- |
| `collection` | `string` | Required | Collection slug to query |
| `name` | `string` | `"payload"` | Name of the check |
| `critical` | `boolean \| Partial<Record<HealthScope, boolean>>` | `{ readiness: true, diagnostics: false }` | Whether a failure makes the report `unhealthy` |
| `limit` | `number` | `1` | Max documents requested in `payload.find()` |
| `depth` | `number` | `0` | Relationship population depth |
| `where` | `Record<string, unknown>` | `undefined` | Optional Payload `where` filter |
| `expectedMinDocuments` | `number` | `undefined` | Minimum `totalDocs` required to report `"ok"`. Without it the metric `totalDocs` is `null` |
| `timeoutMs` | `number` | Manager default | Per-check timeout override |
| `scopes` | `readonly HealthScope[]` | `["readiness"]` | Scopes where the check runs |

## Runtime and compatibility

- **Module format:** ESM only. `require()` also loads it on the supported Node versions.
- **Node.js:** `^22.23.5 || ^24.22.3 || >=26.13.1`.
- **Runtime:** Node.js / Payload `>=3.95.0 <4.0.0`.

## Caveats

> [!WARNING]
> Always target a small, deterministic collection with `depth: 0` and a narrow `where` clause. Heavy queries on readiness endpoints can overload the database under frequent Kubernetes polling.

> [!NOTE]
> Failures emit `HEALTH_ERROR_CODES.PAYLOAD_QUERY_FAILED`. A query that is too slow gives `CHECK_TIMEOUT`, and it goes on in the database: `payload.find()` takes no signal. Set `connectionTimeoutMillis` and `statement_timeout` in the pool options of your database adapter.

## Related packages

- [healthcheck](../core/README.md) — Core `HealthManager` and `HEALTH_ERROR_CODES`
- [healthcheck-node](../node/README.md) — Node.js runtime and TCP/DNS probes

## Agent skills

This package ships agent skills that match its version. After install they are at `node_modules/@nexload-sdk/healthcheck-payload/skills/`:

- `healthcheck-payload` — `skills/healthcheck-payload/SKILL.md`

Point your coding agent at them from `AGENTS.md`, or install from the repository with `npx skills add gecut/nexload-sdk --skill <name>`.

## License

MIT
