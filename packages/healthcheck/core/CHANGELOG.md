# @nexload-sdk/healthcheck

## 5.1.0

### Minor Changes

- Minor release of all published packages: ship the bundled agent skills and the nexload way doctrine.

### Patch Changes

- 20a52f0: Ship the agent skills that document each package inside its published tarball, under `skills/<skill-name>/SKILL.md`, so the skill always matches the installed version. The README of each package lists its skills.

## 5.0.0

### Major Changes

- a924230: Release a new major across the healthcheck family. `@nexload-sdk/healthcheck` re-exports `core/types` with `export type *`, so its types can no longer be imported as values; imports were reordered for the modernized ESLint config. No runtime behavior changes.

## 4.1.0

### Minor Changes

- df4443b: republish

## 4.0.1

### Patch Changes

- ad1d0c5: Harden public health report redaction, honor timeout degradation policy, fail closed on invalid Next.js route protection, and emit optional Prometheus HELP descriptions.

## 4.0.0

### Major Changes

- 3dd0f8c: Rebuild HealthCheck Package

## 3.0.0

### Major Changes

- 8e2ccd3: rebuild all with ai

### Patch Changes

- Updated dependencies [8e2ccd3]
  - @nexload-sdk/logger@4.0.0
  - @nexload-sdk/env@3.0.0

## 2.1.5

### Patch Changes

- d50bedc: .
- Updated dependencies [d50bedc]
  - @nexload-sdk/logger@3.1.3
  - @nexload-sdk/env@2.2.3

## 2.1.4

### Patch Changes

- 375efd2: update deps and rebuild
- Updated dependencies [375efd2]
  - @nexload-sdk/logger@3.1.2
  - @nexload-sdk/env@2.2.2

## 2.1.3

### Patch Changes

- 45f667b: rebuild bundler
- Updated dependencies [45f667b]
  - @nexload-sdk/env@2.2.1
  - @nexload-sdk/logger@3.1.1

## 2.1.2

### Patch Changes

- 4cd35f4: update deps

## 2.1.1

### Patch Changes

- Updated dependencies [bb50397]
  - @nexload-sdk/logger@3.0.0
  - @nexload-sdk/env@2.1.2

## 2.1.0

### Minor Changes

- a3a7a72: update

### Patch Changes

- Updated dependencies [a3a7a72]
  - @nexload-sdk/env@2.1.0
  - @nexload-sdk/logger@2.2.0

## 2.0.3

### Patch Changes

- acb2fb3: reinit
- Updated dependencies [acb2fb3]
  - @nexload-sdk/logger@2.1.3
  - @nexload-sdk/env@2.0.3

## 2.0.2

### Patch Changes

- 5950342: update
- Updated dependencies [5950342]
  - @nexload-sdk/logger@2.1.1
  - @nexload-sdk/env@2.0.2

## 2.0.1

### Patch Changes

- 43e467a: reinit
- Updated dependencies [43e467a]
  - @nexload-sdk/env@2.0.1
  - @nexload-sdk/logger@2.0.1

## 2.0.0

### Major Changes

- ca080ba: reinit

### Patch Changes

- Updated dependencies [ca080ba]
  - @nexload-sdk/env@2.0.0
  - @nexload-sdk/logger@2.0.0

## 1.0.2

### Patch Changes

- 8c0d1d9: reinit
- Updated dependencies [8c0d1d9]
  - @nexload-sdk/env@1.0.4
  - @nexload-sdk/logger@1.0.5

## 1.0.1

### Patch Changes

- 5ce3078: rever
- Updated dependencies [5ce3078]
  - @nexload-sdk/env@1.0.3
  - @nexload-sdk/logger@1.0.4

## 1.0.0

### Major Changes

- 6ca08fc: init
