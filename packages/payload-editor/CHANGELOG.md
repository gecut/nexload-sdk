# @nexload-sdk/payload-editor

## 2.1.0

### Minor Changes

- Minor release of all published packages: ship the bundled agent skills and the nexload way doctrine.

### Patch Changes

- 20a52f0: Ship the agent skills that document each package inside its published tarball, under `skills/<skill-name>/SKILL.md`, so the skill always matches the installed version. The README of each package lists its skills.

## 2.0.0

### Major Changes

- a924230: Release 2.0.0 together with the Payload suite majors (payload-fields 4, payload-schema 3, payload-hooks 3). No public API changes since 1.1.0: imports were reordered for the modernized ESLint config and the lint script no longer passes `--ext`.

## 1.1.0

### Minor Changes

- df4443b: republish

## 1.0.0

### Major Changes

- 8e98cc1: Add the stable semantic Payload Lexical editor configuration package with explicit presets, deterministic feature mapping, native extensions, validation, documentation, and agent skills.
