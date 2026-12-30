import { adapterErrorFields } from "@nexload-sdk/plugin-kit/api";

import type { ParsedCallback, PaymentAdapter } from "../adapter/types.js";
import type { AttemptStatus } from "../core/status.js";

import { isPaymentError } from "../core/errors.js";
import { readCallbackRequest } from "./callback-body.js";
import { safeCallbackRef, safeReport, UnusableAnswerError, type VerifyReport } from "./report.js";
import { contextFor, credentialsFor, isTimeout, type ServerRuntime, withDeadline } from "./runtime.js";

/** The `status` query parameter of the result URL. */
export type CallbackResultStatus = "paid" | "failed" | "cancelled" | "pending" | "error";

/** `late` comes with `paid` when the invoice could not take the payment. An older CMS does not send it. */
type CallbackResult = { status: CallbackResultStatus; late?: boolean | undefined };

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

function resultResponse(runtime: ServerRuntime, attemptId: string, { status, late }: CallbackResult): Response {
  const location = new URL(runtime.resultUrl);

  location.searchParams.set("attemptId", attemptId);
  location.searchParams.set("status", status);
  if (status === "paid" && late === true) location.searchParams.set("late", "1");

  return new Response(null, { status: 303, headers: { Location: location.toString(), "Cache-Control": "no-store" } });
}

async function beginVerify(runtime: ServerRuntime, attemptId: string, peek: boolean) {
  try {
    return await runtime.callCms((signal) => runtime.cms.beginVerify(peek ? { attemptId, peek } : { attemptId }, { signal }));
  } catch (error) {
    // Translate CMS refusals; the callback boundary logs once. A CMS that did not answer in time refused nothing.
    throw isPaymentError(error) && error.code !== "CMS_TIMEOUT" ? new CallbackRefused(error) : error;
  }
}

/** The callback references that the attempt does not have yet: what was stored at the request stands. */
function newReferences(callbackRef: Record<string, unknown>, stored: Record<string, unknown> = {}): Record<string, unknown> {
  return Object.fromEntries(Object.entries(callbackRef).filter(([key]) => !Object.hasOwn(stored, key)));
}

/**
 * Verifies with the provider synchronously (spec 7.2 step 8) and records the result. A thrown or
 * timed-out verify is an unknown outcome: it is recorded `retryable`, which leaves the attempt
 * `verifying` for the reconciler, never `failed`. `callbackRef` goes with every report, below what the
 * provider answered, because a later inquiry or refund can need a value that only the callback had.
 */
