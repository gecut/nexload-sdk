---
"@nexload-sdk/payload-revalidate": minor
---

When `afterCommitPlugin()` from `@nexload-sdk/payload-hooks` is installed, batches are sent exactly on transaction commit, never after a rollback, and the 5-second transaction wait cap no longer applies. Without the plugin, the existing polling behaviour is unchanged.
