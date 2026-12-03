---
"@nexload-sdk/logger": patch
---

Share logger configuration across every copy of the package in one process, so `configureLogger()` also applies to the CJS build and to separate server bundles.
