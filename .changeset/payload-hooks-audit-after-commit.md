---
"@nexload-sdk/payload-hooks": patch
---

`auditPlugin` now writes change and delete audit entries after the transaction commits when `afterCommitPlugin()` is installed, so a rolled back write no longer leaves an audit entry.
