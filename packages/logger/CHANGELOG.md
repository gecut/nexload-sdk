# @nexload-sdk/logger

## 5.1.0

### Minor Changes

- Minor release of all published packages: ship the bundled agent skills and the nexload way doctrine.

### Patch Changes

- 20a52f0: Ship the agent skills that document each package inside its published tarball, under `skills/<skill-name>/SKILL.md`, so the skill always matches the installed version. The README of each package lists its skills.

## 5.0.1

### Patch Changes

- 9349709: Share logger configuration across every copy of the package in one process, so `configureLogger()` also applies to the CJS build and to separate server bundles.

## 5.0.0

### Major Changes

- 0bc8bcd: ### Migration
  - Log levels in output are now lowercase. `LOG_LEVEL` values are lowercase; uppercase values remain accepted.
  - `NexloadLogger`, renderers, and the `log-test` subpath have been removed.
  - Configure logging once with `configureLogger`.

### Minor Changes

- 47587b0: Add `getPayloadLoggerConfig()` to share SDK logging options and an explicit destination with Payload's own pino logger.

### Patch Changes

- 2ca2919: Export the `PayloadLoggerConfig` type returned by `getPayloadLoggerConfig()`.

## 4.1.0

### Minor Changes

- df4443b: republish

## 4.0.1

### Patch Changes

- 3dd0f8c: Rebuild HealthCheck Package

## 4.0.0

### Major Changes

- 8e2ccd3: rebuild all with ai

## 3.1.3

### Patch Changes

- d50bedc: .

## 3.1.2

### Patch Changes

- 375efd2: update deps and rebuild

## 3.1.1

### Patch Changes

- 45f667b: rebuild bundler

## 3.1.0

### Minor Changes

- 64ab8e1: update logger and env deps

### Patch Changes

- 0f4ac7d: remove extra tests

## 3.0.0

### Major Changes

- bb50397: remake without pino

## 2.5.0

### Minor Changes

- 04c5001: fix problems

### Patch Changes

- Updated dependencies [04c5001]
  - @nexload-sdk/env@2.1.1

## 2.4.0

### Minor Changes

- 47fe55a: init

## 2.3.0

### Minor Changes

- b48c35b: update deps

## 2.2.0

### Minor Changes

- a3a7a72: update

### Patch Changes

- Updated dependencies [a3a7a72]
  - @nexload-sdk/env@2.1.0

## 2.1.3

### Patch Changes

- acb2fb3: reinit
- Updated dependencies [acb2fb3]
  - @nexload-sdk/env@2.0.3

## 2.1.2

### Patch Changes

- 3998376: ci

  isfhguiudfgsdfs
  sdlofisldkjfn
  sdkjfnksdfjn

## 2.1.1

### Patch Changes

- 5950342: update
- Updated dependencies [5950342]
  - @nexload-sdk/env@2.0.2

## 2.1.0

### Minor Changes

- 4ad7e08: fix

## 2.0.1

### Patch Changes

- 43e467a: reinit
- Updated dependencies [43e467a]
  - @nexload-sdk/env@2.0.1

## 2.0.0

### Major Changes

- ca080ba: reinit

### Patch Changes

- Updated dependencies [ca080ba]
  - @nexload-sdk/env@2.0.0

## 1.0.5

### Patch Changes

- 8c0d1d9: reinit
- Updated dependencies [8c0d1d9]
  - @nexload-sdk/env@1.0.4

## 1.0.4

### Patch Changes

- 5ce3078: rever
- Updated dependencies [5ce3078]
  - @nexload-sdk/env@1.0.3

## 1.0.3

### Patch Changes

- 6e277a1: description
- Updated dependencies [6e277a1]
  - @nexload-sdk/env@1.0.2

## 1.0.2

### Patch Changes

- 38a5f46: files fixed
- Updated dependencies [38a5f46]
  - @nexload-sdk/env@1.0.1

## 1.0.1

### Patch Changes

- c96fe18: publish access

## 1.0.0

### Major Changes

- 8093666: initial first verison

### Patch Changes

- Updated dependencies [8093666]
  - @nexload-sdk/env@1.0.0
