import type { HealthRunScope } from "@nexload-sdk/healthcheck";
import type {
  HealthRoute,
  HealthRouteManager,
  HealthRouteOptions,
  HealthRouteProtection,
  MetricsRouteOptions
} from "@nexload-sdk/healthcheck/http";

import { stringifyHealthJson } from "@nexload-sdk/healthcheck";
import {
  toOpenMetricsText,
  toPrometheusText
} from "@nexload-sdk/healthcheck-prometheus";
import { createHealthRoute, createMetricsRoute } from "@nexload-sdk/healthcheck/http";

export type NextHealthRouteProtection = HealthRouteProtection;

export type NextHealthRouteOptions = HealthRouteOptions;

export interface NextMetricsRouteOptions {
  format: "prometheus" | "openmetrics" | "json"
  scope?: HealthRunScope
  protect?: NextHealthRouteProtection
  prefix?: string
  defaultLabels?: Record<string, string>
  /** Label names to write besides the built-in list of `@nexload-sdk/healthcheck-prometheus`. */
  allowedLabels?: readonly string[]
  /** Writes a `# HELP` line for each metric that has a description. */
  includeDescriptions?: boolean
  /** The longest time the run may take. */
  budgetMs?: number
}

/**
 * `createHealthRoute` of `@nexload-sdk/healthcheck/http`. It reads the request before it runs a check, so the route
 * is served at request time, with `cacheComponents` too. It needs no `dynamic` or other segment config.
 */
export const createNextHealthRoute: (
  manager: HealthRouteManager, options: NextHealthRouteOptions
) => HealthRoute = createHealthRoute;

function metricsFormat ({ format, prefix, defaultLabels, allowedLabels, includeDescriptions, }: NextMetricsRouteOptions): Pick<MetricsRouteOptions, "contentType" | "serialize"> {
  const exporter = { prefix, defaultLabels, allowedLabels, includeDescriptions, };

  if (format === "json") {
    return {
      contentType: "application/json; charset=utf-8",
      serialize: (report) => stringifyHealthJson(report),
    };
  }

  if (format === "openmetrics") {
    return {
      contentType: "application/openmetrics-text; version=1.0.0; charset=utf-8",
      serialize: (report) => toOpenMetricsText(
        report, exporter
      ),
    };
  }

  return {
    contentType: "text/plain; version=0.0.4; charset=utf-8",
    serialize: (report) => toPrometheusText(
      report, exporter
    ),
  };
}

/** Serves the report for a monitoring system, at request time like `createNextHealthRoute`. */
export function createNextMetricsRoute (
  manager: HealthRouteManager, options: NextMetricsRouteOptions
): HealthRoute {
  const { scope, protect, budgetMs, } = options;

  return createMetricsRoute(
    manager, { ...metricsFormat(options), scope, protect, budgetMs, }
  );
}
