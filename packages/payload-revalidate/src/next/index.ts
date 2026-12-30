import { revalidatePath, revalidateTag } from "next/cache.js";

import type { ReceiverOptions } from "./handler.js";

import { processExpiredTags } from "./expired-tags.js";
import { createHandler } from "./handler.js";

export type { ReceiverOptions } from "./handler.js";

/**
 * Creates a Next.js App Router POST handler that verifies and applies cache revalidation requests.
 */
export function createRevalidateHandler(
  options: ReceiverOptions,
): (request: Request) => Promise<Response> {
  return createHandler(
    options,
    {
      revalidateTag: (tag, mode) => revalidateTag(tag, mode),
      revalidatePath: (path, type) => revalidatePath(path, type),
    },
    processExpiredTags(),
  );
}
