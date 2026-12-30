import { type Logger, logger, resolveTraceId } from "@nexload-sdk/logger";

import type { WirePath } from "../types.js";

import {
  isSafePath,
  isSafeTag,
  MAX_BODY_BYTES,
  MAX_TARGETS,
  SIGNATURE_HEADER,
  TIMESTAMP_HEADER,
  verifyRevalidateRequest,
} from "../wire.js";
import { createExpiredTags, type ExpiredTags } from "./expired-tags.js";

export type ReceiverOptions = (
  | { secret: string | readonly string[]; allowUnsigned?: never }
  | { allowUnsigned: true; secret?: never }
) & { logger?: Logger };

/** `"max"` serves the old entry once more; `{ expire: 0 }` makes the next request wait for a new one. */
export type TagMode = "max" | { expire: 0 };

export type CacheDeps = {
  revalidateTag(tag: string, mode: TagMode): void;
  revalidatePath(path: string, type?: "layout" | "page"): void;
};

function validateOptions(options: unknown): {
  secret: string | readonly string[] | undefined;
  allowUnsigned: boolean;
} {
  if (!isPlainObject(options)) {
    throw new TypeError("payload-revalidate: receiver options are required");
  }

  const hasSecret = "secret" in options && options.secret !== undefined;
  const hasAllowUnsigned =
    "allowUnsigned" in options && options.allowUnsigned !== undefined;

  if (hasSecret && hasAllowUnsigned) {
    throw new TypeError(
      "payload-revalidate: cannot specify both secret and allowUnsigned",
    );
  }

  if (hasSecret) {
    const { secret } = options;

    if (typeof secret === "string") {
      if (secret.length === 0) {
        throw new TypeError("payload-revalidate: secret must not be empty");
      }

      return { secret, allowUnsigned: false };
    }

    if (Array.isArray(secret)) {
      if (
        secret.length === 0 ||
        secret.some((key) => typeof key !== "string" || key.length === 0)
      ) {
        throw new TypeError(
          "payload-revalidate: secret array must contain non-empty strings",
        );
      }

      return { secret: secret as readonly string[], allowUnsigned: false };
    }

    throw new TypeError(
      "payload-revalidate: secret must be a string or non-empty string array",
    );
  }

  if (options.allowUnsigned === true) {
    return { secret: undefined, allowUnsigned: true };
  }

  throw new TypeError(
    "payload-revalidate: secret or allowUnsigned: true is required",
  );
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

async function readBodyWithinLimit(
  body: ReadableStream<Uint8Array>,
  maxBytes: number,
): Promise<{ ok: true; rawBody: string } | { ok: false }> {
  const reader = body.getReader();
  const chunks: Uint8Array[] = [];
  let totalBytes = 0;

  try {
    for (
      let result = await reader.read();
      !result.done;
      result = await reader.read()
    ) {
      totalBytes += result.value.byteLength;

      if (totalBytes > maxBytes) {
        reader.cancel().catch(() => {});

        return { ok: false };
      }

      chunks.push(result.value);
    }
  } finally {
    reader.releaseLock();
  }

  return { ok: true, rawBody: Buffer.concat(chunks).toString("utf8") };
}

function parseWirePayload(
  rawBody: string,
):
  | { ok: true; tags: string[]; paths: WirePath[]; expire: string[] }
  | { ok: false; reason: string } {
  let parsed: unknown;

  try {
    parsed = JSON.parse(rawBody);
  } catch {
    return { ok: false, reason: "invalid_json" };
  }

  if (!isPlainObject(parsed)) {
    return { ok: false, reason: "invalid_payload" };
  }

  const tags: string[] = [];

  if (parsed.tags !== undefined) {
    if (!Array.isArray(parsed.tags)) {
      return { ok: false, reason: "invalid_tags" };
    }

    for (const tag of parsed.tags) {
      if (typeof tag !== "string") {
        return { ok: false, reason: "invalid_tags" };
      }

      tags.push(tag);
    }
  }

  const paths: WirePath[] = [];

  if (parsed.paths !== undefined) {
    if (!Array.isArray(parsed.paths)) {
      return { ok: false, reason: "invalid_paths" };
    }

    for (const entry of parsed.paths) {
      if (!isPlainObject(entry) || typeof entry.path !== "string") {
        return { ok: false, reason: "invalid_paths" };
      }

      if (
        entry.type !== undefined &&
        entry.type !== "layout" &&
        entry.type !== "page"
      ) {
        return { ok: false, reason: "invalid_paths" };
      }

      paths.push(
        entry.type !== undefined
          ? { path: entry.path, type: entry.type }
          : { path: entry.path },
      );
    }
  }

  const expire: string[] = [];

  if (parsed.expire !== undefined) {
    if (!Array.isArray(parsed.expire)) {
      return { ok: false, reason: "invalid_expire" };
    }

    const known = new Set(tags);

    for (const tag of parsed.expire) {
      // A tag that is not in `tags` would not count against MAX_TARGETS.
      if (typeof tag !== "string" || !known.has(tag)) {
        return { ok: false, reason: "invalid_expire" };
      }

      expire.push(tag);
    }
  }

  return { ok: true, tags, paths, expire };
}

/**
 * Creates a framework-agnostic revalidation handler with injected cache invalidation functions.
 *
 * `expiredTags` belongs to the cache behind `deps`: handlers of one cache must share it.
 */
export function createHandler(
  options: ReceiverOptions,
  deps: CacheDeps,
  expiredTags: ExpiredTags = createExpiredTags(),
): (request: Request) => Promise<Response> {
  const { secret, allowUnsigned } = validateOptions(options);
  const baseLog = (options.logger ?? logger).child({
    module: "payload-revalidate",
  });

  return async (request: Request): Promise<Response> => {
    const reqLog = baseLog.child({
      traceId: resolveTraceId(request.headers),
    });

    const reject = (
      status: number,
      reason: string,
      err?: unknown,
    ): Response => {
      reqLog.warn(
        {
          event: "revalidate.request.rejected",
          outcome: reason,
          status,
          ...(err !== undefined && { err }),
        },
        "revalidate.request.rejected",
      );

      return Response.json({ error: reason }, { status });
    };

    if (request.method !== "POST") {
      return reject(405, "method_not_allowed");
    }

    const contentType = request.headers.get("content-type");

    if (
      !contentType ||
      !contentType.toLowerCase().startsWith("application/json")
    ) {
      return reject(415, "unsupported_media_type");
    }

    const contentLengthHeader = request.headers.get("content-length");

    if (contentLengthHeader !== null) {
      const contentLength = Number(contentLengthHeader);

      if (Number.isFinite(contentLength) && contentLength > MAX_BODY_BYTES) {
        return reject(413, "payload_too_large");
      }
    }

    if (!request.body) {
      return reject(400, "missing_body");
    }

    let bodyResult: Awaited<ReturnType<typeof readBodyWithinLimit>>;

    try {
      bodyResult = await readBodyWithinLimit(request.body, MAX_BODY_BYTES);
    } catch (err) {
      return reject(400, "unreadable_body", err);
    }

    if (!bodyResult.ok) {
      return reject(413, "payload_too_large");
    }

    const { rawBody } = bodyResult;

    if (!allowUnsigned && secret !== undefined) {
      const verified = verifyRevalidateRequest({
        body: rawBody,
        timestamp: request.headers.get(TIMESTAMP_HEADER),
        signature: request.headers.get(SIGNATURE_HEADER),
        secret,
      });

      if (!verified) {
        return reject(401, "unauthorized");
      }
    }

    const parsed = parseWirePayload(rawBody);

    if (!parsed.ok) {
      return reject(400, parsed.reason);
    }

    const { tags, paths, expire } = parsed;
    const totalTargets = tags.length + paths.length;

    if (totalTargets === 0 || totalTargets > MAX_TARGETS) {
      return reject(400, "invalid_batch_size");
    }

    if (
      tags.some((tag) => !isSafeTag(tag)) ||
      paths.some((item) => !isSafePath(item.path))
    ) {
      return reject(400, "unsafe_target");
    }

    for (const tag of expire) {
      expiredTags.add(tag);
    }

    const uniqueTags = [...new Set(tags)];
    const expiring = new Set(uniqueTags.filter((tag) => expiredTags.has(tag)));
    const expireCount = expiring.size;

    try {
      for (const tag of uniqueTags) {
        deps.revalidateTag(tag, expiring.has(tag) ? { expire: 0 } : "max");
      }

      for (const item of paths) {
        deps.revalidatePath(item.path, item.type);
      }
    } catch (err) {
      reqLog.error(
        {
          event: "revalidate.request.failed",
          tagCount: tags.length,
          pathCount: paths.length,
          expireCount,
          outcome: "cache_error",
          err,
        },
        "revalidate.request.failed",
      );

      return Response.json({ error: "cache_error" }, { status: 500 });
    }

    reqLog.info(
      {
        event: "revalidate.request.handled",
        tagCount: tags.length,
        pathCount: paths.length,
        expireCount,
        outcome: "ok",
      },
      "revalidate.request.handled",
    );

    return Response.json(
      {
        revalidated: {
          tags,
          paths,
          ...(expireCount > 0 && { expire: [...expiring] }),
        },
      },
      { status: 200 },
    );
  };
}
