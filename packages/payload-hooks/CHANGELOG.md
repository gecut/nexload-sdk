# @nexload-sdk/payload-hooks

## 3.2.0

### Minor Changes

- Minor release of all published packages: ship the bundled agent skills and the nexload way doctrine.

### Patch Changes

- 20a52f0: Ship the agent skills that document each package inside its published tarball, under `skills/<skill-name>/SKILL.md`, so the skill always matches the installed version. The README of each package lists its skills.
- Updated dependencies
- Updated dependencies [20a52f0]
  - @nexload-sdk/logger@5.1.0

## 3.1.0

### Minor Changes

- 58274e5: Add `afterCommitPlugin()` and `runAfterCommit(req, key, fn)` to run side effects only after the Payload transaction commits.
- e3aa140: Add `isAfterCommitInstalled(payload)`, which returns `true` once `afterCommitPlugin()` ran `onInit` for that Payload instance, so other packages can opt into commit-exact behaviour without calling `runAfterCommit` and catching its error.

### Patch Changes

- 92e8c29: Add license metadata (MIT) and repository info to the packages that lacked it. Healthcheck adapters now accept compatible core versions through a caret range instead of an exact pin.
- 4eae452: `auditPlugin` now writes change and delete audit entries after the transaction commits when `afterCommitPlugin()` is installed, so a rolled back write no longer leaves an audit entry.
- Updated dependencies [9349709]
  - @nexload-sdk/logger@5.0.1

## 3.0.0

### Major Changes

- 33a918a: Add auditPlugin and deprecate logOperation. Payload is now a peer dependency requiring >=3.85.0 <4.0.0.

### Patch Changes

- 0bc8bcd: Update the logger dependency for v5.
- Updated dependencies [47587b0]
- Updated dependencies [2ca2919]
- Updated dependencies [0bc8bcd]
  - @nexload-sdk/logger@5.0.0

## 2.1.0

### Minor Changes

- df4443b: republish

### Patch Changes

- Updated dependencies [df4443b]
  - @nexload-sdk/logger@4.1.0

## 2.0.1

### Patch Changes

- 3dd0f8c: Rebuild HealthCheck Package
- Updated dependencies [3dd0f8c]
  - @nexload-sdk/logger@4.0.1

## 2.0.0

### Major Changes

- 8e2ccd3: rebuild all with ai

### Patch Changes

- Updated dependencies [8e2ccd3]
  - @nexload-sdk/logger@4.0.0

## 1.0.6

### Patch Changes

- d50bedc: .
- Updated dependencies [d50bedc]
  - @nexload-sdk/logger@3.1.3

## 1.0.5

### Patch Changes

- 375efd2: update deps and rebuild
- Updated dependencies [375efd2]
  - @nexload-sdk/logger@3.1.2

## 1.0.4

### Patch Changes

- 45f667b: rebuild bundler
- Updated dependencies [45f667b]
  - @nexload-sdk/logger@3.1.1

## 1.0.3

### Patch Changes

- 4cd35f4: update deps

## 1.0.2

### Patch Changes

- Updated dependencies [bb50397]
  - @nexload-sdk/logger@3.0.0

## 1.0.1

### Patch Changes

- 6291322: exports

## 1.0.0

### Major Changes

- a3a7a72: update

### Patch Changes

- Updated dependencies [a3a7a72]
  - @nexload-sdk/logger@2.2.0
