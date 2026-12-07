# @nexload-sdk/seo

## 1.1.0

### Minor Changes

- Minor release of all published packages: ship the bundled agent skills and the nexload way doctrine.

### Patch Changes

- 20a52f0: Ship the agent skills that document each package inside its published tarball, under `skills/<skill-name>/SKILL.md`, so the skill always matches the installed version. The README of each package lists its skills.
- Updated dependencies
- Updated dependencies [20a52f0]
  - @nexload-sdk/logger@5.1.0
  - @nexload-sdk/persian@1.2.0

## 1.0.0

### Major Changes

- First stable release (1.0.0).

### Minor Changes

- 71db74b: Add `@nexload-sdk/seo`: portable SEO contracts, Next.js metadata, JSON-LD, sitemap and robots, and a Payload plugin with settings, public dates and automatic redirects.

### Patch Changes

- 92e8c29: Add license metadata (MIT) and repository info to the packages that lacked it. Healthcheck adapters now accept compatible core versions through a caret range instead of an exact pin.
- Updated dependencies [9349709]
- Updated dependencies [19bc082]
  - @nexload-sdk/logger@5.0.1
  - @nexload-sdk/persian@1.1.0
