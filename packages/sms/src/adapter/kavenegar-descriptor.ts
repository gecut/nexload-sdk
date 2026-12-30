import * as z from "zod";

import { defineSmsAdapterDescriptor } from "./define.js";

/** Token names Kavenegar's `verify/lookup` accepts. */
export const KAVENEGAR_TOKEN_NAMES = ["token", "token2", "token3", "token10", "token20"] as const;

export const kavenegarDescriptor = defineSmsAdapterDescriptor({
  type: "kavenegar",
  credentials: z.object({ apiKey: z.string().min(1).describe("Kavenegar API key") }),
  mapping: z.object({ pattern: z.string().min(1) }),
  checkTemplate: (template) => {
    const allowed: readonly string[] = KAVENEGAR_TOKEN_NAMES;
    const unknown = template.tokens.filter((name) => !allowed.includes(name));

    if (unknown.length > 0) return `token names must be ${KAVENEGAR_TOKEN_NAMES.join(", ")} (got ${unknown.join(", ")})`;
    if (!template.tokens.includes("token") || template.optional.includes("token")) return "needs a required token named token";

    return undefined;
  },
});
