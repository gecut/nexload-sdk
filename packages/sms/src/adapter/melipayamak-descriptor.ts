import * as z from "zod";

import { defineSmsAdapterDescriptor } from "./define.js";

export const melipayamakDescriptor = defineSmsAdapterDescriptor({
  type: "melipayamak",
  credentials: z.object({
    username: z.string().min(1).describe("Melipayamak panel username"),
    password: z.string().min(1).describe("Web service API key (accounts that require it refuse the panel password with -110)"),
  }),
  /** `bodyId`: the approved shared-line body. `args`: token order; default the template's `tokens` order. */
  mapping: z.object({ bodyId: z.number().int().positive(), args: z.array(z.string().min(1)).min(1).optional() }),
  checkTemplate: (template, mapping) => {
    const unknown = (mapping.args ?? []).filter((name) => !template.tokens.includes(name));

    return unknown.length > 0 ? `args name unknown tokens (${unknown.join(", ")})` : undefined;
  },
});
