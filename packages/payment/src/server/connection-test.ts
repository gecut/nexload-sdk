import { adapterErrorFields } from "@nexload-sdk/plugin-kit/api";
import { constantTimeEqual } from "@nexload-sdk/plugin-kit/cms";

import type { ConnectionTestResult } from "../adapter/types.js";

import { type ConnectionTestInput, ConnectionTestInputSchema, ConnectionTestResultSchema } from "../contract/connection-test.js";
import { isPaymentError } from "../core/errors.js";
import { readCallbackRequest } from "./callback-body.js";
import { UnusableAnswerError } from "./report.js";
import { credentialsFor, isTimeout, type ServerRuntime, withDeadline } from "./runtime.js";

/** Longest wait for the provider: an admin waits for the answer, and CMS gives up after 15 s. */
const MAX_TEST_MS = 10_000;

const BEARER = /^Bearer\s+(.+)$/i;

/** Asks the provider. Throws when it gave no usable answer. */
async function ask(runtime: ServerRuntime, { type, mode, sealedCredentials }: ConnectionTestInput): Promise<ConnectionTestResult> {
  const adapter = runtime.adapters.get(type);

  if (!adapter) return { status: "unknown", code: "METHOD_UNAVAILABLE" };
  if (!adapter.testConnection) return { status: "unknown", code: "TEST_NOT_SUPPORTED" };

  let credentials: Record<string, unknown>;

  try {
    credentials = await credentialsFor(runtime, adapter, sealedCredentials);
  } catch (error) {
    // Handled: the code is the result. Any other error may quote secret material, so it does not leave here.
    return { status: "failed", code: isPaymentError(error) ? error.code : "INVALID_CREDENTIALS" };
  }
  // `start` refuses them too, whatever the provider says.
  if (mode === "live" && adapter.descriptor.testCredentials?.(credentials) === true) return { status: "failed", code: "TEST_CREDENTIALS_IN_LIVE" };

  const test = adapter.testConnection.bind(adapter);
  const answer = await withDeadline(Math.min(MAX_TEST_MS, runtime.adapterTimeoutMs), (signal) =>
    test({ credentials, mode, callbackUrl: runtime.callbackUrl, fetch: runtime.fetch, signal, logger: runtime.log.child({ provider: type }) }),
  );
  const result = ConnectionTestResultSchema.safeParse(answer);

  if (!result.success) throw new UnusableAnswerError();

  return result.data;
}

/** `testConnection`: whether a provider accepts credentials. It never throws and writes one log line. */
export function createConnectionTester(runtime: ServerRuntime): (input: ConnectionTestInput) => Promise<ConnectionTestResult> {
  return async (input) => {
    const startedAt = performance.now();
    let result: ConnectionTestResult;
    let error: ReturnType<typeof adapterErrorFields> | undefined;

    try {
      result = await ask(runtime, input);
    } catch (thrown) {
      // Handled: no answer says nothing about the credentials.
      error = adapterErrorFields(thrown);
      result = { status: "unknown", code: isTimeout(thrown) ? "GATEWAY_TIMEOUT" : (error.code ?? "GATEWAY_ERROR") };
    }

    const isOk = result.status === "ok";

    runtime.log[isOk ? "info" : "warn"](
      {
        event: "payment.connection.tested",
        provider: input.type,
        mode: input.mode,
        status: result.status,
        ...(result.code === undefined ? {} : { code: result.code }),
        ...(error ? { error } : {}),
        durationMs: Math.round(performance.now() - startedAt),
        outcome: isOk ? "success" : "failure",
      },
      isOk ? "The provider accepted the credentials" : "The connection test did not succeed",
    );

    return result;
  };
}

const answer = (status: number, body: unknown): Response => Response.json(body, { status, headers: { "Cache-Control": "no-store" } });

/**
 * `handleConnectionTest(request)`: the route behind the "Test connection" button. CMS calls it with the service token,
 * because it cannot open credentials. The body is read only after the token was checked.
 */
export function createConnectionTestHandler(
  runtime: ServerRuntime,
  serviceToken: string | undefined,
  test: (input: ConnectionTestInput) => Promise<ConnectionTestResult>,
): (request: Request) => Promise<Response> {
  return async (request) => {
    if (serviceToken === undefined) {
      runtime.log.error({ event: "payment.connection.test_misconfigured", outcome: "failure" }, "The connection test route needs the serviceToken option of createPaymentServer");

      return answer(503, { code: "NOT_CONFIGURED" });
    }

    const token = BEARER.exec(request.headers.get("authorization") ?? "")?.[1]?.trim();

    if (token === undefined || !(await constantTimeEqual(token, serviceToken))) {
      runtime.log.warn({ event: "payment.connection.test_refused", outcome: "failure" }, "Connection test refused: missing or wrong service token");

      return answer(401, { code: "UNAUTHORIZED" });
    }

    const input = ConnectionTestInputSchema.safeParse(await readJson(request, runtime.cmsTimeoutMs));

    if (!input.success) {
      runtime.log.debug({ event: "payment.connection.test_input_rejected", outcome: "failure" }, "Connection test refused: invalid input");

      return answer(400, { code: "INVALID_INPUT" });
    }

    return answer(200, await test(input.data));
  };
}

/** The JSON body, or undefined when there is none that can be read in time. */
async function readJson(request: Request, timeoutMs: number): Promise<unknown> {
  try {
    return await (await readCallbackRequest(request, AbortSignal.timeout(timeoutMs))).json();
  } catch {
    // Handled: the caller answers 400 and logs that.
    return undefined;
  }
}
