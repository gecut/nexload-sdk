import type { PayloadRequest } from "payload";

import { createFrameworkError } from "../errors/built-in-errors.js";

/** Throws a `CMSOperationError` for a fault of the request. Any other error is a failure of the server. */
export async function readRequestInput (
  req: PayloadRequest,
  maxBodyBytes: number
): Promise<unknown> {
  const contentLengthHeader = req.headers.get("content-length");

  if (contentLengthHeader !== null) {
    const contentLength = Number(contentLengthHeader.trim());

    if (Number.isFinite(contentLength) && contentLength > maxBodyBytes) {
      throw createFrameworkError(
        "PAYLOAD_TOO_LARGE", "Request payload exceeds size limit."
      );
    }
  }

  let body: string;
  const rawBody = req.body as unknown;

  if (
    rawBody !== null
    && rawBody !== undefined
    && typeof (rawBody as { getReader?: unknown }).getReader === "function"
  ) {
    body = await readBodyStream(rawBody as ReadableStream<Uint8Array>, maxBodyBytes);
  } else {
    const readText = req.text as unknown;

    if (typeof readText !== "function") {
      throw createFrameworkError(
        "BAD_REQUEST", "Request body is unavailable."
      );
    }

    body = await (readText as () => Promise<string>).call(req);
    const bodyBytes = typeof Buffer !== "undefined"
      ? Buffer.byteLength(body, "utf8")
      : new TextEncoder().encode(body).byteLength;

    if (bodyBytes > maxBodyBytes) {
      throw createFrameworkError(
        "PAYLOAD_TOO_LARGE", "Request payload exceeds size limit."
      );
    }
  }

  if (body.length === 0) {
    return undefined;
  }

  const contentType = req.headers.get("Content-Type");

  if (
    contentType === null
    || !contentType.toLowerCase().startsWith("application/json")
  ) {
    throw createFrameworkError(
      "UNSUPPORTED_MEDIA_TYPE", "Content-Type must be application/json."
    );
  }

  try {
    return JSON.parse(body) as unknown;
  } catch (error) {
    throw createFrameworkError(
      "BAD_REQUEST", "Malformed JSON request body.", { cause: error, }
    );
  }
}

async function readBodyStream (
  bodyStream: ReadableStream<Uint8Array>,
  maxBodyBytes: number
): Promise<string> {
  const reader = bodyStream.getReader();
  const chunks: Uint8Array[] = [];
  let totalBytes = 0;

  try {
    for (;;) {
      const { done, value } = await reader.read();

      if (done) {
        break;
      }

      const chunkBytes = toUint8Array(value);
      totalBytes += chunkBytes.byteLength;

      if (totalBytes > maxBodyBytes) {
        try {
          await reader.cancel();
        } catch {
          // Ignore stream cancellation errors
        }
        throw createFrameworkError(
          "PAYLOAD_TOO_LARGE", "Request payload exceeds size limit."
        );
      }

      chunks.push(chunkBytes);
    }
  } finally {
    try {
      reader.releaseLock();
    } catch {
      // Ignored
    }
  }

  if (chunks.length === 0) {
    return "";
  }

  if (chunks.length === 1) {
    return new TextDecoder().decode(chunks[0]);
  }

  const totalLength = chunks.reduce((acc, chunk) => acc + chunk.byteLength, 0);
  const fullBuffer = new Uint8Array(totalLength);
  let offset = 0;

  for (const chunk of chunks) {
    fullBuffer.set(chunk, offset);
    offset += chunk.byteLength;
  }

  return new TextDecoder().decode(fullBuffer);
}

function toUint8Array (value: unknown): Uint8Array {
  if (value instanceof Uint8Array) {
    return value;
  }

  if (typeof value === "string") {
    return new TextEncoder().encode(value);
  }

  if (ArrayBuffer.isView(value)) {
    return new Uint8Array(value.buffer, value.byteOffset, value.byteLength);
  }

  if (value instanceof ArrayBuffer) {
    return new Uint8Array(value);
  }

  throw createFrameworkError(
    "BAD_REQUEST", "Unsupported request body chunk."
  );
}
