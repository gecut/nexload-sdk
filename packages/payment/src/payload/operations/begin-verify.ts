import type { PayloadRequest } from "payload";

import type { Money } from "@nexload-sdk/persian";

import type { AttemptStatus } from "../../core/status.js";

import { PaymentError } from "../../core/errors.js";
import { loadAttempt, type StoredAttempt } from "../attempts/attempt-api.js";
import { ATTEMPTS_SLUG } from "../collections/attempts.js";
import { transition } from "../db/transitions.js";
import { readMoney } from "../invoices/invoice-api.js";
import { readMethodRow, relationId } from "./start-attempt.js";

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
  | { state: "final"; status: AttemptStatus; invoiceId: string };

/** Statuses no verification changes; a callback for one of them only reports where the attempt ended. */
const FINAL: readonly AttemptStatus[] = ["paid", "failed", "cancelled", "expired", "rejected"];

/**
 * Moves `redirected → verifying`. An attempt already `verifying` is left as it is, so a repeated
 * callback does not push back the reconciler's clock. Returns the attempt as it now stands.
 */
async function enterVerifying(req: PayloadRequest, attempt: StoredAttempt): Promise<StoredAttempt> {
  if (attempt.status !== "redirected") return attempt;

  const moved = await transition<AttemptStatus, StoredAttempt>(req, ATTEMPTS_SLUG, attempt.id, "redirected", { status: "verifying" });

  // Another request moved it first; report what it moved it to.
  return moved ?? loadAttempt(req, String(attempt.id));
}

/**
 * `beginVerify` (spec 7.2 step 7). A final attempt returns `final` with its status (idempotent
 * callback). Otherwise the attempt must have an authority and be `redirected` or `verifying`; it
 * becomes `verifying` and the result carries what API needs to call the adapter's `verify`. A
 * disabled method still verifies: the customer has already paid.
 */
export async function beginVerify(req: PayloadRequest, input: { attemptId: string }): Promise<BeginVerifyResult> {
  const attempt = await enterVerifying(req, await loadAttempt(req, input.attemptId));

  if (FINAL.includes(attempt.status)) return { state: "final", status: attempt.status, invoiceId: String(attempt.invoice) };
  if (attempt.status !== "verifying" || !attempt.authority) {
    throw new PaymentError("INVALID_TRANSITION", { attemptId: input.attemptId, status: attempt.status });
  }

  const methodId = relationId(attempt.method);
  const method = methodId === undefined ? undefined : await readMethodRow(req, methodId);

  // Deleted since the start: there are no credentials to verify with.
  if (!method) throw new PaymentError("INVALID_TRANSITION", { attemptId: input.attemptId, reason: "METHOD_UNAVAILABLE" });

  return {
    state: "verify",
    payable: readMoney(attempt.payableAmount),
    methodType: attempt.methodSnapshot.type,
    mode: method.mode,
    sealedCredentials: method.sealedCredentials ?? null,
    authority: attempt.authority,
    ...(attempt.providerRef ? { providerRef: attempt.providerRef } : {}),
  };
}
