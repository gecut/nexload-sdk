# Overview & Quick Start

Verify Payload CMS database connectivity, collection accessibility, and initialization state.

**Topic:** overview
**Package:** `@nexload-sdk/healthcheck-payload` v4.0.0
**Canonical page:** https://gecut.github.io/nexload-sdk/packages/healthcheck/payload/
**Package:** `@nexload-sdk/healthcheck-payload`

**Workspace version:** `4.0.0`

Payload CMS health checks for @nexload-sdk/healthcheck.

[npm](https://www.npmjs.com/package/@nexload-sdk/healthcheck-payload) · [Source](https://github.com/gecut/nexload-sdk/tree/main/packages/healthcheck/payload)

`@nexload-sdk/healthcheck-payload` connects `@nexload-sdk/healthcheck` to Payload CMS 3: a small query shows that Payload is initialized and its database answers.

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
    }),
  ],
});
```

***

## What You Get

* **Database Connectivity Verification**: Reads one document through the Payload Local API to confirm that the database answers. It counts nothing unless you set `expectedMinDocuments`.
* **Readiness by Default**: A failed query fails readiness, so the instance gets no traffic, and leaves liveness alone.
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
