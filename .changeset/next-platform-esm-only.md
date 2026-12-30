---
"@nexload-sdk/logger": major
"@nexload-sdk/persian": major
"@nexload-sdk/healthcheck": major
"@nexload-sdk/healthcheck-node": major
"@nexload-sdk/healthcheck-bun": major
"@nexload-sdk/healthcheck-next": major
"@nexload-sdk/healthcheck-prometheus": major
"@nexload-sdk/healthcheck-otel": major
"@nexload-sdk/healthcheck-payload": major
"@nexload-sdk/payload-hooks": major
"@nexload-sdk/payload-revalidate": major
---

Ship ES modules only. The CommonJS builds are gone.

| | Before | After |
| --- | --- | --- |
| Files | `dist/index.mjs` and `dist/index.cjs` | `dist/index.js` |
| `require("@nexload-sdk/logger")` | loads the CommonJS build | loads the ES module, on Node.js 22.12 or later |
| Node.js | not stated; `persian` `>=20`, `payload-revalidate` `>=20.9.0` | `>=22.12.0`; `healthcheck-payload`, `payload-hooks` and `payload-revalidate` `^22.23.5 \|\| ^24.22.3 \|\| >=26.13.1` |
| `zod` for `@nexload-sdk/persian/zod` | `>=4.1.0 <5.0.0` | `>=4.6.0 <5.0.0` |

What to do:

- Update the Node.js image. An `import` needs no other change, and neither does a `require()` of an entry point.
- A path into `dist`, for example in a bundler alias or a patch file, now ends in `.js`. Prefer the entry points of the package.
- A tool that cannot load an ES module with `require()`, for example Jest without its ES module mode, needs a setting that transforms or imports these packages.
- TypeScript reads the types under `moduleResolution` `Bundler`, `Node16` or `NodeNext`. The packages have no `main` and no top-level `types` any more, so the old `node` resolution does not find them.

The declarations now resolve under NodeNext, for `import` and for `require()`. Entry points of one package share their code, so their module state exists once, and the packages are marked free of side effects, so a bundler drops an import that you do not use. The packages no longer ship declaration maps, which pointed to sources that are not in the package.
