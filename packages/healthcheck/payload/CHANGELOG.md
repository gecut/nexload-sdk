# @nexload-sdk/healthcheck-payload

## 4.0.0

### Major Changes

- 4ef0e3e: Release what a dependency check opens, and count documents only when asked.

  |                                                                                              | Before                                          | After                                                            |
  | -------------------------------------------------------------------------------------------- | ----------------------------------------------- | ---------------------------------------------------------------- |
  | `payloadHealthCheck` without `expectedMinDocuments`                                          | counted the collection on each run              | sends `pagination: false`; the metric `totalDocs` is `null`      |
  | `httpCheck` with an `expectedStatus` that accepts 301, 302, 303, 307 or 308, also in a range | followed the redirect and never saw that status | does not follow it; `redirect: "follow"` brings the old way back |
  | A `validateBody` that throws                                                                 | `HEALTHCHECK_DEPENDENCY_UNAVAILABLE`            | `HTTP_BODY_MISMATCH` with the cause                              |
  | `responseBytes`                                                                              | characters                                      | bytes                                                            |

  New options: `critical` for `httpCheck`, `tcpCheck`, `dnsCheck` and `payloadHealthCheck`, `redirect` for `httpCheck`, and `name` for `payloadHealthCheck`. Names are unique in a manager, so a second Payload check needs its own.

  `httpCheck` gives up a body that it does not read, so probes do not collect open connections. `dnsCheck` cancels its query at the time limit and no longer holds the process, and `tcpCheck` opens no socket after an abort.

- 0c0011f: Ship ES modules only. The CommonJS builds are gone.

  |                                      | Before                                                        | After                                                                                                                |
  | ------------------------------------ | ------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------- |
  | Files                                | `dist/index.mjs` and `dist/index.cjs`                         | `dist/index.js`                                                                                                      |
  | `require("@nexload-sdk/logger")`     | loads the CommonJS build                                      | loads the ES module, on Node.js 22.12 or later                                                                       |
  | Node.js                              | not stated; `persian` `>=20`, `payload-revalidate` `>=20.9.0` | `>=22.12.0`; `healthcheck-payload`, `payload-hooks` and `payload-revalidate` `^22.23.5 \|\| ^24.22.3 \|\| >=26.13.1` |
  | `zod` for `@nexload-sdk/persian/zod` | `>=4.1.0 <5.0.0`                                              | `>=4.6.0 <5.0.0`                                                                                                     |

  What to do:

  - Update the Node.js image. An `import` needs no other change, and neither does a `require()` of an entry point.
  - A path into `dist`, for example in a bundler alias or a patch file, now ends in `.js`. Prefer the entry points of the package.
  - A tool that cannot load an ES module with `require()`, for example Jest without its ES module mode, needs a setting that transforms or imports these packages.
  - TypeScript reads the types under `moduleResolution` `Bundler`, `Node16` or `NodeNext`. The packages have no `main` and no top-level `types` any more, so the old `node` resolution does not find them.

  The declarations now resolve under NodeNext, for `import` and for `require()`. Entry points of one package share their code, so their module state exists once, and the packages are marked free of side effects, so a bundler drops an import that you do not use. The packages no longer ship declaration maps, which pointed to sources that are not in the package.

