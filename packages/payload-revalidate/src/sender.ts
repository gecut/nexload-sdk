import type { Logger } from "@nexload-sdk/logger";

import { TRACE_HEADER, traceHeaders } from "@nexload-sdk/logger";

import type { RevalidatorOptions, Transport } from "./types.js";

import {
  SIGNATURE_HEADER,
  signRevalidateRequest,
  TIMESTAMP_HEADER,
} from "./wire.js";

export type SenderOptions = Required<
  Pick<RevalidatorOptions, "endpoint" | "timeoutMs">
> & {
  url: string;
  secret?: string;
  logger: Logger;
};

export type RevalidateRequestError = Error & { status?: number };

/** The longest pause between two attempts, without its random part. */
export const MAX_BACKOFF_MS = 5000;

/**
 * Gives the pause after a failed attempt: it doubles from 200 ms to `MAX_BACKOFF_MS`, plus up to 100 ms at random.
 */
export function backoffMs(attempt: number): number {
  return (
    Math.min(200 * 2 ** (attempt - 1), MAX_BACKOFF_MS) +
    Math.floor(Math.random() * 101)
  );
}

/** The characters that `fetch` accepts in the value of a header. */
const HEADER_VALUE = /^[\t\x20-\x7E\x80-\xFF]*$/;

/**
 * Gives the trace header, or nothing when the ID cannot be a header value. `fetch` would refuse the request each time,
 * and with it the targets of all other changes in it.
 */
function safeTraceHeaders(): Record<string, string> {
  const headers = traceHeaders();

  return HEADER_VALUE.test(headers[TRACE_HEADER] ?? "") ? headers : {};
}

export function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function isRetryableStatus(status: number): boolean {
  return status === 408 || status === 429 || status >= 500;
}

function buildTargetUrl(baseUrl: string, endpoint: string): string {
  const normalizedBase = baseUrl.replace(/\/+$/, "");
  const normalizedEndpoint = endpoint.startsWith("/")
    ? endpoint
    : `/${endpoint}`;

  return `${normalizedBase}${normalizedEndpoint}`;
}

function createStatusError(status: number): RevalidateRequestError {
  return Object.assign(
    new Error(`Revalidate request failed with status ${status}`),
    { status },
  );
}

/** Sends the request and gives the status of the answer. The timer of the deadline ends with it. */
async function post(
  url: string,
  init: { body: string; headers: Record<string, string> },
  timeoutMs: number,
): Promise<number> {
  const controller = new AbortController();
  const timer = setTimeout(() => {
    controller.abort(
      new DOMException(`No answer within ${timeoutMs} ms`, "TimeoutError"),
    );
  }, timeoutMs);

  try {
    const res = await fetch(url, {
      ...init,
      method: "POST",
      redirect: "manual",
      signal: controller.signal,
    });

    // Nobody reads the body. The answer is already known, so a failed cancel does not change it.
    await res.body?.cancel().catch(() => {});

    return res.status;
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Creates an HTTP transport that signs a batch and posts it once. It never rejects because of the request.
 */
export function createSender(options: SenderOptions): Transport {
  const targetUrl = buildTargetUrl(options.url, options.endpoint);

  return async (batch, meta, { attempt, canRetry }) => {
    const body = JSON.stringify(batch);
    const headers: Record<string, string> = {
      "content-type": "application/json",
      ...safeTraceHeaders(),
    };

    if (options.secret) {
      const { timestamp, signature } = signRevalidateRequest({
        body,
        secret: options.secret,
      });

      headers[TIMESTAMP_HEADER] = timestamp;
      headers[SIGNATURE_HEADER] = signature;
    } else {
      headers[TIMESTAMP_HEADER] = String(Math.floor(Date.now() / 1000));
    }

    const start = performance.now();
    let status: number | undefined;
    let error: unknown;

    try {
      status = await post(targetUrl, { body, headers }, options.timeoutMs);
    } catch (cause) {
      error =
        cause instanceof Error
          ? new Error(cause.message, { cause })
          : new Error(String(cause), { cause });
    }

    const fields = {
      ...meta,
      attempt,
      durationMs: Math.round(performance.now() - start),
      tagCount: batch.tags.length,
      pathCount: batch.paths.length,
      ...(status !== undefined && { status }),
    };

    if (status !== undefined && status >= 200 && status < 300) {
      options.logger.info(
        { event: "revalidate.request.sent", ...fields, outcome: "ok" },
        "revalidate.request.sent",
      );

      return { status: "sent" };
    }

    const err = status === undefined ? error : createStatusError(status);
    const isTemporary = status === undefined || isRetryableStatus(status);

    if (isTemporary && canRetry()) {
      options.logger.warn(
        {
          event: "revalidate.request.retried",
          ...fields,
          outcome: "retry",
          err,
        },
        "revalidate.request.retried",
      );
    } else {
      options.logger.error(
        {
          event: "revalidate.request.failed",
          ...fields,
          outcome: "failed",
          err,
        },
        "revalidate.request.failed",
      );
    }

    return { status: isTemporary ? "retry" : "failed", error: err };
  };
}
