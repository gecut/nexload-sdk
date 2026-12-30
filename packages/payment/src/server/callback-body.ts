/** Largest callback body that is read. Forms of payment providers are a few hundred bytes. */
export const MAX_CALLBACK_BODY_BYTES = 65_536;

/** A callback sent more than `MAX_CALLBACK_BODY_BYTES`. */
export class CallbackBodyTooLargeError extends Error {
  readonly code = "CALLBACK_BODY_TOO_LARGE";

  constructor() {
    super(`The callback body is over ${MAX_CALLBACK_BODY_BYTES} bytes`);
    this.name = "CallbackBodyTooLargeError";
  }
}

/** Gives a stream up without waiting for its source. */
function discard(stream: { cancel(): Promise<void> }): void {
  // Nothing is logged here: the caller reports why the body was refused, and a source that fails to stop changes nothing.
  stream.cancel().catch(() => {});
}

/** Reads the whole body. Rejects when it is over the limit, and with the reason of `signal` when that aborts. */
async function readBody(body: ReadableStream<Uint8Array>, signal: AbortSignal): Promise<Uint8Array<ArrayBuffer>> {
  const reader = body.getReader();
  const chunks: Uint8Array[] = [];
  let size = 0;
  const onAbort = () => {
    // Also ends a pending `read()`.
    discard(reader);
  };

  signal.addEventListener("abort", onAbort, { once: true });
  try {
    for (;;) {
      signal.throwIfAborted();

      const { done, value } = await reader.read();

      signal.throwIfAborted();
      if (done) break;

      size += value.byteLength;
      if (size > MAX_CALLBACK_BODY_BYTES) {
        discard(reader);
        throw new CallbackBodyTooLargeError();
      }
      chunks.push(value);
    }
  } finally {
    signal.removeEventListener("abort", onAbort);
  }

  const bytes = new Uint8Array(size);
  let offset = 0;

  for (const chunk of chunks) {
    bytes.set(chunk, offset);
    offset += chunk.byteLength;
  }

  return bytes;
}

/**
 * The callback request with its body in memory, so an adapter never waits for the sender and never holds a large body.
 * The callback route is public. A request without a body, or whose body the host has read already, passes unchanged.
 */
export async function readCallbackRequest(request: Request, signal: AbortSignal): Promise<Request> {
  const { body } = request;

  if (!body || request.bodyUsed || body.locked) return request;
  if (Number(request.headers.get("content-length")) > MAX_CALLBACK_BODY_BYTES) {
    discard(body);
    throw new CallbackBodyTooLargeError();
  }

  const bytes = await readBody(body, signal);

  return new Request(request.url, { method: request.method, headers: request.headers, body: bytes });
}
