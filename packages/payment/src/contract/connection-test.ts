import { z } from "zod";

import { ModeSchema } from "./schemas.js";

/*
 * What CMS and API say to each other for a connection test. It is no operation of `paymentContract`: those go from API
 * to CMS, and this goes the other way.
 */

export const ConnectionTestInputSchema = z.object({
  type: z.string().min(1).max(100),
  mode: ModeSchema,
  sealedCredentials: z.string().min(1),
});

export const ConnectionTestResultSchema = z.object({
  status: z.enum(["ok", "failed", "unknown"]),
  code: z
    .string()
    .regex(/^[A-Z][A-Z0-9_]{1,99}$/)
    .optional(),
  message: z.string().min(1).max(500).optional(),
});

export type ConnectionTestInput = z.output<typeof ConnectionTestInputSchema>;
