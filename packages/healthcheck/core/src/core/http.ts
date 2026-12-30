import type {
  HealthHttpStatusPolicy,
  HealthReport,
  HealthStatus
} from "./types.js";

export const DEFAULT_HTTP_STATUS_POLICY: HealthHttpStatusPolicy = {
  ok: 200,
  degraded: 200,
  unhealthy: 503,
};

/** Refuses traffic when a critical check is not `ok`. A failed optional check keeps 200, see `reportToHttpStatus`. */
export const STRICT_READINESS_HTTP_STATUS_POLICY: HealthHttpStatusPolicy = {
  ok: 200,
  degraded: 503,
  unhealthy: 503,
  nonCritical: 200,
};

/** Maps a status alone. It cannot see which checks failed, so it does not use `nonCritical`. */
export function statusToHttpStatus (
  status: HealthStatus, policy: HealthHttpStatusPolicy = DEFAULT_HTTP_STATUS_POLICY
): number {
  return policy[status];
}

/** Maps a report, and tells a failed optional check from a degraded critical one. */
export function reportToHttpStatus (
  report: Pick<HealthReport, "status" | "summary">, policy: HealthHttpStatusPolicy = DEFAULT_HTTP_STATUS_POLICY
): number {
  if (report.status === "degraded" && report.summary.criticalFailed === 0) {
    return policy.nonCritical ?? policy.degraded;
  }

  return statusToHttpStatus(
    report.status, policy
  );
}
