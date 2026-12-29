import type { Logger } from "@nexload-sdk/logger";

import { traceHeaders } from "@nexload-sdk/logger";

import type {
  BatchMeta,
  RevalidatorOptions,
  Transport,
  WireBatch,
} from "./types.js";

import {
  SIGNATURE_HEADER,
  signRevalidateRequest,
  TIMESTAMP_HEADER,
} from "./wire.js";

export type SenderOptions = Required<
  Pick<RevalidatorOptions, "endpoint" | "timeoutMs" | "retries">
> & {
  url: string;
  secret?: string;
  logger: Logger;
};

export type RevalidateRequestError = Error & { status?: number };

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function isRetryableStatus(status: number): boolean {
  return status === 408 || status === 429 || status >= 500;
}

function backoffMs(retryNumber: number): number {
  return 200 * 2 ** (retryNumber - 1) + Math.floor(Math.random() * 101);
}

function buildTargetUrl(baseUrl: string, endpoint: string): string {
  const normalizedBase = baseUrl.replace(/\/+$/, "");
  const normalizedEndpoint = endpoint.startsWith("/")
    ? endpoint
    : `/${endpoint}`;

  return `${normalizedBase}${normalizedEndpoint}`;
}

function createStatusError(
  message: string,
  status?: number,
  cause?: unknown,
): RevalidateRequestError {
  const error = new Error(
    message,
    cause !== undefined ? { cause } : undefined,
  ) as RevalidateRequestError;

  error.status = status;

  return error;
}

/**
 * Creates an HTTP transport that signs, posts, and retries revalidation batches.
 */
export function createSender(options: SenderOptions): Transport {
  const targetUrl = buildTargetUrl(options.url, options.endpoint);
  const maxAttempts = Math.max(1, 1 + options.retries);

  return async (batch: WireBatch, meta?: BatchMeta): Promise<void> => {
    const body = JSON.stringify(batch);
    const tagCount = batch.tags.length;
    const pathCount = batch.paths.length;

    for (let attempt = 1; attempt <= maxAttempts; attempt++) {
      const headers: Record<string, string> = {
        "content-type": "application/json",
        ...traceHeaders(),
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

      const start = Date.now();

      try {
        const res = await fetch(targetUrl, {
          method: "POST",
          headers,
          body,
          redirect: "manual",
          signal: AbortSignal.timeout(options.timeoutMs),
        });
        const durationMs = Date.now() - start;

        if (res.ok) {
          await res.body?.cancel();
          options.logger.info(
            {
              event: "revalidate.request.sent",
              ...meta,
              attempt,
              durationMs,
              outcome: "ok",
              tagCount,
              pathCount,
            },
            "revalidate.request.sent",
          );

          return;
        }

        await res.body?.cancel();

        const err = createStatusError(
          `Revalidate request failed with status ${res.status}`,
          res.status,
        );

        if (isRetryableStatus(res.status) && attempt < maxAttempts) {
          options.logger.warn(
            {
              event: "revalidate.request.retried",
              ...meta,
              attempt,
              durationMs,
              outcome: "retry",
              tagCount,
              pathCount,
              status: res.status,
              err,
            },
            "revalidate.request.retried",
          );
          await sleep(backoffMs(attempt));

          continue;
        }

        options.logger.error(
          {
            event: "revalidate.request.failed",
            ...meta,
            attempt,
            durationMs,
            outcome: "failed",
            tagCount,
            pathCount,
            status: res.status,
            err,
          },
          "revalidate.request.failed",
        );

        throw err;
      } catch (cause) {
        if (
          cause instanceof Error &&
          "status" in cause &&
          typeof (cause as RevalidateRequestError).status === "number"
        ) {
          throw cause;
        }

        const durationMs = Date.now() - start;
        const message =
          cause instanceof Error ? cause.message : String(cause);
        const err = createStatusError(message, undefined, cause);

        if (attempt < maxAttempts) {
          options.logger.warn(
            {
              event: "revalidate.request.retried",
              ...meta,
              attempt,
              durationMs,
              outcome: "retry",
              tagCount,
              pathCount,
              err,
            },
            "revalidate.request.retried",
          );
          await sleep(backoffMs(attempt));

          continue;
        }

        options.logger.error(
          {
            event: "revalidate.request.failed",
            ...meta,
            attempt,
            durationMs,
            outcome: "failed",
            tagCount,
            pathCount,
            err,
          },
          "revalidate.request.failed",
        );

        throw err;
      }
    }
  };
}
