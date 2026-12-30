const MAX_CAUSES = 10;

const CONTROL_FLOW_DIGESTS = new Set([
  "BAILOUT_TO_CLIENT_SIDE_RENDERING",
  "DYNAMIC_SERVER_USAGE",
  "HANGING_PROMISE_REJECTION",
]);

function hasControlFlowDigest(error: object): boolean {
  if (!("digest" in error) || typeof error.digest !== "string") {
    return false;
  }

  return error.digest.startsWith("NEXT_") || CONTROL_FLOW_DIGESTS.has(error.digest);
}

/**
 * Next.js steers a render with errors, for example for `notFound()` and `redirect()`, or to make a
 * route dynamic. Code that catches one must throw it again. This finds such an error by its
 * `digest`, as `unstable_rethrow` of Next.js does, in the error itself or in one of its causes.
 */
export function findControlFlowError(error: unknown): object | undefined {
  let current = error;

  for (let depth = 0; depth <= MAX_CAUSES; depth += 1) {
    if (typeof current !== "object" || current === null) {
      return undefined;
    }

    if (hasControlFlowDigest(current)) {
      return current;
    }

    current = "cause" in current ? current.cause : undefined;
  }

  return undefined;
}
