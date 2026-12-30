import type { Payload } from "payload";

import type {
  HealthCheckDefinition,
  HealthMetrics,
  HealthScope
} from "@nexload-sdk/healthcheck";

import { defineHealthCheck, HEALTH_ERROR_CODES } from "@nexload-sdk/healthcheck";

export interface PayloadHealthCheckOptions {
  /** Defaults to `"payload"`. Give each check of a manager its own name. */
  name?: string
  collection: string
  limit?: number
  timeoutMs?: number
  where?: Record<string, unknown>
  depth?: number
  /** Without it, the query makes no count and `totalDocs` is `null`. */
  expectedMinDocuments?: number
  scopes?: readonly HealthScope[]
  /** Defaults to `{ readiness: true, diagnostics: false }`. */
  critical?: boolean | Partial<Record<HealthScope, boolean>>
}

type PayloadLike = Pick<Payload, "find">;
type PayloadFindArgs = Parameters<Payload["find"]>[0];

function getTotalDocs (result: unknown): number | null {
  if (result && typeof result === "object" && "totalDocs" in result) {
    const totalDocs = (result as { totalDocs?: unknown }).totalDocs;

    return typeof totalDocs === "number" ? totalDocs : null;
  }

  return null;
}

export function payloadHealthCheck (
  payload: PayloadLike, options: PayloadHealthCheckOptions
): HealthCheckDefinition<string> {
  return defineHealthCheck({
    name: options.name ?? "payload",
    component: "payload",
    scopes: options.scopes ?? ["readiness"],
    critical: options.critical ?? { readiness: true, diagnostics: false, },
    timeoutMs: options.timeoutMs,
    async run (ctx) {
      const startedAt = ctx.now();
      const expectedMin = options.expectedMinDocuments;
      const counted = expectedMin !== undefined;

      try {
        const result = await payload.find({
          collection: options.collection,
          limit: options.limit ?? 1,
          depth: options.depth ?? 0,
          where: options.where as PayloadFindArgs["where"],
          ...(counted ? {} : { pagination: false, }),
        });
        // Without pagination Payload gives the length of the page, not the number of documents.
        const totalDocs = counted ? getTotalDocs(result) : null;
        const ok = !counted || (totalDocs !== null && totalDocs >= expectedMin);
        const metrics: HealthMetrics = {
          latencyMs: ctx.now() - startedAt,
          totalDocs,
          up: ok,
        };

        return {
          status: ok ? "ok" : "unhealthy",
          metrics,
          error: ok
            ? undefined
            : {
              code: HEALTH_ERROR_CODES.PAYLOAD_QUERY_FAILED,
              message: "Payload query did not meet expectations.",
            },
        };
      } catch (errorValue) {
        const error = errorValue instanceof Error ? errorValue : new Error(String(errorValue));

        return {
          status: "unhealthy",
          metrics: {
            latencyMs: ctx.now() - startedAt,
            up: false,
          },
          error: {
            code: HEALTH_ERROR_CODES.PAYLOAD_QUERY_FAILED,
            message: "Payload query failed.",
            causeName: error.name,
            causeMessage: error.message,
          },
        };
      }
    },
  });
}
