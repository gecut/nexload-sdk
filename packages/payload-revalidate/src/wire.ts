import { createHmac, timingSafeEqual } from "node:crypto";

import type { PathTarget, Targets, WireBatch, WirePath } from "./types.js";

export const REVALIDATE_ENDPOINT = "/api/revalidate";
export const MAX_TARGETS = 50;
export const MAX_BODY_BYTES = 8192;
export const TIMESTAMP_WINDOW_SECONDS = 60;
export const TIMESTAMP_HEADER = "x-revalidate-timestamp";
export const SIGNATURE_HEADER = "x-revalidate-signature";

const TIMESTAMP_PATTERN = /^\d{1,12}$/;
const SAFE_TAG_PATTERN = /^[\p{L}\p{M}\p{N}_\-.:/]{1,256}$/u;
const SAFE_PATH_PATTERN = /^\/[A-Za-z0-9\-._~%!$&'()*+,;=:@/[\]]*$/;
const SAFE_PATH_CHAR = /^[A-Za-z0-9\-._~!$&'()*+,;=:@/[\]]$/;
const HEX_PAIR_PATTERN = /^[0-9A-Fa-f]{2}$/;
const MAX_PATH_LENGTH = 1024;
/** A whole segment in brackets, as Next.js finds a dynamic route. */
const DYNAMIC_SEGMENT_PATTERN = /\/\[[^/]+\](?=\/|$)/;

/**
 * Signs a revalidation request body with an HMAC-SHA256 base64url signature.
 */
export function signRevalidateRequest(input: {
  body: string;
  secret: string;
  timestamp?: number;
}): { timestamp: string; signature: string } {
  const ts = Math.floor(input.timestamp ?? Date.now() / 1000);
  const timestamp = String(ts);
  const signature = createHmac("sha256", input.secret)
    .update(`${timestamp}.${input.body}`)
    .digest("base64url");

  return { timestamp, signature };
}

/**
 * Verifies a revalidation request signature and timestamp window using timing-safe comparison.
 */
export function verifyRevalidateRequest(input: {
  body: string;
  timestamp: string | null;
  signature: string | null;
  secret: string | readonly string[];
  now?: number;
}): boolean {
  if (
    typeof input.timestamp !== "string" ||
    !TIMESTAMP_PATTERN.test(input.timestamp) ||
    typeof input.signature !== "string" ||
    input.signature.length === 0
  ) {
    return false;
  }

  const nowSeconds = Math.floor(input.now ?? Date.now() / 1000);
  const tsSeconds = Number(input.timestamp);

  if (Math.abs(nowSeconds - tsSeconds) > TIMESTAMP_WINDOW_SECONDS) {
    return false;
  }

  const secrets =
    typeof input.secret === "string" ? [input.secret] : input.secret;
  const sigBuf = Buffer.from(input.signature, "utf8");
  const payload = `${input.timestamp}.${input.body}`;

  let matched = false;

  for (const key of secrets) {
    const expected = createHmac("sha256", key)
      .update(payload)
      .digest("base64url");
    const expectedBuf = Buffer.from(expected, "utf8");

    if (
      expectedBuf.length === sigBuf.length &&
      timingSafeEqual(expectedBuf, sigBuf)
    ) {
      matched = true;
    }
  }

  return matched;
}

/**
 * Validates that a cache tag matches the safe Unicode tag pattern and length limit.
 */
export function isSafeTag(tag: string): boolean {
  return typeof tag === "string" && SAFE_TAG_PATTERN.test(tag);
}

/**
 * Validates an already percent-encoded path against the safe path pattern and length limit.
 */
export function isSafePath(path: string): boolean {
  return (
    typeof path === "string" &&
    path.length >= 1 &&
    path.length <= MAX_PATH_LENGTH &&
    SAFE_PATH_PATTERN.test(path) &&
    !/%(?![0-9A-Fa-f]{2})/.test(path)
  );
}

/**
 * Normalizes and validates a path target, encoding raw Unicode segments without double-encoding.
 *
 * A dynamic pattern without a `type` is invalid, because Next.js does nothing with it. The receiver
 * does not check this: it would reject the other targets of an older sender too.
 */
export function normalizePath(
  // An empty column of a raw SQL row can come here, whatever the types of the caller say.
  target: PathTarget | null | undefined,
): WirePath | null {
  if (target == null) {
    return null;
  }

  const raw = typeof target === "string" ? target : target.path;
  const type = typeof target === "string" ? undefined : target.type;

  if (typeof raw !== "string" || !raw.startsWith("/")) {
    return null;
  }

  let encoded = "";

  for (let i = 0; i < raw.length; ) {
    if (raw[i] === "%") {
      const hex = raw.slice(i + 1, i + 3);

      if (!HEX_PAIR_PATTERN.test(hex)) {
        return null;
      }

      encoded += `%${hex}`;
      i += 3;

      continue;
    }

    const cp = raw.codePointAt(i);

    if (cp === undefined || (cp >= 0xd800 && cp <= 0xdfff)) {
      return null;
    }

    const charLen = cp > 0xffff ? 2 : 1;
    const segment = raw.slice(i, i + charLen);

    i += charLen;

    if (SAFE_PATH_CHAR.test(segment)) {
      encoded += segment;
    } else {
      for (const byte of Buffer.from(segment, "utf8")) {
        encoded += `%${byte.toString(16).toUpperCase().padStart(2, "0")}`;
      }
    }
  }

  if (!isSafePath(encoded)) {
    return null;
  }

  if (!type && DYNAMIC_SEGMENT_PATTERN.test(encoded)) {
    return null;
  }

  return type ? { path: encoded, type } : { path: encoded };
}

/**
 * Identifies a path target. The same path with another `type` is another target.
 */
export function pathKey(path: WirePath): string {
  return `${path.type ?? ""}|${path.path}`;
}

/**
 * Validates, normalizes, and deduplicates tags and paths while preserving first-seen order.
 *
 * A tag that is only in `expire` is added to `tags`, so a receiver that does not know `expire`
 * revalidates it too.
 */
export function normalizeTargets(targets: Targets): {
  batch: WireBatch;
  invalid: string[];
} {
  const tags = new Set<string>();
  const expire = new Set<string>();
  const paths: WirePath[] = [];
  const invalid: string[] = [];
  const seenPaths = new Set<string>();

  for (const tag of targets.tags ?? []) {
    if (!isSafeTag(tag)) {
      invalid.push(String(tag));

      continue;
    }

    tags.add(tag);
  }

  for (const tag of targets.expire ?? []) {
    if (!isSafeTag(tag)) {
      invalid.push(String(tag));

      continue;
    }

    tags.add(tag);
    expire.add(tag);
  }

  for (const target of targets.paths ?? []) {
    const normalized = normalizePath(target);

    if (!normalized) {
      invalid.push(
        typeof target === "string"
          ? target
          : String(JSON.stringify(target)),
      );

      continue;
    }

    const key = pathKey(normalized);

    if (!seenPaths.has(key)) {
      seenPaths.add(key);
      paths.push(normalized);
    }
  }

  return {
    batch: {
      tags: [...tags],
      paths,
      ...(expire.size > 0 && { expire: [...expire] }),
    },
    invalid,
  };
}

const EMPTY_BODY_BYTES = Buffer.byteLength('{"tags":[],"paths":[]}');
const EXPIRE_KEY_BYTES = Buffer.byteLength(',"expire":[]');

/**
 * Splits a normalized batch into chunks bounded by MAX_TARGETS and MAX_BODY_BYTES.
 *
 * A tag that expires is in both lists of its chunk. Each target is measured once, so the time
 * grows with the number of targets and not with its square.
 */
export function chunkBatch(batch: WireBatch): WireBatch[] {
  const expiring = new Set(batch.expire);
  const chunks: WireBatch[] = [];
  let current: WireBatch | undefined;
  let bytes = 0;

  // Counts the target and gives the chunk that has room for it.
  const chunkFor = (
    key: "tags" | "paths",
    target: string | WirePath,
    expires: boolean,
  ): WireBatch => {
    const size = Buffer.byteLength(JSON.stringify(target), "utf8");
    // The commas count too, and so does the `expire` key when the target is the first to need it.
    const cost = (chunk: WireBatch): number =>
      size +
      (chunk[key].length > 0 ? 1 : 0) +
      (expires ? size + (chunk.expire ? 1 : EXPIRE_KEY_BYTES) : 0);

    if (
      !current ||
      current.tags.length + current.paths.length >= MAX_TARGETS ||
      bytes + cost(current) > MAX_BODY_BYTES
    ) {
      current = { tags: [], paths: [] };
      chunks.push(current);
      bytes = EMPTY_BODY_BYTES;
    }

    bytes += cost(current);

    return current;
  };

  for (const tag of batch.tags) {
    const expires = expiring.has(tag);
    const chunk = chunkFor("tags", tag, expires);

    chunk.tags.push(tag);

    if (expires) {
      (chunk.expire ??= []).push(tag);
    }
  }

  for (const path of batch.paths) {
    chunkFor("paths", path, false).paths.push(path);
  }

  return chunks;
}
