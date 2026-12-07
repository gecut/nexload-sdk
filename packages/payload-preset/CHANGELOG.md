# @nexload-sdk/payload-preset

## 1.2.0

### Minor Changes

- Minor release of all published packages: ship the bundled agent skills and the nexload way doctrine.

### Patch Changes

- 20a52f0: Ship the agent skills that document each package inside its published tarball, under `skills/<skill-name>/SKILL.md`, so the skill always matches the installed version. The README of each package lists its skills.
- Updated dependencies
- Updated dependencies [20a52f0]
  - @nexload-sdk/logger@5.1.0
  - @nexload-sdk/payload-fields@4.2.0
  - @nexload-sdk/payload-hooks@3.2.0
  - @nexload-sdk/persian@1.2.0

## 1.1.0

### Minor Changes

- cf6a925: `nexloadPreset()` now installs `afterCommitPlugin()` by default, so revalidation batches are sent exactly on commit and audit entries are written after commit. Pass `afterCommit: false` to opt out. The package now declares `@payloadcms/ui`, `react` and `react-dom` as peer dependencies, which `payloadFieldsPlugin` already needed.

  With the default preset, audit entries for document changes and deletes are now written after the transaction commits, so they appear after the operation's other log lines. An entry is not written if the process stops between the commit and the callback. Pass `afterCommit: false` to restore immediate writes.

### Patch Changes

- 92e8c29: Add license metadata (MIT) and repository info to the packages that lacked it. Healthcheck adapters now accept compatible core versions through a caret range instead of an exact pin.
- Updated dependencies [9349709]
- Updated dependencies [92e8c29]
- Updated dependencies [19bc082]
- Updated dependencies [58274e5]
- Updated dependencies [4eae452]
- Updated dependencies [e3aa140]
- Updated dependencies [19bc082]
  - @nexload-sdk/logger@5.0.1
  - @nexload-sdk/payload-fields@4.1.0
  - @nexload-sdk/payload-hooks@3.1.0
  - @nexload-sdk/persian@1.1.0

## 1.0.0

### Major Changes

- 632d5ef: Add Persian Payload defaults, the logger bridge, and the composed preset.

### Patch Changes

- Updated dependencies [47587b0]
- Updated dependencies [2ca2919]
- Updated dependencies [0bc8bcd]
- Updated dependencies [0bc8bcd]
- Updated dependencies [6875785]
- Updated dependencies [a8cae4a]
- Updated dependencies [caf9e51]
- Updated dependencies [33a918a]
- Updated dependencies [f4c1346]
  - @nexload-sdk/logger@5.0.0
  - @nexload-sdk/payload-hooks@3.0.0
  - @nexload-sdk/payload-fields@4.0.0
  - @nexload-sdk/persian@1.0.0
