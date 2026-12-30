---
"@nexload-sdk/eslint-config": major
---

Move to ESLint 10, and replace `eslint-plugin-react`, which does not support it.

| | Before | After |
| --- | --- | --- |
| `eslint` | `^9.39.2` | `^10.4.0` |
| Node.js | not stated | `^22.13.0 \|\| >=24` |
| `no-console` | allows `console.warn` and `console.error` | reports every console call |
| React rules | `react/*` | `@eslint-react/*`, `nexload-jsx/*`, `@stylistic/*` |

Rename the rules in overrides and disable comments. ESLint reports a disable comment that still names a `react/*` rule as an error, and refuses a configuration that turns one on.

| Before | After |
| --- | --- |
| `react/jsx-key` | `@eslint-react/no-missing-key` |
| `react/no-direct-mutation-state` | `@eslint-react/no-direct-mutation-state` |
| `react/no-unstable-nested-components` | `@eslint-react/no-nested-component-definitions` |
| `react/no-children-prop` | `@eslint-react/jsx-no-children-prop` |
| `react/jsx-no-useless-fragment` | `@eslint-react/jsx-no-useless-fragment` |
| `react/no-danger-with-children` | `@eslint-react/dom-no-dangerously-set-innerhtml-with-children` |
| `react/no-find-dom-node` | `@eslint-react/dom-no-find-dom-node` |
| `react/no-render-return-value` | `@eslint-react/dom-no-render-return-value` |
| `react/no-unknown-property` | `@eslint-react/dom-no-unknown-property` |
| `react/no-deprecated` | `@eslint-react/dom-no-render`, `dom-no-hydrate`, `dom-no-use-form-state`, `no-component-will-mount`, `no-component-will-receive-props`, `no-component-will-update` |
| `react/jsx-no-duplicate-props` | `nexload-jsx/no-duplicate-props` |
| `react/no-string-refs` | `nexload-jsx/no-string-refs` |
| `react/self-closing-comp` | `@stylistic/jsx-self-closing-comp` |
| `react/jsx-no-undef`, `react/jsx-uses-vars` | `no-undef` and `no-unused-vars` of ESLint, which reads JSX names itself |
| `react/no-is-mounted`, `react/no-unescaped-entities` | dropped, no replacement |
| `react/no-deprecated` for `ReactDOM.unmountComponentAtNode` and `ReactDOMServer.renderToNodeStream` | dropped; the types of React 19 have neither, so TypeScript reports them |

More code can fail:

- `nexload-jsx/no-string-refs` also reports a template string as `ref`. The old rule did that only with an option.
- The recommended rules of ESLint 10 add `no-unassigned-vars`, `no-useless-assignment` and `preserve-caught-error`.
- ESLint 10 looks for `eslint.config.*` from the folder of each file, not from the current folder.

Fixed in the factory: `node: true` now adds the globals of Node.js next to `react`, `next` and `payload` too, and `files` limits the presets and `rules` to a part of the project. Before, both options did nothing in these cases. If you set `files`, check that it covers everything you want to lint. `nodeGlobalsConfig` is exported for configs that you compose yourself.

`unicorn/prefer-default-parameters` is off. Its new version also reports values that can be `null`, which a default parameter does not replace.

`@typescript-eslint/no-floating-promises` accepts `test()`, `it()`, `describe()` and `suite()` of `node:test`, so an override for test files can go.

`nexload-doctrine verify` checks a changed file with a non-ASCII name, and a file that is deleted but not committed no longer hides the findings in the other files.

The package no longer ships declaration maps, which pointed to sources that are not in the package.
