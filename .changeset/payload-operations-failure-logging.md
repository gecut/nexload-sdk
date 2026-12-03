---
"@nexload-sdk/payload-operations": patch
---

Operations that end in a `500 INTERNAL_SERVER_ERROR` response (throwing handler, throwing access function, or output that fails its schema) are now logged through `req.payload.logger` with event `payload_operations.operation.failed`. The response is unchanged.
