// @nexload-sdk/payload-revalidate v1.1.0 (build 2026-12-07T13:01:59.044Z)

// src/next/handler.ts
import { logger, resolveTraceId } from "@nexload-sdk/logger";

// src/wire.ts
import { createHmac, timingSafeEqual } from "node:crypto";
var MAX_TARGETS = 50;
var MAX_BODY_BYTES = 8192;
var TIMESTAMP_WINDOW_SECONDS = 60;
var TIMESTAMP_HEADER = "x-revalidate-timestamp";
var SIGNATURE_HEADER = "x-revalidate-signature";
var TIMESTAMP_PATTERN = /^\d{1,12}$/;
var SAFE_TAG_PATTERN = /^[\p{L}\p{M}\p{N}_\-.:/]{1,256}$/u;
var SAFE_PATH_PATTERN = /^\/[A-Za-z0-9\-._~%!$&'()*+,;=:@/[\]]*$/;
var MAX_PATH_LENGTH = 1024;
function verifyRevalidateRequest(input) {
  if (typeof input.timestamp !== "string" || !TIMESTAMP_PATTERN.test(input.timestamp) || typeof input.signature !== "string" || input.signature.length === 0) {
    return false;
  }
  const nowSeconds = Math.floor(input.now ?? Date.now() / 1e3);
  const tsSeconds = Number(input.timestamp);
  if (Math.abs(nowSeconds - tsSeconds) > TIMESTAMP_WINDOW_SECONDS) {
    return false;
  }
  const secrets = typeof input.secret === "string" ? [input.secret] : input.secret;
  const sigBuf = Buffer.from(input.signature, "utf8");
  const payload = `${input.timestamp}.${input.body}`;
  let matched = false;
  for (const key of secrets) {
    const expected = createHmac("sha256", key).update(payload).digest("base64url");
    const expectedBuf = Buffer.from(expected, "utf8");
    if (expectedBuf.length === sigBuf.length && timingSafeEqual(expectedBuf, sigBuf)) {
      matched = true;
    }
  }
  return matched;
}
function isSafeTag(tag) {
  return typeof tag === "string" && SAFE_TAG_PATTERN.test(tag);
}
function isSafePath(path) {
  return typeof path === "string" && path.length >= 1 && path.length <= MAX_PATH_LENGTH && SAFE_PATH_PATTERN.test(path) && !/%(?![0-9A-Fa-f]{2})/.test(path);
}

// src/next/handler.ts
function validateOptions(options) {
  if (!isPlainObject(options)) {
    throw new TypeError("payload-revalidate: receiver options are required");
  }
  const hasSecret = "secret" in options && options.secret !== void 0;
  const hasAllowUnsigned = "allowUnsigned" in options && options.allowUnsigned !== void 0;
  if (hasSecret && hasAllowUnsigned) {
    throw new TypeError(
      "payload-revalidate: cannot specify both secret and allowUnsigned"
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
      if (secret.length === 0 || secret.some((key) => typeof key !== "string" || key.length === 0)) {
        throw new TypeError(
          "payload-revalidate: secret array must contain non-empty strings"
        );
      }
      return { secret, allowUnsigned: false };
    }
    throw new TypeError(
      "payload-revalidate: secret must be a string or non-empty string array"
    );
  }
  if (options.allowUnsigned === true) {
    return { secret: void 0, allowUnsigned: true };
  }
  throw new TypeError(
    "payload-revalidate: secret or allowUnsigned: true is required"
  );
}
function isPlainObject(value) {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}
async function readBodyWithinLimit(body, maxBytes) {
  const reader = body.getReader();
  const chunks = [];
  let totalBytes = 0;
  try {
    for (let result = await reader.read(); !result.done; result = await reader.read()) {
      totalBytes += result.value.byteLength;
      if (totalBytes > maxBytes) {
        reader.cancel().catch(() => {
        });
        return { ok: false };
      }
      chunks.push(result.value);
    }
  } finally {
    reader.releaseLock();
  }
  return { ok: true, rawBody: Buffer.concat(chunks).toString("utf8") };
}
function parseWirePayload(rawBody) {
  let parsed;
  try {
    parsed = JSON.parse(rawBody);
  } catch {
    return { ok: false, reason: "invalid_json" };
  }
  if (!isPlainObject(parsed)) {
    return { ok: false, reason: "invalid_payload" };
  }
  const tags = [];
  if (parsed.tags !== void 0) {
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
  const paths = [];
  if (parsed.paths !== void 0) {
    if (!Array.isArray(parsed.paths)) {
      return { ok: false, reason: "invalid_paths" };
    }
    for (const entry of parsed.paths) {
      if (!isPlainObject(entry) || typeof entry.path !== "string") {
        return { ok: false, reason: "invalid_paths" };
      }
      if (entry.type !== void 0 && entry.type !== "layout" && entry.type !== "page") {
        return { ok: false, reason: "invalid_paths" };
      }
      paths.push(
        entry.type !== void 0 ? { path: entry.path, type: entry.type } : { path: entry.path }
      );
    }
  }
  return { ok: true, tags, paths };
}
function createHandler(options, deps) {
  const { secret, allowUnsigned } = validateOptions(options);
  const baseLog = (options.logger ?? logger).child({
    module: "payload-revalidate"
  });
  return async (request) => {
    const reqLog = baseLog.child({
      traceId: resolveTraceId(request.headers)
    });
    const reject = (status, reason) => {
      reqLog.warn(
        {
          event: "revalidate.request.rejected",
          outcome: reason,
          status
        },
        "revalidate.request.rejected"
      );
      return Response.json({ error: reason }, { status });
    };
    if (request.method !== "POST") {
      return reject(405, "method_not_allowed");
    }
    const contentType = request.headers.get("content-type");
    if (!contentType || !contentType.toLowerCase().startsWith("application/json")) {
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
    const bodyResult = await readBodyWithinLimit(request.body, MAX_BODY_BYTES);
    if (!bodyResult.ok) {
      return reject(413, "payload_too_large");
    }
    const { rawBody } = bodyResult;
    if (!allowUnsigned && secret !== void 0) {
      const verified = verifyRevalidateRequest({
        body: rawBody,
        timestamp: request.headers.get(TIMESTAMP_HEADER),
        signature: request.headers.get(SIGNATURE_HEADER),
        secret
      });
      if (!verified) {
        return reject(401, "unauthorized");
      }
    }
    const parsed = parseWirePayload(rawBody);
    if (!parsed.ok) {
      return reject(400, parsed.reason);
    }
    const { tags, paths } = parsed;
    const totalTargets = tags.length + paths.length;
    if (totalTargets === 0 || totalTargets > MAX_TARGETS) {
      return reject(400, "invalid_batch_size");
    }
    if (tags.some((tag) => !isSafeTag(tag)) || paths.some((item) => !isSafePath(item.path))) {
      return reject(400, "unsafe_target");
    }
    try {
      for (const tag of tags) {
        deps.revalidateTag(tag);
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
          outcome: "cache_error",
          err
        },
        "revalidate.request.failed"
      );
      return Response.json({ error: "cache_error" }, { status: 500 });
    }
    reqLog.info(
      {
        event: "revalidate.request.handled",
        tagCount: tags.length,
        pathCount: paths.length,
        outcome: "ok"
      },
      "revalidate.request.handled"
    );
    return Response.json({ revalidated: { tags, paths } }, { status: 200 });
  };
}
export {
  createHandler
};
