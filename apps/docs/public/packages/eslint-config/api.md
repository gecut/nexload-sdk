# eslint-config — Configuration reference

Exported configuration entries for @nexload-sdk/eslint-config.

**Topic:** api
**Package:** `@nexload-sdk/eslint-config` v9.40.0
**Canonical page:** https://gecut.github.io/nexload-sdk/packages/eslint-config/api/
## Requirements

| Package or runtime | Supported range |
| --- | --- |
| Node.js | `^22.13.0 \|\| >=24` |
| `eslint` | `^10.4.0` |
| `typescript` | 6.0 or earlier |

## Public entries

* `.`
* `./base`
* `./base.js`
* `./node`
* `./node.js`
* `./react`
* `./react.js`
* `./nextjs`
* `./nextjs.js`
* `./payload`
* `./payload.js`
* `./doctrine`
* `./*`
* `./*.js`

## Usage

Use the default nexloadConfig factory with the options `react`, `next`, `payload`, `node`, `doctrine`, `files`, `ignores` and `rules`, or compose named presets for base, node, react, nextjs and payload. `nodeGlobalsConfig` holds only the globals of Node.js. The .js aliases resolve through the package export map.

[Package manifest](https://github.com/gecut/nexload-sdk/blob/main/tools/eslint-config/package.json).
