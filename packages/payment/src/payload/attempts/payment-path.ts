import type { PayloadRequest } from "payload";

import type { AdapterDescriptor } from "../../adapter/types.js";
import type { AttemptStatus } from "../../core/status.js";
import type { StoredAttempt } from "./attempt-api.js";

import { PaymentError } from "../../core/errors.js";
import { ATTEMPTS_SLUG } from "../collections/attempts.js";
import { assertPayable, type Invoice } from "../invoices/invoice-api.js";
import { WINDOW_MARGIN_MS, windowEnd } from "./clock.js";

/** What the check needs from the resolved plugin options. */
export type PaymentPathOptions = { methodTypes: readonly AdapterDescriptor[]; blockWhileVerifying: boolean };

async function attemptsOf(req: PayloadRequest, invoiceId: string, status: AttemptStatus): Promise<StoredAttempt[]> {
  const found = await req.payload.find({
    collection: ATTEMPTS_SLUG as never,
    where: { and: [{ invoice: { equals: invoiceId } }, { status: { equals: status } }] },
    limit: 0,
    depth: 0,
    pagination: false,
    req,
    overrideAccess: true,
  });

  return found.docs as unknown as StoredAttempt[];
}

/** Whether an attempt on the invoice is `verifying` and its window plus margin still lasts. A type that is not registered has no window. */
async function hasVerificationInProgress(req: PayloadRequest, invoiceId: string, { methodTypes }: PaymentPathOptions): Promise<boolean> {
  const now = Date.now();

  return (await attemptsOf(req, invoiceId, "verifying")).some((attempt) => {
    const timing = methodTypes.find((descriptor) => descriptor.type === attempt.methodSnapshot.type)?.timing;

    return timing !== undefined && now <= windowEnd(attempt, timing) + WINDOW_MARGIN_MS;
  });
}

/**
 * Throws unless the invoice may take a new provider payment now: `REVIEW_PENDING` while a card-to-card submission
 * awaits review (one path at a time, spec 7.3), `INVOICE_NOT_OPEN` or `INVOICE_EXPIRED`, and, when the host turned
 * `blockWhileVerifying` on, `VERIFICATION_IN_PROGRESS` while another payment is being verified.
 */
export async function assertPaymentPathOpen(req: PayloadRequest, invoice: Invoice, options: PaymentPathOptions): Promise<void> {
  if (invoice.status === "awaiting-review" || (await attemptsOf(req, invoice.id, "awaiting-review")).length > 0) {
    throw new PaymentError("REVIEW_PENDING", { invoiceId: invoice.id });
  }
  assertPayable(invoice);

  if (options.blockWhileVerifying && (await hasVerificationInProgress(req, invoice.id, options))) {
    throw new PaymentError("VERIFICATION_IN_PROGRESS", { invoiceId: invoice.id });
  }
}
