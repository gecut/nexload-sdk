# @nexload-sdk/healthcheck-next

## 3.2.0

### Minor Changes

- Minor release of all published packages: ship the bundled agent skills and the nexload way doctrine.

### Patch Changes

- 20a52f0: Ship the agent skills that document each package inside its published tarball, under `skills/<skill-name>/SKILL.md`, so the skill always matches the installed version. The README of each package lists its skills.
- Updated dependencies
- Updated dependencies [20a52f0]
  - @nexload-sdk/healthcheck@5.1.0
  - @nexload-sdk/healthcheck-prometheus@3.1.0

## 3.1.0

### Minor Changes

- bf4e442: IP and CIDR protection now takes the client address from the right end of the proxy header instead of the first entry, which a client could forge. Deployments behind two proxies (for example CDN then nginx) must set `trustedProxyHops: 2`; the default is `1`.

### Patch Changes

- 92e8c29: Add license metadata (MIT) and repository info to the packages that lacked it. Healthcheck adapters now accept compatible core versions through a caret range instead of an exact pin.
- Updated dependencies [92e8c29]
  - @nexload-sdk/healthcheck-prometheus@3.0.1
  - @nexload-sdk/healthcheck@5.0.0

## 3.0.0

### Major Changes

- a924230: Release a new major across the healthcheck family. `@nexload-sdk/healthcheck` re-exports `core/types` with `export type *`, so its types can no longer be imported as values; imports were reordered for the modernized ESLint config. No runtime behavior changes.

### Patch Changes

- Updated dependencies [a924230]
  - @nexload-sdk/healthcheck@5.0.0
  - @nexload-sdk/healthcheck-prometheus@3.0.0

## 2.1.0

### Minor Changes

- df4443b: republish

### Patch Changes

- Updated dependencies [df4443b]
  - @nexload-sdk/healthcheck@4.1.0
  - @nexload-sdk/healthcheck-prometheus@2.1.0

## 2.0.1

### Patch Changes

- ad1d0c5: Harden public health report redaction, honor timeout degradation policy, fail closed on invalid Next.js route protection, and emit optional Prometheus HELP descriptions.
- Updated dependencies [ad1d0c5]
  - @nexload-sdk/healthcheck@4.0.1
  - @nexload-sdk/healthcheck-prometheus@2.0.1

## 2.0.0

### Major Changes

- 3dd0f8c: Rebuild HealthCheck Package

### Patch Changes

- Updated dependencies [3dd0f8c]
  - @nexload-sdk/healthcheck@4.0.0
  - @nexload-sdk/healthcheck-prometheus@2.0.0
