import type { Payload, PayloadRequest } from "payload";

import { createRevalidator } from "@nexload-sdk/payload-revalidate";
import { createRevalidateHandler } from "@nexload-sdk/payload-revalidate/next";
import { createTestRevalidator } from "@nexload-sdk/payload-revalidate/testing";

export const revalidator = createRevalidator({
  url: "https://example.com",
  secret: "example-secret",
});

/** The tag with the ID expires without a rule when a product is removed. */
export const productHooks = revalidator.hooks("products", {
  tags: ({ doc }) => ["products", `product:${doc.id}`],
  expire: ({ doc, removed }) => [`price:${doc.id}`, ...(removed ? ["products"] : [])],
});

/** For a write that no hook sees, such as raw SQL in the transaction of the request. */
export function stockChanged(req: PayloadRequest, id: number) {
  revalidator.enqueue(req, { tags: [`stock:${id}`] });
}

export async function closeScript(payload: Payload) {
  const isDelivered = await revalidator.flush({ timeoutMs: 20_000 });
  await payload.destroy();

  return isDelivered;
}

export const POST = createRevalidateHandler({
  secret: "example-secret",
});

export const testHarness = createTestRevalidator();
