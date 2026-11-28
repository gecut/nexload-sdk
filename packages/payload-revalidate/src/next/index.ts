import { revalidatePath, revalidateTag } from "next/cache.js";

import type { ReceiverOptions } from "./handler";

import { createHandler } from "./handler";

export type { ReceiverOptions } from "./handler";

/**
 * Creates a Next.js App Router POST handler that verifies and applies cache revalidation requests.
 */
export function createRevalidateHandler(
  options: ReceiverOptions,
): (request: Request) => Promise<Response> {
  return createHandler(options, {
    revalidateTag: (tag) => revalidateTag(tag, "max"),
    revalidatePath: (path, type) => revalidatePath(path, type),
  });
}
