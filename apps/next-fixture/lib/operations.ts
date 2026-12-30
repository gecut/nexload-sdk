import { defineCMSOperations, operation, toResult } from "@nexload-sdk/payload-operations";
import { createOperationsClient } from "@nexload-sdk/payload-operations/client";
import { cacheTag } from "next/cache";
import { z } from "zod";

export const appOperations = defineCMSOperations({
  inventory: {
    checkStock: operation({
      input: z.object({ sku: z.string().min(1) }),
      output: z.object({ available: z.int().nonnegative(), sku: z.string() }),
      errors: {
        SKU_NOT_FOUND: { message: "Requested SKU does not exist.", status: 404 },
        OUT_OF_STOCK: { data: z.object({ available: z.int().nonnegative() }), message: "Out of stock.", status: 409 },
      },
    }),
  },
});

/** The client is made here, so that it takes `CMS_URL` from the running server. */
export async function getStock(sku: string) {
  "use cache";
  cacheTag(`stock:${sku}`);

  const client = createOperationsClient({ baseURL: `${process.env.CMS_URL}/api`, operations: appOperations });

  return toResult(client.inventory.checkStock({ sku }));
}
