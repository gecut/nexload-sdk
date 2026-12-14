import type { PayloadRequest } from "payload";

import type { Money } from "@nexload-sdk/persian";

import { transition } from "@nexload-sdk/payload-db";

import type { AttemptStatus } from "../../core/status.js";

import { PaymentError } from "../../core/errors.js";
import { loadAttempt, type StoredAttempt } from "../attempts/attempt-api.js";
import { ATTEMPTS_SLUG } from "../collections/attempts.js";
import { CARD_TO_CARD_TYPE } from "../collections/shared.js";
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

/** Ended gateway statuses a provider success can still settle, so their callbacks still verify. */
const ENDED: readonly AttemptStatus[] = ["failed", "cancelled", "expired"];

/**
 * Whether a callback only reports where the attempt ended: `paid`, `rejected`, any card-to-card
 * attempt (no provider to verify with), and an ended attempt that never got an authority.
 */
function isFinal(attempt: StoredAttempt): boolean {
  if (attempt.status === "paid" || attempt.status === "rejected" || attempt.methodSnapshot.type === CARD_TO_CARD_TYPE) return true;

  return ENDED.includes(attempt.status) && !attempt.authority;
}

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
 * callback). Otherwise the attempt must have an authority: `redirected` becomes `verifying`;
 * `verifying` and ended (`failed`, `cancelled`, `expired`) attempts keep their status. The result
 * carries what API needs to call the adapter's `verify`, so a late callback (for example after the
 * TTL expired the attempt) still reaches the provider and a success is never dropped. A disabled
 * method still verifies: the customer has already paid.
 *
 * With `peek` nothing moves: a `redirected` attempt is reported as it would verify. API peeks first
 * to compare the callback's authority with the stored one, so a forged callback changes no state.
 */
export async function beginVerify(req: PayloadRequest, input: { attemptId: string; peek?: boolean }): Promise<BeginVerifyResult> {
  const loaded = await loadAttempt(req, input.attemptId);
  const attempt = input.peek === true ? loaded : await enterVerifying(req, loaded);
  const verifiable = attempt.status === "verifying" || ENDED.includes(attempt.status) || (input.peek === true && attempt.status === "redirected");

  if (isFinal(attempt)) return { state: "final", status: attempt.status, invoiceId: String(attempt.invoice) };
  // An ended attempt keeps its status: only a success from verify changes it (to `paid`).
  if (!verifiable || !attempt.authority) {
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
