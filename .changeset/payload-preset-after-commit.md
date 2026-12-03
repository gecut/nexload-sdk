---
"@nexload-sdk/payload-preset": minor
---

`nexloadPreset()` now installs `afterCommitPlugin()` by default, so revalidation batches are sent exactly on commit and audit entries are written after commit. Pass `afterCommit: false` to opt out. The package now declares `@payloadcms/ui`, `react` and `react-dom` as peer dependencies, which `payloadFieldsPlugin` already needed.
