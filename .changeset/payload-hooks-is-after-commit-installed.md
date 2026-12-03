---
"@nexload-sdk/payload-hooks": minor
---

Add `isAfterCommitInstalled(payload)`, which returns `true` once `afterCommitPlugin()` ran `onInit` for that Payload instance, so other packages can opt into commit-exact behaviour without calling `runAfterCommit` and catching its error.
