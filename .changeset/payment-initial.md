---
"@nexload-sdk/payment": minor
---

Add `@nexload-sdk/payment`, the payment engine: core contracts and pricing, a Payload plugin (invoices, attempts, verifications, refunds, tasks, events, card-to-card review), an API server with a reconcile and task worker, sealed provider credentials, an adapter contract suite (`./testing`) and a deterministic `mock` adapter.

Requires SQL database adapters (MongoDB is not supported) and `zod >=4.2.0 <5.0.0` (the admin panel uses `z.fromJSONSchema`). Real gateway adapters are not included yet.
