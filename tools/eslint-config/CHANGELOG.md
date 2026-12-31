# @nexload-sdk/eslint-config

## 10.0.0

### Major Changes

- 0c0011f: Move to ESLint 10, and replace `eslint-plugin-react`, which does not support it.

  |              | Before                                    | After                                              |
  | ------------ | ----------------------------------------- | -------------------------------------------------- |
  | `eslint`     | `^9.39.2`                                 | `^10.4.0`                                          |
  | Node.js      | not stated                                | `^22.13.0 \|\| >=24`                               |
  | `no-console` | allows `console.warn` and `console.error` | reports every console call                         |
  | React rules  | `react/*`                                 | `@eslint-react/*`, `nexload-jsx/*`, `@stylistic/*` |

  Rename the rules in overrides and disable comments. ESLint reports a disable comment that still names a `react/*` rule as an error, and refuses a configuration that turns one on.

  | Before                                                                                              | After                                                                                                                                                              |
  | --------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
  | `react/jsx-key`                                                                                     | `@eslint-react/no-missing-key`                                                                                                                                     |
  | `react/no-direct-mutation-state`                                                                    | `@eslint-react/no-direct-mutation-state`                                                                                                                           |
  | `react/no-unstable-nested-components`                                                               | `@eslint-react/no-nested-component-definitions`                                                                                                                    |
  | `react/no-children-prop`                                                                            | `@eslint-react/jsx-no-children-prop`                                                                                                                               |
  | `react/jsx-no-useless-fragment`                                                                     | `@eslint-react/jsx-no-useless-fragment`                                                                                                                            |
  | `react/no-danger-with-children`                                                                     | `@eslint-react/dom-no-dangerously-set-innerhtml-with-children`                                                                                                     |
  | `react/no-find-dom-node`                                                                            | `@eslint-react/dom-no-find-dom-node`                                                                                                                               |
  | `react/no-render-return-value`                                                                      | `@eslint-react/dom-no-render-return-value`                                                                                                                         |
  | `react/no-unknown-property`                                                                         | `@eslint-react/dom-no-unknown-property`                                                                                                                            |
  | `react/no-deprecated`                                                                               | `@eslint-react/dom-no-render`, `dom-no-hydrate`, `dom-no-use-form-state`, `no-component-will-mount`, `no-component-will-receive-props`, `no-component-will-update` |
  | `react/jsx-no-duplicate-props`                                                                      | `nexload-jsx/no-duplicate-props`                                                                                                                                   |
  | `react/no-string-refs`                                                                              | `nexload-jsx/no-string-refs`                                                                                                                                       |
  | `react/self-closing-comp`                                                                           | `@stylistic/jsx-self-closing-comp`                                                                                                                                 |
  | `react/jsx-no-undef`, `react/jsx-uses-vars`                                                         | `no-undef` and `no-unused-vars` of ESLint, which reads JSX names itself                                                                                            |
  | `react/no-is-mounted`, `react/no-unescaped-entities`                                                | dropped, no replacement                                                                                                                                            |
  | `react/no-deprecated` for `ReactDOM.unmountComponentAtNode` and `ReactDOMServer.renderToNodeStream` | dropped; the types of React 19 have neither, so TypeScript reports them                                                                                            |

  More code can fail:

  - `nexload-jsx/no-string-refs` also reports a template string as `ref`. The old rule did that only with an option.
  - The recommended rules of ESLint 10 add `no-unassigned-vars`, `no-useless-assignment` and `preserve-caught-error`.
  - ESLint 10 looks for `eslint.config.*` from the folder of each file, not from the current folder.

  Fixed in the factory: `node: true` now adds the globals of Node.js next to `react`, `next` and `payload` too, and `files` limits the presets and `rules` to a part of the project. Before, both options did nothing in these cases. If you set `files`, check that it covers everything you want to lint. `nodeGlobalsConfig` is exported for configs that you compose yourself.

  `unicorn/prefer-default-parameters` is off. Its new version also reports values that can be `null`, which a default parameter does not replace.

  `@typescript-eslint/no-floating-promises` accepts `test()`, `it()`, `describe()` and `suite()` of `node:test`, so an override for test files can go.

  `nexload-doctrine verify` checks a changed file with a non-ASCII name, and a file that is deleted but not committed no longer hides the findings in the other files.

  The package no longer ships declaration maps, which pointed to sources that are not in the package.

## 9.40.0

### Minor Changes

- Minor release of all published packages: ship the bundled agent skills and the nexload way doctrine.
- 6e07500: Add the nexload way doctrine: an opt-in `./doctrine` export with the rule manifest and ESLint rules, the `nexload-doctrine` CLI, and the `nexload-way` agent skill. The skill ships in the package `skills/` folder (copied at pack time) with generated role and rule references and a bundled CLI copy.

## 9.39.3

### Patch Changes

- Ignore `.enola/` output instead of `graphify-out/` in the base config.

## 4.0.1

### Patch Changes

- 3dd0f8c: Rebuild HealthCheck Package

## 4.0.0

### Major Changes

- 8e2ccd3: rebuild all with ai

## 3.0.5

### Patch Changes

- d50bedc: .

## 3.0.4

### Patch Changes

- 375efd2: update deps and rebuild

## 3.0.3

### Patch Changes

- 45f667b: rebuild bundler

## 3.0.2

### Patch Changes

- 4cd35f4: update deps

## 3.0.1

### Patch Changes

- b48c35b: update deps

## 3.0.0

### Major Changes

- a3a7a72: update

## 2.1.3

### Patch Changes

- 44ae2f3: c

## 2.1.2

### Patch Changes

- 12bcdb7: fix next

## 2.1.1

### Patch Changes

- 0dafab7: fix next plugin

## 2.1.0

### Minor Changes

- 5b29b7f: fix

## 2.0.3

### Patch Changes

- acb2fb3: reinit

## 2.0.2

### Patch Changes

- 5950342: update

## 2.0.1

### Patch Changes

- 43e467a: reinit

## 2.0.0

### Major Changes

- ca080ba: reinit

## 1.2.1

### Patch Changes

- 8c0d1d9: reinit

## 1.2.0

### Minor Changes

- 1bad29a: fix

## 1.1.0

### Minor Changes

- ff74216: publish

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
