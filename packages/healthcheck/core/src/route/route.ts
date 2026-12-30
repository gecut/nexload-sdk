import type {
  HealthHttpStatusPolicy,
  HealthManager,
  HealthReport,
  HealthRunScope,
  HealthScope
} from "../core/types.js";
import type { HealthRouteProtection, RouteRefusal } from "./protection.js";

import { assertDuration, invalidConfig } from "../core/config.js";
import { DEFAULT_HTTP_STATUS_POLICY, reportToHttpStatus } from "../core/http.js";
import { stringifyHealthJson } from "../core/serializers.js";
import { createRouteGuard } from "./protection.js";

/** Web-standard handlers. They fit a Next.js route file and the `routes` of `Bun.serve`. */
export interface HealthRoute {
  GET: (request: Request) => Promise<Response>
  /** The status and headers of `GET` without a body. */
  HEAD: (request: Request) => Promise<Response>
}

export type HealthRouteManager = Pick<HealthManager, "run">;

export interface HealthRouteOptions {
  scope: HealthScope
  format?: "json" | "summary"
  httpStatus?: HealthHttpStatusPolicy
  /** For the `json` format. */
  includeDetails?: boolean | ((request: Request) => boolean)
  protect?: HealthRouteProtection
  /** Added to the answer. `cache-control` is always `no-store`. */
  headers?: HeadersInit | ((report: HealthReport) => HeadersInit)
  cache?: "no-store"
  /**
   * The longest time the run may take. Checks that are still pending are reported as `CHECK_TIMEOUT`.
   * Keep it below the time limit of the probe that calls the route.
   */
  budgetMs?: number
}

export interface MetricsRouteOptions {
  contentType: string
  serialize: (report: HealthReport) => string
  /** `"all"` by default. */
  scope?: HealthRunScope
  protect?: HealthRouteProtection
  /** The longest time the run may take. */
  budgetMs?: number
}

interface RouteAnswer {
  status: number
  headers: Headers
  body: () => string
}

const JSON_CONTENT_TYPE = "application/json; charset=utf-8";
const NO_STORE = { "cache-control": "no-store, max-age=0", };
const PRINTABLE_ASCII = /^[ -~]*$/;

/** A header holds ASCII text only, and a name may be in any script. */
function headerText (value: string): string {
  return PRINTABLE_ASCII.test(value) ? value : encodeURIComponent(value);
}

function reportHeaders (
  { status, scope, durationMs, service, }: HealthReport, contentType: string
): Headers {
  const headers = new Headers({
    "content-type": contentType,
    "x-health-status": status,
    "x-health-scope": scope,
    "x-health-duration-ms": durationMs.toFixed(2),
    "x-health-service": headerText(service.name),
  });

  if (service.instanceId) {
    headers.set(
      "x-health-instance", headerText(service.instanceId)
    );
  }

  return headers;
}

function summaryBody ({ status, scope, observedAt, durationMs, summary, }: HealthReport): string {
  return JSON.stringify({ status, scope, observedAt, durationMs, summary, });
}

function refusalAnswer ({ status, code, message, challenge, }: RouteRefusal): RouteAnswer {
  const headers = new Headers({ "content-type": JSON_CONTENT_TYPE, });

  if (challenge) {
    headers.set(
      "www-authenticate", challenge
    );
  }

  return { status, headers, body: () => JSON.stringify({ code, message, }), };
}

function createRoute (
  protect: HealthRouteProtection | undefined, answer: (request: Request) => Promise<RouteAnswer>
): HealthRoute {
  const guard = createRouteGuard(protect);

  async function handle (
    request: Request, head: boolean
  ): Promise<Response> {
    // Keep this read first, and do not catch around it. A framework that renders routes ahead of time,
    // such as Next.js, stops the handler here. So no check runs in a build, and no answer is stored.
    const { headers: requestHeaders, } = request;
    const refusal = guard(requestHeaders);
    const { status, headers, body, } = refusal ? refusalAnswer(refusal) : await answer(request);

    headers.set(
      "cache-control", NO_STORE["cache-control"]
    );

    return new Response(
      head ? null : body(), { status, headers, }
    );
  }

  return {
    GET: (request) => handle(
      request, false
    ),
    HEAD: (request) => handle(
      request, true
    ),
  };
}

/**
 * Serves the report of a scope. The handler reads the headers of the request before it does anything else, so
 * Next.js serves the route at request time, with `cacheComponents` too, and no segment config is needed.
 */
export function createHealthRoute (
  manager: HealthRouteManager, options: HealthRouteOptions
): HealthRoute {
  const { scope, budgetMs, httpStatus = DEFAULT_HTTP_STATUS_POLICY, includeDetails = false, } = options;

  assertDuration(
    "budgetMs", budgetMs
  );

  if (options.cache !== undefined && options.cache !== "no-store") {
    throw invalidConfig("Health routes only support cache: no-store.");
  }

  return createRoute(
    options.protect, async (request) => {
      const report = await (budgetMs === undefined
        ? manager.run(scope)
        : manager.run(
          scope, { budgetMs, }
        ));
      const headers = reportHeaders(
        report, JSON_CONTENT_TYPE
      );
      const added = typeof options.headers === "function" ? options.headers(report) : options.headers;

      new Headers(added).forEach((
        value, name
      ) => headers.set(
        name, value
      ));

      return {
        status: reportToHttpStatus(
          report, httpStatus
        ),
        headers,
        body: () => options.format === "summary"
          ? summaryBody(report)
          : stringifyHealthJson(
            report, { includeDetails: typeof includeDetails === "function" ? includeDetails(request) : includeDetails, }
          ),
      };
    }
  );
}

/** Serves a report for a monitoring system. The status is `200` for every report: `x-health-status` tells its state. */
export function createMetricsRoute (
  manager: HealthRouteManager, options: MetricsRouteOptions
): HealthRoute {
  const { scope = "all", budgetMs, contentType, serialize, } = options;

  assertDuration(
    "budgetMs", budgetMs
  );

  return createRoute(
    options.protect, async () => {
      const report = await manager.run(
        scope, { profile: "monitoring", ...(budgetMs === undefined ? {} : { budgetMs, }), }
      );

      return {
        status: 200,
        headers: reportHeaders(
          report, contentType
        ),
        body: () => serialize(report),
      };
    }
  );
}
