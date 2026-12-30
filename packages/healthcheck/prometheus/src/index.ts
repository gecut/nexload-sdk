import type { HealthMetric, HealthMetricValue, HealthReport, HealthStatus } from "@nexload-sdk/healthcheck";

export interface PrometheusExportOptions {
  /** First part of every metric name, `"nexload"` by default. Characters a name cannot have become `_`. */
  prefix?: string
  /** Labels of every sample. Only names of the built-in list and of `allowedLabels` are written. */
  defaultLabels?: Record<string, string>
  /**
   * Label names to write besides the built-in list. Every other label is dropped. Samples that are equal
   * without it are written once, and `health_export_dropped_samples` counts the others.
   */
  allowedLabels?: readonly string[]
  /** Writes a `# HELP` line for each metric that has a description. */
  includeDescriptions?: boolean
}

export type OpenMetricsExportOptions = PrometheusExportOptions;

type Format = "prometheus" | "openmetrics";

type MetricType = HealthMetric["type"];

interface Family {
  type: MetricType
  help?: string
  /** The value by label text. */
  samples: Map<string, number>
}

interface Exposition {
  /** The families by the name of their samples. */
  families: Map<string, Family>
  prefix: string
  allowedLabels: ReadonlySet<string>
  /** Labels of every sample, a metric can replace them. */
  labels: Record<string, string | undefined>
  dropped: number
}

const STATUSES: readonly HealthStatus[] = [
  "ok",
  "degraded",
  "unhealthy"
];
const ALLOWED_LABELS = [
  "service",
  "scope",
  "check",
  "component",
  "dependency",
  "runtime",
  "status",
  "error_code",
  "collector",
  "version"
];

/** A name starts with a letter or `_`. */
function validStart (name: string): string {
  return /^(?:\d|$)/.test(name) ? `_${name}` : name;
}

function metricName (
  name: string, prefix: string
): string {
  const normalized = name.replace(
    /[^a-zA-Z0-9_:]/g, "_"
  ).replace(
    /_+/g, "_"
  )
    .replace(
      /^_|_$/g, ""
    )
    .toLowerCase();
  const start = prefix.replace(
    /[^a-zA-Z0-9_:]/g, "_"
  );

  return validStart(start === "" ? normalized : `${start}_${normalized}`);
}

function labelName (name: string): string {
  return validStart(name.replace(
    /[^a-zA-Z0-9_]/g, "_"
  ));
}

function metricValue (value: HealthMetricValue): number | null {
  if (typeof value === "number") return Number.isFinite(value) ? value : null;
  if (typeof value === "boolean") return value ? 1 : 0;
  if (typeof value === "string") return 1;

  return null;
}

function escapeText (value: string): string {
  return value.replaceAll(
    "\\", "\\\\"
  ).replaceAll(
    "\n", "\\n"
  );
}

function escapeQuoted (value: string): string {
  return escapeText(value).replaceAll(
    "\"", "\\\""
  );
}

/** A later label replaces an earlier one. An unset one replaces nothing, and an empty one removes it. */
function labelText (
  { labels: common, allowedLabels, }: Exposition, own: Record<string, string | null | undefined> = {}
): string {
  const written = new Map<string, string>();

  for (const [
    name,
    value
  ] of [
    ...Object.entries(common),
    ...Object.entries(own)
  ]) {
    if (value === undefined || value === null || !allowedLabels.has(name)) continue;

    // Untyped callers also pass numbers, and one of them must not stop the page.
    written.set(
      labelName(name), String(value)
    );
  }

  const sorted = [...written].filter(([, value]) => value !== "").sort((
    [a], [b]
  ) => a.localeCompare(b));

  if (sorted.length === 0) return "";

  return `{${sorted.map(([
    name,
    value
  ]) => `${name}="${escapeQuoted(value)}"`).join(",")}}`;
}

function addMetric (
  exposition: Exposition, metric: Omit<HealthMetric, "labels"> & { labels?: Record<string, string | undefined> }
): void {
  const value = metricValue(metric.value);

  if (value === null) return;

  const name = metricName(
    metric.name, exposition.prefix
  );
  const labels = labelText(
    exposition, metric.labels
  );
  let family = exposition.families.get(name);

  if (!family) {
    family = { type: metric.type, samples: new Map(), };
    exposition.families.set(
      name, family
    );
  }

  family.help ||= metric.description?.replace(
    /\s+/g, " "
  ).trim();

  if (family.samples.has(labels)) {
    exposition.dropped += 1;
  } else {
    family.samples.set(
      labels, value
    );
  }
}

