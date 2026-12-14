import { z } from "zod";

import { defineSmsAdapterDescriptor } from "./define.js";

/** Descriptor of the in-memory `mock` adapter: one API key, one template name per mapping. */
export const mockSmsDescriptor = defineSmsAdapterDescriptor({
  type: "mock",
  credentials: z.object({ apiKey: z.string().min(1) }),
  mapping: z.object({ template: z.string().min(1) }),
  testCredentials: (c) => c.apiKey === "test",
});
