# @nexload-sdk/payload-revalidate

## 1.1.0

### Minor Changes

- Minor release of all published packages: ship the bundled agent skills and the nexload way doctrine.

### Patch Changes

- 20a52f0: Ship the agent skills that document each package inside its published tarball, under `skills/<skill-name>/SKILL.md`, so the skill always matches the installed version. The README of each package lists its skills.
- Updated dependencies
- Updated dependencies [20a52f0]
  - @nexload-sdk/logger@5.1.0
  - @nexload-sdk/payload-hooks@3.2.0

## 1.0.0

### Major Changes

- First stable release (1.0.0).

### Minor Changes

- e3aa140: When `afterCommitPlugin()` from `@nexload-sdk/payload-hooks` is installed, batches are sent exactly on transaction commit, never after a rollback, and the 5-second transaction wait cap no longer applies. Without the plugin, the existing polling behaviour is unchanged.
- 6bb43d6: Initial release: per-transaction Payload CMS cache revalidation hooks and Next.js App Router receiver.

### Patch Changes

- 92e8c29: Add license metadata (MIT) and repository info to the packages that lacked it. Healthcheck adapters now accept compatible core versions through a caret range instead of an exact pin.
- Updated dependencies [9349709]
- Updated dependencies [92e8c29]
- Updated dependencies [58274e5]
- Updated dependencies [4eae452]
- Updated dependencies [e3aa140]
  - @nexload-sdk/logger@5.0.1
  - @nexload-sdk/payload-hooks@3.1.0