async function verifyAndRecord(
  runtime: ServerRuntime,
  attemptId: string,
  adapter: PaymentAdapter,
  state: VerifyState,
  callback: ParsedCallback,
  callbackRef: Record<string, unknown>,
): Promise<CallbackResult> {
  const provider = adapter.descriptor.type;
  const startedAt = Date.now();
  const record = (result: VerifyReport) => {
    const providerRef = { ...callbackRef, ...result.providerRef };
    const report = Object.keys(providerRef).length > 0 ? { ...result, providerRef } : result;

    return runtime.callCms((signal) => runtime.cms.recordVerification({ attemptId, result: report }, { signal }));
  };
  let report: VerifyReport;

  try {
    const credentials = await credentialsFor(runtime, adapter, state.sealedCredentials);
    const answer = await withDeadline(runtime.adapterTimeoutMs, (signal) =>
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
    const read = safeReport(adapter, answer, runtime.log, { attemptId, provider });

    if (!read) throw new UnusableAnswerError();

    report = read;
  } catch (error) {
    // Handled: the money may have moved, so the attempt is left for the reconciler's inquiry.
    runtime.log.warn(
      { event: "payment.provider.verify_failed", error: adapterErrorFields(error), attemptId, provider, durationMs: Date.now() - startedAt, outcome: "retry" },
      "Provider verify failed; attempt left verifying for the reconciler",
    );
    await record({ status: "retryable", failureCode: isTimeout(error) ? "GATEWAY_TIMEOUT" : "GATEWAY_ERROR" });

    return { status: "pending" };
  }

  const recorded = await record(report);

  // Not final at the provider yet; an ended attempt still reports its old status, which would mislead.
  if (report.status === "pending" || report.status === "retryable") return { status: "pending" };

  return { status: resultStatus(recorded.attemptStatus), late: recorded.late };
}

/** Reads the callback through the adapter. Returns the result for the browser instead when that failed; nothing was changed then. */
async function parse(runtime: ServerRuntime, attemptId: string, adapter: PaymentAdapter, request: Request): Promise<ParsedCallback | CallbackResultStatus> {
  try {
    const callback: unknown = await withDeadline(runtime.adapterTimeoutMs, async (signal) => adapter.parseCallback(await readCallbackRequest(request, signal)));

    if (callback === null || typeof callback !== "object") throw new TypeError("The adapter parsed the callback to no object");

    return callback as ParsedCallback;
  } catch (error) {
    // Handled: the browser is answered here. Only name and code leave: the error may quote provider data.
    runtime.log.warn(
      { event: "payment.callback.parse_failed", error: adapterErrorFields(error), attemptId, provider: adapter.descriptor.type, outcome: "failure" },
      "Adapter could not parse the callback; nothing was changed",
    );

    // A slow sender says nothing about the payment.
    return isTimeout(error) ? "pending" : "error";
  }
}

/**
 * The callback flow (spec 7.2 steps 6 to 9). A peek at the attempt comes first, so the callback's
 * authority is checked against the stored one before any state moves: a forged or replayed
 * callback for another authority changes nothing and answers `error`. The route is public and attempt
 * ids can be guessed, so a callback without an authority proves nothing either: it changes nothing and
 * answers `pending`, and the reconciler finds a payment. A descriptor with `callbackAuthority: "none"` skips that.
 */
async function resolve(runtime: ServerRuntime, attemptId: string, request: Request): Promise<CallbackResult> {
  const peeked = await beginVerify(runtime, attemptId, true);

  if (peeked.state === "final") return { status: resultStatus(peeked.status), late: peeked.late };

  const provider = peeked.methodType;
  const adapter = runtime.adapters.get(provider);

  if (!adapter) throw new Error(`No adapter registered for method type "${provider}"`);

  const callback = await parse(runtime, attemptId, adapter, request);

  if (typeof callback === "string") return { status: callback };

  const hasAuthority = Boolean(callback.authority);

  if (hasAuthority && callback.authority !== peeked.authority) {
    // Neither authority is logged: both are provider transaction tokens.
    runtime.log.error(
      { event: "payment.callback.authority_mismatched", attemptId, provider },
      "Callback authority does not match the stored one; nothing was changed",
    );

    return { status: "error" };
  }
  if (!hasAuthority && adapter.descriptor.callbackAuthority !== "none") {
    runtime.log.warn({ event: "payment.callback.authority_missing", attemptId, provider }, "Callback carries no authority; nothing was changed");

    return { status: "pending" };
  }

  const begun = await beginVerify(runtime, attemptId, false);

  if (begun.state === "final") return { status: resultStatus(begun.status), late: begun.late };

  // Without the authority anyone could have sent these values, so they are not kept.
  const callbackRef = hasAuthority ? newReferences(safeCallbackRef(callback.providerRef, runtime.log, { attemptId, provider }), begun.providerRef) : {};

  return verifyAndRecord(runtime, attemptId, adapter, begun, callback, callbackRef);
}

/**
 * `handleCallback(attemptId, request)`: answers the provider's browser return (GET or POST) with a
 * 303 to `resultUrl?attemptId=<id>&status=<status>` and `Cache-Control: no-store`. `late=1` is added to a `paid`
 * attempt whose invoice could not take the payment (cancelled, expired, or paid by another attempt). A refusal from
 * CMS answers `error`; any other failure answers `pending`, because the outcome is unknown and the
 * reconciler closes it.
 */
export function createCallbackHandler(runtime: ServerRuntime): (attemptId: string, request: Request) => Promise<Response> {
  return async (attemptId, request) => {
    const startedAt = Date.now();
    let result: CallbackResult;

    try {
      result = await resolve(runtime, attemptId, request);

      const { status, late } = result;

      runtime.log.info(
        { event: "payment.callback.handled", attemptId, status, ...(late ? { late } : {}), durationMs: Date.now() - startedAt, outcome: status === "error" ? "failure" : "success" },
        "Payment callback handled",
      );
    } catch (error) {
      // Outermost boundary: log once and answer the browser instead of throwing.
      const refused = error instanceof CallbackRefused;

      result = { status: refused ? "error" : "pending" };
      runtime.log[refused ? "warn" : "error"](
        { event: "payment.callback.handled", err: refused ? error.cause : error, attemptId, status: result.status, durationMs: Date.now() - startedAt, outcome: "failure" },
        refused ? "Payment callback refused by CMS" : "Payment callback failed; outcome left to the reconciler",
      );
    }

    return resultResponse(runtime, attemptId, result);
  };
}
