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

let handler: ReturnType<typeof createRevalidateHandler> | undefined;

// `next build` loads this file, so the secret is read when the first request comes.
export async function POST(request: Request): Promise<Response> {
  const secret = process.env.WEB_REVALIDATION_SECRET;

  if (!secret) throw new Error("WEB_REVALIDATION_SECRET is required");

  handler ??= createRevalidateHandler({ secret });

  return handler(request);
}

export const testHarness = createTestRevalidator();
