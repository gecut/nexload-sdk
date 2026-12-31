# @nexload-sdk/typescript-config

## 6.0.0

### Major Changes

- 0c0011f: Make the presets work on TypeScript 6 and give every path to the project that extends them.

  |                                        | Before                                                                                | After                                                          |
  | -------------------------------------- | ------------------------------------------------------------------------------------- | -------------------------------------------------------------- |
  | TypeScript                             | 5.x                                                                                   | 5.5 or later, tested with 5.9.3 and 6.0.3                      |
  | Node.js                                | not stated                                                                            | `>=22.12.0`                                                    |
  | `include`, `exclude`                   | relative to the preset, so they matched nothing in a project that did not set its own | relative to the project                                        |
  | `rootDir` in `node.json`, `react.json` | inferred from the files                                                               | `src` of the project                                           |
  | `outDir` in `node.json`, `react.json`  | relative to the preset                                                                | `dist` of the project                                          |
  | `next.json`                            | types of the build                                                                    | also the types that the dev server writes to `.next/dev/types` |

  What to do:

  - A project that extends `node.json` or `react.json` and includes files outside `src` gets TS6059 without its own `rootDir`:

    ```json
    {
      "extends": "@nexload-sdk/typescript-config/node.json",
      "include": ["src", "test"],
      "compilerOptions": { "noEmit": true, "rootDir": "." }
    }
    ```

  - TypeScript 6 loads no `@types` package on its own. With `base.json`, `react.json` or `vite.json`, set `"types": ["node"]` where the code uses `process` or `node:fs`. `node.json` sets it already.
  - `base.json` sets no path. Under TypeScript 6, a project that extends it and writes files sets its own `rootDir`.
  - Payload looks for `payload.config` upwards from `rootDir`. When it finds none, `payload generate:types` does not end, and a development boot of Payload starts that command. In a test that boots Payload without a config file, set `typescript: { autoGenerate: false }` in the Payload config.

## 4.0.1

### Patch Changes

- 3dd0f8c: Rebuild HealthCheck Package

## 4.0.0

### Major Changes

- 8e2ccd3: rebuild all with ai

## 3.0.2

### Patch Changes

- 375efd2: update deps and rebuild

## 3.0.1

### Patch Changes

- 45f667b: rebuild bundler

## 3.0.0

### Major Changes

- a3a7a72: update

## 2.0.2

### Patch Changes

- acb2fb3: reinit

## 2.0.1

### Patch Changes

- 43e467a: reinit

## 2.0.0

### Major Changes

- ca080ba: reinit

## 1.1.1

### Patch Changes

- 8c0d1d9: reinit

## 1.1.0

### Minor Changes

- 1bad29a: fix

## 1.0.3

### Patch Changes

- 5ce3078: rever

## 1.0.2

### Patch Changes

- 6e277a1: description

## 1.0.1

### Patch Changes

- 38a5f46: files fixed

## 1.0.0

### Major Changes

- 8093666: initial first verison
