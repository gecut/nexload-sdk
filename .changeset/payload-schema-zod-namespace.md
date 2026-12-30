---
"@nexload-sdk/payload-schema": major
---

Import Zod as a namespace, and no longer pass it into `schema()`. A browser bundle now holds only the parts of Zod that it uses.

The root entry in a browser bundle (esbuild, minified, Zod 4.6.7):

| | Before | After |
| --- | --- | --- |
| Size | 474,134 bytes | 119,709 bytes |
| With gzip | 98,204 bytes | 34,238 bytes |
| Messages of the other languages | 263,831 bytes | 2,688 bytes |

```ts
// before
import { productEntity } from "./product.entity";

export const cardSchema = productEntity.schema(({ fields, z }) =>
  z.object({ title: fields.title, slug: fields.slug }),
);
```

```ts
// after
import * as z from "zod";
import { productEntity } from "./product.entity";

export const cardSchema = productEntity.schema(({ fields }) =>
  z.object({ title: fields.title, slug: fields.slug }),
);
```

The application decides about its own bundle: one `import { z } from "zod"` in a file that the browser loads brings all of Zod back.

How to change a project:

1. Find the uses: `rg -nU "\.schema\(\s*\(\{[^}]*\bz\b" --type ts`.
2. Remove `z`, or `z: name`, from the parameter.
3. Add `import * as z from "zod"` when the file has no value import of Zod. An `import type` is not enough. With `z: name`, also rename `name` to `z` in the factory.
4. Change `import { z } from "zod"` to `import * as z from "zod"` in every file that a browser bundle reaches.
5. Run the type check. It reports a `z` that is left, also one that is read as `context.z`.
