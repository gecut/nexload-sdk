import dns from "node:dns";
import { Resolver } from "node:dns/promises";
import net from "node:net";

import type {
  HealthCheckDefinition,
  HealthCheckRunResult,
  HealthScope
} from "@nexload-sdk/healthcheck";

import { defineHealthCheck, HEALTH_ERROR_CODES } from "@nexload-sdk/healthcheck";

export function tcpCheck (
  name: string, options: {
    host: string
    port: number
    scopes?: readonly HealthScope[]
    /** Defaults to `{ readiness: true, diagnostics: false }`. */
    critical?: boolean | Partial<Record<HealthScope, boolean>>
    timeoutMs?: number
  }
): HealthCheckDefinition<string> {
  return defineHealthCheck({
    name,
    component: "tcp",
    scopes: options.scopes ?? ["readiness"],
    critical: options.critical ?? { readiness: true, diagnostics: false, },
    timeoutMs: options.timeoutMs,
    async run ({ now, signal, }): Promise<HealthCheckRunResult> {
      const startedAt = now();
      const error = await connectError(
        options.host, options.port, signal
      );

      return {
        status: error ? "unhealthy" : "ok",
        metrics: { latencyMs: now() - startedAt, up: !error, },
        error: error && {
          code: HEALTH_ERROR_CODES.TCP_CONNECT_FAILED,
          message: "TCP connection failed.",
          causeName: error.name,
          causeMessage: error.message,
        },
      };
    },
  });
}

/** Opens a connection and closes it again. Gives the reason when there was none. */
function connectError (
  host: string, port: number, signal: AbortSignal
): Promise<Error | undefined> {
  const aborted = () => new Error("TCP check aborted.");

  if (signal.aborted) return Promise.resolve(aborted());

  return new Promise((resolve) => {
    const socket = net.createConnection({ host, port, });
    const finish = (error?: Error) => {
      signal.removeEventListener(
        "abort", onAbort
      );
      socket.destroy();
      resolve(error);
    };
    const onAbort = () => finish(aborted());

    socket.once(
      "connect", () => finish()
    );
    socket.once(
      "error", finish
    );
    signal.addEventListener(
      "abort", onAbort, { once: true, }
    );
  });
}

export function dnsCheck (
  name: string, options: {
    hostname: string
    recordType?: "A" | "AAAA" | "CNAME" | "TXT" | "MX"
    scopes?: readonly HealthScope[]
    /** Defaults to `{ readiness: true, diagnostics: false }`. */
    critical?: boolean | Partial<Record<HealthScope, boolean>>
    timeoutMs?: number
  }
): HealthCheckDefinition<string> {
  return defineHealthCheck({
    name,
    component: "dns",
    scopes: options.scopes ?? ["readiness"],
    critical: options.critical ?? { readiness: true, diagnostics: false, },
    timeoutMs: options.timeoutMs,
    async run ({ now, signal, }): Promise<HealthCheckRunResult> {
      const startedAt = now();

      try {
        const records = await resolveRecords(
          options.hostname, options.recordType ?? "A", signal
        );
        const recordCount = Array.isArray(records) ? records.length : 1;

        return {
          status: recordCount > 0 ? "ok" : "unhealthy",
          metrics: { latencyMs: now() - startedAt, records: recordCount, },
        };
      } catch (errorValue) {
        const error = errorValue instanceof Error ? errorValue : new Error(String(errorValue));

        return {
          status: "unhealthy",
          metrics: { latencyMs: null, records: 0, },
          error: {
            code: HEALTH_ERROR_CODES.DNS_RESOLVE_FAILED,
            message: "DNS resolution failed.",
            causeName: error.name,
            causeMessage: error.message,
          },
        };
      }
    },
  });
}

/** Uses its own resolver, because `cancel()` ends every query of a resolver, also those of the app. */
async function resolveRecords (
  hostname: string, recordType: string, signal: AbortSignal
): Promise<unknown> {
  signal.throwIfAborted();

  const resolver = new Resolver();
  const cancel = () => resolver.cancel();

  // A new resolver knows the servers of the system, not those that the app has set. `dns.setServers`
  // replaces the functions of the module object, so an imported `getServers` would give the old ones.
  const servers = dns.getServers();

  // `getServers` leaves out the zone of a link-local address, so servers of the system are not copied.
  if (servers.join() !== resolver.getServers().join()) resolver.setServers(servers);

  signal.addEventListener(
    "abort", cancel, { once: true, }
  );

  try {
    return await resolver.resolve(
      hostname, recordType
    );
  } finally {
    signal.removeEventListener(
      "abort", cancel
    );
  }
}