function addStatus (
  exposition: Exposition, metric: { name: string, description: string, labels?: Record<string, string | undefined> }, current: HealthStatus
): void {
  for (const status of STATUSES) {
    addMetric(
      exposition, { ...metric, type: "gauge", value: status === current, labels: { ...metric.labels, status, }, }
    );
  }
}

function collect (
  report: HealthReport, options: PrometheusExportOptions
): Exposition {
  const exposition: Exposition = {
    families: new Map(),
    prefix: options.prefix ?? "nexload",
    allowedLabels: new Set([
      ...ALLOWED_LABELS,
      ...(options.allowedLabels ?? [])
    ]),
    labels: { ...options.defaultLabels, service: report.service.name, scope: report.scope, },
    dropped: 0,
  };

  addStatus(
    exposition, { name: "health.status", description: "Current aggregate health status.", }, report.status
  );

  for (const check of report.checks) {
    const labels = { scope: check.scope, check: check.name, component: check.component, };

    addStatus(
      exposition, {
        name: "health.check.status",
        description: "Current status of a registered health check.",
        labels,
      }, check.status
    );
    addMetric(
      exposition, {
        name: "health.check.duration_milliseconds",
        description: "Duration of a registered health check in milliseconds.",
        type: "gauge",
        value: check.durationMs,
        labels,
      }
    );
  }

  addMetric(
    exposition, {
      name: "health.run.duration_milliseconds",
      description: "Duration of the health report run in milliseconds.",
      type: "gauge",
      value: report.durationMs,
    }
  );

  for (const metric of report.metrics) {
    addMetric(
      exposition, metric
    );
  }

  if (exposition.dropped > 0) {
    const name = "health.export.dropped_samples";

    // A collector metric of this name would hide the count.
    exposition.families.delete(metricName(
      name, exposition.prefix
    ));
    addMetric(
      exposition, {
        name,
        description: "Samples left out because another one has the same name and labels.",
        type: "gauge",
        value: exposition.dropped,
      }
    );
  }

  return exposition;
}

function prometheusType (type: MetricType): string {
  if (type === "counter") return "counter";

  return type === "gauge" || type === "info" ? "gauge" : "untyped";
}

/**
 * OpenMetrics names a counter family without `_total` and an info family without `_info`. A family that
 * cannot follow the rules of its type is `unknown`, because a strict parser refuses the whole page.
 */
function openMetricsFamily (
  name: string, { type, samples, }: Family, taken: Set<string>
): { name: string, type: string } {
  if (type === "gauge") return { name, type, };

  const suffix = type === "counter" ? "_total" : "_info";
  const values = [...samples.values()];
  const allowed = (type === "counter" && values.every((value) => value >= 0))
    || (type === "info" && values.every((value) => value === 1));

  if (!allowed || !name.endsWith(suffix)) return { name, type: "unknown", };

  const base = name.slice(
    0, -suffix.length
  );
  // A counter family can also have a sample with `_created`.
  const names = [
    base,
    `${base}_created`
  ];

  if (base === "" || names.some((reserved) => taken.has(reserved))) return { name, type: "unknown", };

  for (const reserved of names) taken.add(reserved);

  return { name: base, type, };
}

function write (
  { families, }: Exposition, format: Format, includeDescriptions: boolean
): string {
  const taken = new Set(families.keys());
  const escapeHelp = format === "openmetrics" ? escapeQuoted : escapeText;
  const lines: string[] = [];

  for (const [
    sampleName,
    family
  ] of families) {
    const { name, type, } = format === "openmetrics"
      ? openMetricsFamily(
        sampleName, family, taken
      )
      : { name: sampleName, type: prometheusType(family.type), };

    if (includeDescriptions && family.help) lines.push(`# HELP ${name} ${escapeHelp(family.help)}`);

    lines.push(`# TYPE ${name} ${type}`);

    for (const [
      labels,
      value
    ] of family.samples) lines.push(`${sampleName}${labels} ${value}`);
  }

  if (format === "openmetrics") lines.push("# EOF");

  return `${lines.join("\n")}\n`;
}

/** Writes a report in the Prometheus text format 0.0.4: one group of lines per metric, with its `# TYPE`. */
export function toPrometheusText (
  report: HealthReport, options: PrometheusExportOptions = {}
): string {
  return write(
    collect(
      report, options
    ), "prometheus", options.includeDescriptions ?? false
  );
}

/** Writes a report in the OpenMetrics text format 1.0.0, up to and with `# EOF`. */
export function toOpenMetricsText (
  report: HealthReport, options: OpenMetricsExportOptions = {}
): string {
  return write(
    collect(
      report, options
    ), "openmetrics", options.includeDescriptions ?? false
  );
}
