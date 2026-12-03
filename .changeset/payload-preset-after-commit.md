---
"@nexload-sdk/payload-preset": minor
---

`nexloadPreset()` now installs `afterCommitPlugin()` by default, so revalidation batches are sent exactly on commit and audit entries are written after commit. Pass `afterCommit: false` to opt out. The package now declares `@payloadcms/ui`, `react` and `react-dom` as peer dependencies, which `payloadFieldsPlugin` already needed.

With the default preset, audit entries for document changes and deletes are now written after the transaction commits, so they appear after the operation's other log lines. An entry is not written if the process stops between the commit and the callback. Pass `afterCommit: false` to restore immediate writes.
