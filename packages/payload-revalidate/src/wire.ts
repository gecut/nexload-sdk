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
 */
export function normalizePath(target: PathTarget): WirePath | null {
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

  return type ? { path: encoded, type } : { path: encoded };
}

/**
 * Validates, normalizes, and deduplicates tags and paths while preserving first-seen order.
 */
export function normalizeTargets(targets: Targets): {
  batch: WireBatch;
  invalid: string[];
} {
  const tags: string[] = [];
  const paths: WirePath[] = [];
  const invalid: string[] = [];
  const seenTags = new Set<string>();
  const seenPaths = new Set<string>();

  for (const tag of targets.tags ?? []) {
    if (!isSafeTag(tag)) {
      invalid.push(String(tag));

      continue;
    }

    if (!seenTags.has(tag)) {
      seenTags.add(tag);
      tags.push(tag);
    }
  }

  for (const target of targets.paths ?? []) {
    const normalized = normalizePath(target);

    if (!normalized) {
      invalid.push(
        typeof target === "string" ? target : JSON.stringify(target),
      );

      continue;
    }

    const key = `${normalized.type ?? ""}|${normalized.path}`;

    if (!seenPaths.has(key)) {
      seenPaths.add(key);
      paths.push(normalized);
    }
  }

  return { batch: { tags, paths }, invalid };
}

function fitsInBatch(batch: WireBatch): boolean {
  return (
    batch.tags.length + batch.paths.length <= MAX_TARGETS &&
    Buffer.byteLength(JSON.stringify(batch), "utf8") <= MAX_BODY_BYTES
  );
}

/**
 * Splits a normalized batch into chunks bounded by MAX_TARGETS and MAX_BODY_BYTES.
 */
export function chunkBatch(batch: WireBatch): WireBatch[] {
  if (batch.tags.length === 0 && batch.paths.length === 0) {
    return [];
  }

  const chunks: WireBatch[] = [];
  let current: WireBatch = { tags: [], paths: [] };

  const flushCurrent = () => {
    if (current.tags.length > 0 || current.paths.length > 0) {
      chunks.push(current);
      current = { tags: [], paths: [] };
    }
  };

  for (const tag of batch.tags) {
    current.tags.push(tag);
    if (current.tags.length + current.paths.length > 1 && !fitsInBatch(current)) {
      current.tags.pop();
      flushCurrent();
      current.tags.push(tag);
    }
  }

  for (const path of batch.paths) {
    current.paths.push(path);
    if (current.tags.length + current.paths.length > 1 && !fitsInBatch(current)) {
      current.paths.pop();
      flushCurrent();
      current.paths.push(path);
    }
  }

  flushCurrent();

  return chunks;
}
