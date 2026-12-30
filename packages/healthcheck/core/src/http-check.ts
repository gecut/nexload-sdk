import type {
  HealthCheckDefinition,
  HealthCheckRunResult,
  HealthErrorInfo,
  HealthScope
} from "./core/types.js";

import { defineHealthCheck } from "./core/define.js";
import { HEALTH_ERROR_CODES } from "./core/errors.js";

export interface HttpCheckOptions {
  scopes?: readonly HealthScope[]
  /** Defaults to `{ readiness: true, diagnostics: false }`. */
  critical?: boolean | Partial<Record<HealthScope, boolean>>
  method?: "GET" | "HEAD" | "POST"
  headers?: HeadersInit
  body?: BodyInit | null
  /** Defaults to 200-399. */
  expectedStatus?: number | readonly number[] | { min: number, max: number }
  /** Defaults to `"manual"` when `expectedStatus` accepts a redirect such as 302, else to `"follow"`. */
  redirect?: RequestRedirect
  /** Gets the whole body. `false` and an error both mean `HTTP_BODY_MISMATCH`. */
  validateBody?: (body: string, response: Response) => boolean | Promise<boolean>
  timeoutMs?: number
}

function isExpectedStatus (
  status: number, expected: HttpCheckOptions["expectedStatus"]
): boolean {
  if (!expected) return status >= 200 && status <= 399;
  if (typeof expected === "number") return status === expected;
  if (Array.isArray(expected)) return expected.includes(status);
  if (!("min" in expected)) return false;

  return status >= expected.min && status <= expected.max;
}

/** The statuses that `fetch` follows. A caller who names one of them wants to see it. */
const REDIRECT_STATUSES = [
  301,
  302,
  303,
  307,
  308
];

function redirectMode ({ redirect, expectedStatus, }: HttpCheckOptions): RequestRedirect {
  if (redirect) return redirect;

  return expectedStatus && REDIRECT_STATUSES.some((status) => isExpectedStatus(
    status, expectedStatus
  ))
    ? "manual"
    : "follow";
}

function causeOf (value: unknown): Pick<HealthErrorInfo, "causeName" | "causeMessage"> {
  const error = value instanceof Error ? value : new Error(String(value));

  return { causeName: error.name, causeMessage: error.message, };
}

/** Gives the error to report, or `undefined` when the body is accepted. */
async function bodyError (
  body: string, response: Response, validateBody: NonNullable<HttpCheckOptions["validateBody"]>
): Promise<HealthErrorInfo | undefined> {
  const mismatch = {
    code: HEALTH_ERROR_CODES.HTTP_BODY_MISMATCH,
    message: "HTTP body did not match.",
  };

  try {
    const valid = await validateBody(
      body, response
    );

    return valid ? undefined : mismatch;
  } catch (error) {
    // The dependency did answer, so this is not an unavailable dependency.
    return { ...mismatch, ...causeOf(error), };
  }
}

/**
 * An unread body keeps its connection until garbage collection. Do not await this: when something else
 * holds a clone of the response, the cancel ends only after that clone is read or cancelled too.
 */
async function dropBody (response: Response): Promise<void> {
  try {
    await response.body?.cancel();
  } catch {
    // The check has its answer. A body that fails here has already lost its connection.
  }
}

export function httpCheck (
  name: string, url: string | URL, options: HttpCheckOptions = {}
): HealthCheckDefinition<string> {
  const redirect = redirectMode(options);

  return defineHealthCheck({
    name,
    component: "http",
    scopes: options.scopes ?? ["readiness"],
    critical: options.critical ?? { readiness: true, diagnostics: false, },
    timeoutMs: options.timeoutMs,
    async run (ctx) {
      const startedAt = ctx.now();
      const result = (
        latencyMs: number, statusCode: number | null, responseBytes: number | null, error?: HealthErrorInfo
      ): HealthCheckRunResult => ({
        status: error ? "unhealthy" : "ok",
        metrics: { latencyMs, statusCode, responseBytes, up: !error, },
        error,
      });

      try {
        const response = await fetch(
          url, {
            method: options.method ?? "GET",
            headers: options.headers,
            body: options.body,
            redirect,
            signal: ctx.signal,
          }
        );
        const latencyMs = ctx.now() - startedAt;
        const { status, } = response;

        if (!isExpectedStatus(
          status, options.expectedStatus
        )) {
          void dropBody(response);

          return result(
            latencyMs, status, null, {
              code: HEALTH_ERROR_CODES.HTTP_STATUS_MISMATCH,
              message: "HTTP status did not match.",
            }
          );
        }

        if (!options.validateBody) {
          void dropBody(response);

          return result(
            latencyMs, status, null
          );
        }

        const body = await response.text();

        return result(
          latencyMs, status, new TextEncoder().encode(body).byteLength, await bodyError(
            body, response, options.validateBody
          )
        );
      } catch (error) {
        return result(
          ctx.now() - startedAt, null, null, {
            code: HEALTH_ERROR_CODES.HEALTHCHECK_DEPENDENCY_UNAVAILABLE,
            message: "HTTP dependency is unavailable.",
            ...causeOf(error),
          }
        );
      }
    },
  });
}
