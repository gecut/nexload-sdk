import type {
  HealthMetric,
  HealthMetricValue,
  HealthReport
} from "@nexload-sdk/healthcheck";

export interface OtelMetricRecord {
  name: string
  /** `true` is 1 and `false` is 0. A metric without a finite number has no record. */
  value: number
  attributes: Record<string, string | number | boolean>
  unit?: string
  type?: HealthMetric["type"]
  observedAt: string
}

function metricValue (value: HealthMetricValue): number | null {
  if (typeof value === "boolean") return value ? 1 : 0;

  return typeof value === "number" && Number.isFinite(value) ? value : null;
}

function statusValue (status: string): number {
  if (status === "ok") return 1;
  if (status === "degraded") return 0.5;

  return 0;
}

export function toOtelResourceAttributes (report: HealthReport): Record<string, string | number | boolean> {
  return {
    "service.name": report.service.name,
    "service.version": report.service.version ?? "unknown",
    "deployment.environment.name": report.service.environment ?? report.environment?.name ?? "unknown",
    "service.instance.id": report.service.instanceId ?? "unknown",
    "process.runtime.name": report.runtime.name,
    "process.runtime.version": report.runtime.version ?? "unknown",
    "host.arch": report.runtime.arch ?? "unknown",
    "os.type": report.runtime.platform ?? "unknown",
  };
}

/**
 * The status of the report and of each check is only in the value: 1 for `ok`, 0.5 for `degraded` and 0 for
 * `unhealthy`. So a new status updates the series and does not start another one.
 */
export function toOtelMetricRecords (report: HealthReport): OtelMetricRecord[] {
  const records: OtelMetricRecord[] = [
    {
      name: "health.status",
      value: statusValue(report.status),
      unit: "state",
      type: "gauge",
      observedAt: report.observedAt,
      attributes: {
        service: report.service.name,
        scope: report.scope,
      },
    },
    {
      name: "health.run.duration_ms",
      value: report.durationMs,
      unit: "milliseconds",
      type: "gauge",
      observedAt: report.observedAt,
      attributes: {
        service: report.service.name,
        scope: report.scope,
      },
    }
  ];

  for (const check of report.checks) {
    records.push({
      name: "health.check.status",
      value: statusValue(check.status),
      unit: "state",
      type: "gauge",
      observedAt: check.observedAt,
      attributes: {
        service: report.service.name,
        scope: String(check.scope),
        check: check.name,
        critical: check.critical,
      },
    });
    records.push({
      name: "health.check.duration_ms",
      value: check.durationMs,
      unit: "milliseconds",
      type: "gauge",
      observedAt: check.observedAt,
      attributes: {
        service: report.service.name,
        scope: String(check.scope),
        check: check.name,
      },
    });
  }

  for (const metric of report.metrics) {
    const value = metricValue(metric.value);

    if (value === null) continue;

    records.push({
      name: metric.name,
      value,
      unit: metric.unit,
      type: metric.type,
      observedAt: metric.observedAt ?? report.observedAt,
      attributes: {
        service: report.service.name,
        scope: report.scope,
        ...metric.labels,
      },
    });
  }

  return records;
}
