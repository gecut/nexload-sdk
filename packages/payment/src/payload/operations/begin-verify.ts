import type { PayloadRequest } from "payload";

import type { Money } from "@nexload-sdk/persian";

import type { AdapterDescriptor } from "../../adapter/types.js";
import type { AttemptStatus } from "../../core/status.js";

import { PaymentError } from "../../core/errors.js";
import { addProviderRef, loadAttempt, modeOf, type StoredAttempt, updateAttempt } from "../attempts/attempt-api.js";
import { hastenVerifying, watchEnded } from "../attempts/clock.js";
import { ENDED } from "../attempts/statuses.js";
import { CARD_TO_CARD_TYPE } from "../collections/shared.js";
import { readMoney } from "../invoices/invoice-api.js";
import { settledStatuses } from "../settle/settle.js";
import { readMethodRow, relationId } from "./start-attempt.js";

export type BeginVerifyOptions = { methodTypes: readonly AdapterDescriptor[] };

export type BeginVerifyInput = { attemptId: string; peek?: boolean; callbackRef?: Record<string, unknown> };

export type BeginVerifyResult =
  | {
      state: "verify";
      payable: Money;
      methodType: string;
      mode: "sandbox" | "live";
      sealedCredentials: string | null;
      authority: string;
      providerRef?: Record<string, unknown>;
    }
  | { state: "final"; status: AttemptStatus; invoiceId: string; late?: true };

/**
 * Whether a callback only reports where the attempt ended: `paid`, `rejected`, any card-to-card
 * attempt (no provider to verify with), and an ended attempt that never got an authority.
 */
function isFinal(attempt: StoredAttempt): boolean {
  if (attempt.status === "paid" || attempt.status === "rejected" || attempt.methodSnapshot.type === CARD_TO_CARD_TYPE) return true;

  return ENDED.includes(attempt.status) && !attempt.authority;
}

/** The answer for a final attempt. Only a paid one can be late, so only that one reads its invoice. */
async function describeFinal(req: PayloadRequest, attempt: StoredAttempt): Promise<BeginVerifyResult> {
  const { status } = attempt;
  const invoiceId = String(attempt.invoice);

  if (status !== "paid") return { state: "final", status, invoiceId };

  const { late } = await settledStatuses(req, attempt);

  return { state: "final", status, invoiceId, ...(late ? { late } : {}) };
}

/**
 * Moves `redirected → verifying` and starts the reconcile clock again. An attempt already `verifying` is left as it is
 * (`hastenVerifying` handles its clock). Returns the attempt as it now stands.
 */
async function enterVerifying(req: PayloadRequest, attempt: StoredAttempt): Promise<StoredAttempt> {
  if (attempt.status !== "redirected") return attempt;

  const moved = await updateAttempt(req, attempt.id, ["redirected"], {
    status: "verifying",
    nextReconcileAt: null,
    reconcileTries: 0,
  });

  // Another request moved it first; report what it moved it to.
  return moved ?? loadAttempt(req, String(attempt.id));
}

/**
 * `beginVerify` (spec 7.2 step 7). A final attempt returns `final` with its status (idempotent
 * callback), and with `late` when its payment came too late for the invoice. Otherwise the attempt
 * must have an authority: `redirected` becomes `verifying`;
 * `verifying` and ended (`failed`, `cancelled`, `expired`) attempts keep their status. The result
 * carries what API needs to call the adapter's `verify`, so a late callback (for example after the
 * TTL expired the attempt) still reaches the provider and a success is never dropped. A disabled
 * method still verifies: the customer has already paid.
 *
 * An ended attempt also gets a time for the worker to ask about it (`watchEnded`): when API cannot
 * record the answer of this verify, the payment is still found later.
 *
 * An attempt that was already `verifying` and whose delay had grown is asked about soon again (`hastenVerifying`).
 *
 * A `callbackRef` is stored before the provider is asked (`addProviderRef`): when API ends in between, the worker needs it.
 *
 * With `peek` nothing moves: a `redirected` attempt is reported as it would verify. API peeks first
 * to compare the callback's authority with the stored one, so a forged callback changes no state.
 */
export async function beginVerify(req: PayloadRequest, input: BeginVerifyInput, options: BeginVerifyOptions): Promise<BeginVerifyResult> {
  const loaded = await loadAttempt(req, input.attemptId);
  const attempt = input.peek === true ? loaded : await enterVerifying(req, loaded);
  const verifiable = attempt.status === "verifying" || ENDED.includes(attempt.status) || (input.peek === true && attempt.status === "redirected");

  if (isFinal(attempt)) return describeFinal(req, attempt);
  // An ended attempt keeps its status: only a success from verify changes it (to `paid`).
  if (!verifiable || !attempt.authority) {
    throw new PaymentError("INVALID_TRANSITION", { attemptId: input.attemptId, status: attempt.status });
  }

  const methodId = relationId(attempt.method);
  const method = methodId === undefined ? undefined : await readMethodRow(req, methodId);

  // Deleted since the start: there are no credentials to verify with.
  if (!method) throw new PaymentError("INVALID_TRANSITION", { attemptId: input.attemptId, reason: "METHOD_UNAVAILABLE" });

  let { providerRef } = attempt;

  if (input.peek !== true) {
    if (input.callbackRef) ({ providerRef } = await addProviderRef(req, attempt.id, {}, { callbackRef: input.callbackRef }));

    const timing = options.methodTypes.find((candidate) => candidate.type === attempt.methodSnapshot.type)?.timing;

    await (ENDED.includes(attempt.status) ? watchEnded : hastenVerifying)(req, attempt, timing);
  }

  return {
    state: "verify",
    payable: readMoney(attempt.payableAmount),
    methodType: attempt.methodSnapshot.type,
    mode: modeOf(attempt, method),
    sealedCredentials: method.sealedCredentials ?? null,
    authority: attempt.authority,
    ...(providerRef ? { providerRef } : {}),
  };
}
