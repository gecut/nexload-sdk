import type { PayloadRequest } from "payload";

import { createFrameworkError } from "../errors/built-in-errors.js";

/** Throws a `CMSOperationError` for a fault of the request. Any other error is a failure of the server. */
export async function readRequestInput (
  req: PayloadRequest,
  maxBodyBytes: number,
  name: string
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

  if (req.bodyUsed || (rawBody as { locked?: unknown } | null | undefined)?.locked === true) {
    throw new Error(`The request body was already read before operation "${name}". An access function must not read req; use req.clone() or check the input in the handler.`);
  }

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

    try {
      body = await (readText as () => Promise<string>).call(req);
    } catch (error) {
      throw createUnreadableBodyError(error);
    }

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

  const [mediaType, ] = (req.headers.get("Content-Type") ?? "").split(
    ";", 1
  );

  if (mediaType?.trim().toLowerCase() !== "application/json") {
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
      const chunk = await readChunk(reader);

      if (chunk.done) {
        break;
      }

      const chunkBytes = toUint8Array(chunk.value);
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

async function readChunk (reader: ReadableStreamDefaultReader<Uint8Array>) {
  try {
    return await reader.read();
  } catch (error) {
    throw createUnreadableBodyError(error);
  }
}

/** The client went away or the connection broke while the body was on its way. */
function createUnreadableBodyError (cause: unknown) {
  return createFrameworkError(
    "BAD_REQUEST", "Request body could not be read.", { cause, }
  );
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
