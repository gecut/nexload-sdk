const CONTROL_FLOW_DIGESTS = new Set([
  "BAILOUT_TO_CLIENT_SIDE_RENDERING",
  "DYNAMIC_SERVER_USAGE",
  "HANGING_PROMISE_REJECTION"
]);

/**
 * Next.js steers a render with errors, for example for `redirect()` and `notFound()`, or to stop a
 * prerender. Code that catches one must throw it again. They are recognised by their `digest`, as
 * `unstable_rethrow` of Next.js does; this package does not depend on `next`.
 */
export function isControlFlowError (error: unknown): boolean {
  if (typeof error !== "object" || error === null || !("digest" in error)) {
    return false;
  }

  const { digest, } = error;

  return typeof digest === "string"
    && (digest.startsWith("NEXT_") || CONTROL_FLOW_DIGESTS.has(digest));
}