- 0c0011f: Move to the current platform: Payload 3.95, Next.js 16.4.5, Zod 4.6 and current Node.js patches. This 0.x minor contains breaking changes for `payment`, `seal` and `sms`.

  Update the Node.js image first. Then update Payload, Next.js, React and Zod together with these packages.

  | Range                                | Before                                                                         | After                                             |
  | ------------------------------------ | ------------------------------------------------------------------------------ | ------------------------------------------------- |
  | `payload`, `@payloadcms/*`           | `>=3.85.0 <4.0.0`; `payload-editor` `>=3.68.5 <4`; `healthcheck-payload` `>=3` | `>=3.95.0 <4.0.0`                                 |
  | `react`, `react-dom`                 | `^19.0.1 \|\| ^19.1.2 \|\| ^19.2.1`                                            | `~19.0.9 \|\| ~19.1.10 \|\| ~19.2.9 \|\| ^19.3.1` |
  | `next` (`seo`, `payload-revalidate`) | `>=16.0.0 <17`                                                                 | `>=16.4.5 <17.0.0`                                |
  | `zod`                                | `>=4.1.0 <5.0.0`; `payment`, `seal`, `sms` `>=4.2.0 <5.0.0`                    | `>=4.6.0 <5.0.0`                                  |
  | Node.js                              | `>=20.9.0`, or not stated                                                      | `^22.23.5 \|\| ^24.22.3 \|\| >=26.13.1`           |

  Each package has only the ranges of the peers that it uses. The reasons: before Payload 3.95.0 a failed `COMMIT` looks like success, an earlier Next.js 16 is outside the range of Payload itself, and Zod 4.5 keeps the last parsed value of a recursive schema in memory. Payload 3.97.0 and Next.js 16.5.2 or later are recommended.

  **`payload-fields` with `payload-schema`.** Before, the optional peer was `>=3.0.0`. Now it is `^4.0.0`: `payload-fields` 5 works with `payload-schema` 4, the two majors of this release. Update both packages together.

  **`payment` with `payload-hooks`.** Before, the optional peer was `^3.2.0`. Now it is `^4.0.0`, so `payload-hooks` 3 gives a peer conflict. Update both packages together.

  **`payment` and `sms` with `payload-operations`.** An application that builds its client with `createOperationsClient` updates `@nexload-sdk/payload-operations` to 3 in the same step. Version 2 refuses the new contracts when the client is created, with `Invalid operation leaf: payment.listMethods.async` or `sms.claimMessages.async`. `payload-operations` is a normal dependency of both packages, not a peer, so the package manager installs a second copy and does not warn.

  **`payload-fields` and the calendar.** The Persian calendar comes from `@daypicker/persian` 10 and `react-day-picker` 10. Before, `react-day-picker/persian` of version 9. An application that uses the calendar itself changes the import:

  ```ts
  import { DayPicker } from "react-day-picker/persian"; // before
  import { DayPicker } from "@daypicker/persian"; // after
  ```

  **Localized numbers.** Payload 3.90 and later refuses an update with `locale: "all"` in a collection that has a localized number field, `moneyField` included, also when the save does not touch the field. Write one locale at a time:

  ```ts
  // before
  await payload.update({
    collection,
    id,
    data: { price: { fa: 7, en: 8 } },
    locale: "all",
  });
  // after
  await payload.update({ collection, id, data: { price: 7 }, locale: "fa" });
  await payload.update({ collection, id, data: { price: 8 }, locale: "en" });
  ```

  **`payload-editor` collections.** Payload 3.90 and later enforces `allowedCollections` of `upload` and `relationship` on the server. A save that holds a node of another collection is refused, and such a node is not populated. Before you narrow the list, move or remove the nodes of the collections that leave it.

  **`payload-editor` and Lexical.** Payload 3.90 moved Lexical from 0.41 to 0.50. Import Lexical in your own `extendFeatures` through `@payloadcms/richtext-lexical/lexical/*`, not from `lexical` or `@lexical/*`.

  The packages no longer ship declaration maps, which pointed to sources that are not in the package.

### Patch Changes

- Updated dependencies [4ef0e3e]
- Updated dependencies [4ef0e3e]
- Updated dependencies [4ef0e3e]
- Updated dependencies [4ef0e3e]
- Updated dependencies [4ef0e3e]
- Updated dependencies [0c0011f]
  - @nexload-sdk/healthcheck@6.0.0

## 3.1.0

### Minor Changes

- Minor release of all published packages: ship the bundled agent skills and the nexload way doctrine.

### Patch Changes

- 20a52f0: Ship the agent skills that document each package inside its published tarball, under `skills/<skill-name>/SKILL.md`, so the skill always matches the installed version. The README of each package lists its skills.
- Updated dependencies
- Updated dependencies [20a52f0]
  - @nexload-sdk/healthcheck@5.1.0

## 3.0.1

### Patch Changes

- 92e8c29: Add license metadata (MIT) and repository info to the packages that lacked it. Healthcheck adapters now accept compatible core versions through a caret range instead of an exact pin.
  - @nexload-sdk/healthcheck@5.0.0

## 3.0.0

### Major Changes

- a924230: Release a new major across the healthcheck family. `@nexload-sdk/healthcheck` re-exports `core/types` with `export type *`, so its types can no longer be imported as values; imports were reordered for the modernized ESLint config. No runtime behavior changes.

### Patch Changes

- Updated dependencies [a924230]
  - @nexload-sdk/healthcheck@5.0.0

## 2.1.0

### Minor Changes

- df4443b: republish

### Patch Changes

- Updated dependencies [df4443b]
  - @nexload-sdk/healthcheck@4.1.0

## 2.0.1

### Patch Changes

- Updated dependencies [ad1d0c5]
  - @nexload-sdk/healthcheck@4.0.1

## 2.0.0

### Major Changes

- 3dd0f8c: Rebuild HealthCheck Package

### Patch Changes

- Updated dependencies [3dd0f8c]
  - @nexload-sdk/healthcheck@4.0.0
