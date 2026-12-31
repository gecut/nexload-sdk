import type { Logger } from "@nexload-sdk/logger";

import type { ConnectionTestResult } from "../../adapter/types.js";

import { type ConnectionTestInput, ConnectionTestResultSchema } from "../../contract/connection-test.js";

/** Longer than API waits for the provider, so that its answer still arrives. */
const TIMEOUT_MS = 15_000;

/** What the answer of API means when it is not a result. */
function refusalCode(status: number): string {
  if (status === 401 || status === 403) return "API_REFUSED_TOKEN";
  if (status === 404) return "API_ROUTE_MISSING";
  if (status === 503) return "API_NOT_CONFIGURED";

  return "API_UNUSABLE_ANSWER";
}

/**
 * Lets API test credentials, because only API can open them and may call a provider. This is the only request that CMS
 * sends, and it goes to the project's own API. It never throws: an API that does not answer is an `unknown` result.
 */
export async function runConnectionTest(input: ConnectionTestInput, options: { url: string; serviceToken: string; logger: Logger }): Promise<ConnectionTestResult> {
  const unknown = (code: string, fields: { err?: unknown; statusCode?: number }): ConnectionTestResult => {
    options.logger.warn(
      { event: "payment.connection.test_failed", provider: input.type, code, ...fields, outcome: "failure" },
      "API gave no result for the connection test; check the url of connectionTest and the serviceToken of API",
    );

    return { status: "unknown", code };
  };

  try {
    const response = await fetch(options.url, {
      method: "POST",
      headers: { Authorization: `Bearer ${options.serviceToken}`, "Content-Type": "application/json" },
      body: JSON.stringify(input),
      // The token goes to no other address than this one.
      redirect: "manual",
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });

    if (response.status !== 200) return unknown(refusalCode(response.status), { statusCode: response.status });

    const result = ConnectionTestResultSchema.safeParse(await response.json().catch(() => undefined));

    return result.success ? result.data : unknown("API_UNUSABLE_ANSWER", { statusCode: response.status });
  } catch (error) {
    return unknown("API_UNREACHABLE", { err: error });
  }
}
