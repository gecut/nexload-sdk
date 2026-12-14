export type AttemptStatus =
  | "created"
  | "redirected"
  | "verifying"
  | "paid"
  | "failed"
  | "cancelled"
  | "expired"
  | "awaiting-review"
  | "rejected";

export type InvoiceStatus = "open" | "awaiting-review" | "paid" | "partially-refunded" | "refunded" | "cancelled";

const attemptTransitions: Record<AttemptStatus, readonly AttemptStatus[]> = {
  created: ["redirected", "failed", "expired", "awaiting-review", "cancelled"],
  // `paid` too: the reconciler records results straight from `redirected`.
  redirected: ["verifying", "paid", "cancelled", "expired", "failed"],
  verifying: ["verifying", "paid", "failed", "cancelled", "expired"],
  "awaiting-review": ["paid", "rejected", "cancelled"],
  paid: [],
  // A provider success after the attempt ended is still a payment: the money moved (spec 7.5).
  failed: ["paid"],
  cancelled: ["paid"],
  expired: ["paid"],
  // Card-to-card only; a rejected submission is never paid.
  rejected: [],
};

const invoiceTransitions: Record<InvoiceStatus, readonly InvoiceStatus[]> = {
  open: ["awaiting-review", "paid", "cancelled"],
  "awaiting-review": ["open", "paid"],
  paid: ["partially-refunded", "refunded"],
  "partially-refunded": ["partially-refunded", "refunded"],
  refunded: [],
  cancelled: [],
};

/** Every attempt status that has a transition into `target`, in table order. The table above is the only place transitions are written. */
export function sourcesOf(target: AttemptStatus): readonly AttemptStatus[] {
  return (Object.keys(attemptTransitions) as AttemptStatus[]).filter((source) => attemptTransitions[source].includes(target));
}

export function canTransitionAttempt(from: AttemptStatus, to: AttemptStatus): boolean {
  return attemptTransitions[from].includes(to);
}

export function canTransitionInvoice(from: InvoiceStatus, to: InvoiceStatus): boolean {
  return invoiceTransitions[from].includes(to);
}
