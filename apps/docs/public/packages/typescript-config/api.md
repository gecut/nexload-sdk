# typescript-config — Configuration reference

Exported configuration entries for @nexload-sdk/typescript-config.

**Topic:** api
**Package:** `@nexload-sdk/typescript-config` v5.9.3
**Canonical page:** https://gecut.github.io/nexload-sdk/packages/typescript-config/api/
## Requirements

| Package or runtime | Supported range |
| --- | --- |
| Node.js | `>=22.12.0` |
| `typescript` | 5.5 or later |

## Public entries

* `./base.json`
* `./node.json`
* `./react.json`
* `./next.json`
* `./vite.json`

## Usage

Set extends to the package name followed by a preset subpath, for example @nexload-sdk/typescript-config/next.json. The paths of a preset belong to the project that extends it. See [Paths and TypeScript 6](../guides/#paths-and-typescript-6).

[Package manifest](https://github.com/gecut/nexload-sdk/blob/main/tools/typescript-config/package.json).
