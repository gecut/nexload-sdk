import { adapterErrorFields } from "@nexload-sdk/plugin-kit/api";

import type { ParsedCallback, PaymentAdapter, VerifyResult } from "../adapter/types.js";
import type { AttemptStatus } from "../core/status.js";

import { isPaymentError } from "../core/errors.js";
import { callCms, contextFor, credentialsFor, isTimeout, lacksVerifiedAmount, type ServerRuntime, toReport, withDeadline } from "./runtime.js";

/** The `status` query parameter of the result URL. */
export type CallbackResultStatus = "paid" | "failed" | "cancelled" | "pending" | "error";

/** CMS refused to verify this attempt (unknown id, wrong state): the callback is answered `error`. */
class CallbackRefused extends Error {
  constructor(cause: unknown) {
    super("Callback refused", { cause });
    this.name = "CallbackRefused";
  }
}

type VerifyState = {
  payable: { amount: number; unit: "IRR" | "IRT" };
  methodType: string;
  mode: "sandbox" | "live";
  sealedCredentials: string | null;
  authority: string;
  providerRef?: Record<string, unknown> | undefined;
};

export function resultStatus(status: AttemptStatus): CallbackResultStatus {
  switch (status) {
    case "paid":
      return "paid";
    case "failed":
    case "expired":
    case "rejected":
      return "failed";
    case "cancelled":
      return "cancelled";
    default:
      return "pending";
  }
}

function resultResponse(runtime: ServerRuntime, attemptId: string, status: CallbackResultStatus): Response {
  const location = new URL(runtime.resultUrl);

  location.searchParams.set("attemptId", attemptId);
  location.searchParams.set("status", status);

  return new Response(null, { status: 303, headers: { Location: location.toString(), "Cache-Control": "no-store" } });
}

async function beginVerify(runtime: ServerRuntime, attemptId: string, peek: boolean) {
  try {
    return await callCms(runtime.cms.beginVerify(peek ? { attemptId, peek } : { attemptId }));
  } catch (error) {
    // Translate CMS refusals; the callback boundary logs once.
    throw isPaymentError(error) ? new CallbackRefused(error) : error;
  }
}

/**
 * Verifies with the provider synchronously (spec 7.2 step 8) and records the result. A thrown or
 * timed-out verify is an unknown outcome: it is recorded `retryable`, which leaves the attempt
 * `verifying` for the reconciler, never `failed`.
 */
async function verifyAndRecord(
  runtime: ServerRuntime,
  attemptId: string,
  adapter: PaymentAdapter,
  state: VerifyState,
  callback: ParsedCallback,
): Promise<CallbackResultStatus> {
  const credentials = await credentialsFor(runtime, adapter, state.sealedCredentials);
  const provider = adapter.descriptor.type;
  const startedAt = Date.now();
  let result: VerifyResult;

  try {
    result = await withDeadline(runtime.adapterTimeoutMs, (signal) =>
      adapter.verify(
        contextFor(
          runtime,
          adapter,
          {
            credentials,
            mode: state.mode,
            attempt: { id: attemptId, authority: state.authority, ...(state.providerRef ? { providerRef: state.providerRef } : {}) },
            amount: state.payable,
            callback,
          },
          signal,
        ),
      ),
    );
  } catch (error) {
    // Handled: the money may have moved, so the attempt is left for the reconciler's inquiry.
    runtime.log.warn(
      { event: "payment.provider.verify_failed", error: adapterErrorFields(error), attemptId, provider, durationMs: Date.now() - startedAt, outcome: "retry" },
      "Provider verify failed; attempt left verifying for the reconciler",
    );
    await callCms(
      runtime.cms.recordVerification({ attemptId, result: { status: "retryable", failureCode: isTimeout(error) ? "GATEWAY_TIMEOUT" : "GATEWAY_ERROR" } }),
    );

    return "pending";
  }

  if (lacksVerifiedAmount(result)) {
    runtime.log.error(
      { event: "payment.provider.verified_amount_missing", attemptId, provider, status: result.status, outcome: "retry" },
      "Provider reported success without the verified amount; attempt left verifying for the reconciler",
    );
    await callCms(runtime.cms.recordVerification({ attemptId, result: { status: "retryable", failureCode: "VERIFIED_AMOUNT_MISSING" } }));

    return "pending";
  }

  const recorded = await callCms(runtime.cms.recordVerification({ attemptId, result: toReport(adapter, result) }));

  // Not final at the provider yet; an ended attempt still reports its old status, which would mislead.
  if (result.status === "pending" || result.status === "retryable") return "pending";

  return resultStatus(recorded.attemptStatus);
}

/**
 * The callback flow (spec 7.2 steps 6 to 9). A peek at the attempt comes first, so the callback's
 * authority is checked against the stored one before any state moves: a forged or replayed
 * callback for another authority changes nothing and answers `error`.
 */
async function resolve(runtime: ServerRuntime, attemptId: string, request: Request): Promise<CallbackResultStatus> {
  const peeked = await beginVerify(runtime, attemptId, true);

  if (peeked.state === "final") return resultStatus(peeked.status);

  const adapter = runtime.adapters.get(peeked.methodType);

  if (!adapter) throw new Error(`No adapter registered for method type "${peeked.methodType}"`);

  let callback: ParsedCallback;

  try {
    callback = await adapter.parseCallback(request);
  } catch (error) {
    // Handled: nothing was changed and the browser is answered `error`. Only name and code leave: the error may quote provider data.
    runtime.log.warn(
      { event: "payment.callback.parse_failed", error: adapterErrorFields(error), attemptId, provider: peeked.methodType, outcome: "failure" },
      "Adapter could not parse the callback; nothing was changed",
    );

    return "error";
  }

  if (callback.authority !== undefined && callback.authority !== peeked.authority) {
    // Neither authority is logged: both are provider transaction tokens.
    runtime.log.error(
      { event: "payment.callback.authority_mismatched", attemptId, provider: peeked.methodType },
      "Callback authority does not match the stored one; nothing was changed",
    );

    return "error";
  }

  const begun = await beginVerify(runtime, attemptId, false);

  if (begun.state === "final") return resultStatus(begun.status);

  return verifyAndRecord(runtime, attemptId, adapter, begun, callback);
}

/**
 * `handleCallback(attemptId, request)`: answers the provider's browser return (GET or POST) with a
 * 303 to `resultUrl?attemptId=<id>&status=<status>` and `Cache-Control: no-store`. A refusal from
 * CMS answers `error`; any other failure answers `pending`, because the outcome is unknown and the
 * reconciler closes it.
 */
export function createCallbackHandler(runtime: ServerRuntime): (attemptId: string, request: Request) => Promise<Response> {
  return async (attemptId, request) => {
    const startedAt = Date.now();
    let status: CallbackResultStatus;

    try {
      status = await resolve(runtime, attemptId, request);
      runtime.log.info(
        { event: "payment.callback.handled", attemptId, status, durationMs: Date.now() - startedAt, outcome: status === "error" ? "failure" : "success" },
        "Payment callback handled",
      );
    } catch (error) {
      // Outermost boundary: log once and answer the browser instead of throwing.
      const refused = error instanceof CallbackRefused;

      status = refused ? "error" : "pending";
      runtime.log[refused ? "warn" : "error"](
        { event: "payment.callback.handled", err: refused ? error.cause : error, attemptId, status, durationMs: Date.now() - startedAt, outcome: "failure" },
        refused ? "Payment callback refused by CMS" : "Payment callback failed; outcome left to the reconciler",
      );
    }

    return resultResponse(runtime, attemptId, status);
  };
}
