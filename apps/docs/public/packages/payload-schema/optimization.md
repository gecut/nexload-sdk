# payload-schema — Optimization

Production choices for @nexload-sdk/payload-schema.

**Topic:** optimization
**Package:** `@nexload-sdk/payload-schema` v3.1.0
**Canonical page:** https://gecut.github.io/nexload-sdk/packages/payload-schema/optimization/
## Choose optionality for projections

A plain pick(keys) makes all picked keys required. Set the optional option when the projection should respect optional fields.

## Preserve block metadata

Reserve id, blockName and blockType in block definitions. Reusing those names throws INVALID\_FIELD\_CONFIGURATION.

## Keep server code out of client bundles

Use the universal root entry for shared schemas. Import the `./payload` compiler only in Node.js Payload configuration.

## Import Zod as a namespace

Use `import * as z from "zod"` in every file that the browser loads. One `import { z } from "zod"` keeps all of Zod in the bundle, with the messages of every language: about 98 KB with gzip in place of 34 KB.

## Choose codec-safe transformations

Custom schema transforms are not codec-safe for `z.encode`. Use `.refine()` or `.overwrite()` when schemas serve as operation outputs. A transform must also be idempotent, because Payload sends the stored value through it with every update.

## Migrate the data before a tighter rule

A stored value that breaks a new rule refuses every later update of its document, as with a native field. Correct the data first.

## Sources

[Package guidance](https://github.com/gecut/nexload-sdk/blob/main/packages/payload-schema/README.md) · [Implementation](https://github.com/gecut/nexload-sdk/blob/main/packages/payload-schema/src/index.ts). · [Matching skill](https://github.com/gecut/nexload-sdk/blob/main/skills/payload-schema/use/SKILL.md).
