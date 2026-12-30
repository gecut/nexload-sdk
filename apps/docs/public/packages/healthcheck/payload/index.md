# Overview & Quick Start

Verify Payload CMS database connectivity, collection accessibility, and initialization state.

**Topic:** overview
**Package:** `@nexload-sdk/healthcheck-payload` v3.1.0
**Canonical page:** https://gecut.github.io/nexload-sdk/packages/healthcheck/payload/
**Package:** `@nexload-sdk/healthcheck-payload`

**Workspace version:** `3.1.0`

Payload CMS health checks for @nexload-sdk/healthcheck.

[npm](https://www.npmjs.com/package/@nexload-sdk/healthcheck-payload) · [Source](https://github.com/gecut/nexload-sdk/tree/main/packages/healthcheck/payload)

`@nexload-sdk/healthcheck-payload` connects `@nexload-sdk/healthcheck` to Payload CMS 3 instance state, verifying database connectivity, adapter health, and collection availability.

***

## 10-Second Code Snippet

```ts
import { createHealthManager } from "@nexload-sdk/healthcheck";
import { payloadHealthCheck } from "@nexload-sdk/healthcheck-payload";
import config from "@payload-config";
import { getPayload } from "payload";

const payload = await getPayload({ config });

export const health = createHealthManager({
  service: { name: "payload-cms" },
  checks: [
    payloadHealthCheck(payload, {
      collection: "users",
      expectedMinDocuments: 1,
    }),
  ],
});
```

***

## What You Get

* **Database Connectivity Verification**: Executes lightweight count queries via Payload Local API to confirm database accessibility.
* **Boot Readiness Check**: Guarantees that Payload has finished compiling collections, globals, and plugins before Kubernetes directs traffic.
* **Zero Raw SQL/Mongo Dependency**: Interacts solely through the authoritative Payload Local API.

***

## Installation & Requirements

```bash
pnpm add @nexload-sdk/healthcheck-payload @nexload-sdk/healthcheck payload
```

Requires Payload CMS `>=3.95.0 <4.0.0` and Node.js `^22.23.5 || ^24.22.3 || >=26.13.1`.

***

## Next Steps

* Explore [Production Guides & Queries](./guides/) for collection verification, timeout tuning, and troubleshooting.
* Check the [API Reference & Signatures](./api/) for check configuration options.

## Next steps

[Optimization](./optimization/)

[Agent usage](./agents/)
