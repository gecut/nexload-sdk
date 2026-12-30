/**
 * Pure logic behind the admin components: no React, no Payload runtime. Safe in the browser.
 */

const ERROR_MESSAGES: Record<string, string> = {
  FORBIDDEN: "Only payment admins can do this. If your session expired, log in again.",
  SESSION_EXPIRED: "Your session expired. Log in again, then retry.",
  INVALID_TRANSITION: "This record is no longer in a state that allows this action. Reload the page.",
  ATTEMPT_NOT_FOUND: "This payment attempt no longer exists.",
  INVOICE_NOT_FOUND: "This invoice no longer exists.",
  TASK_NOT_FOUND: "This task no longer exists.",
  INVALID_REASON: "Enter a reason (at most 1000 characters).",
  INVALID_AMOUNT: "Enter a whole, positive amount that converts exactly to the invoice unit.",
  INVALID_MODE: "Choose manual or provider refund.",
  INVALID_ITEMS: "Item quantities must be whole numbers of at least 1.",
  ITEMS_SUM_MISMATCH: "The refunded items do not add up to the refund amount.",
  REFUND_EXCEEDS_PAID: "The refund is more than what is left of the paid amount.",
  REFUND_NOT_SUPPORTED: "This refund cannot go through the payment's provider. Record a manual refund instead.",
  REFUND_IN_PROGRESS: "Another provider refund of this invoice is in progress. Wait until its task has ended, then try again.",
  IDEMPOTENCY_CONFLICT: "This form already recorded a refund with other values. Reload the page and check the refunds of this invoice.",
  RELOAD_FAILED: "The action is done, but the page did not reload. Reload it to see the new state.",
  NETWORK_ERROR: "The server could not be reached. Check the connection and try again.",
};

/** Messages for a refusal whose code does not tell the admin enough. */
const REASON_MESSAGES: Record<string, string> = {
  "prior-manual-refund":
    "برای این فاکتور قبلاً بازگشت وجه دستی ثبت شده است و معلوم نیست آن مبلغ از پنل درگاه برگشته یا نقدی پرداخت شده است. برای آنکه وجهی دو بار برنگردد، بازگشت وجه از طریق درگاه دیگر ممکن نیست. باقی‌ماندهٔ مبلغ را خودتان برگردانید و به‌صورت دستی (Manual) ثبت کنید.",
};

/** A readable message for the error code of an admin endpoint, or for its `reason` when that says more. */
export function adminErrorMessage(code: string | undefined, reason?: string): string {
  const forReason = reason === undefined ? undefined : REASON_MESSAGES[reason];

  if (forReason !== undefined) return forReason;
  if (code === undefined) return "The action failed for an unexpected reason. Try again or check the server logs.";

  return ERROR_MESSAGES[code] ?? `The action was refused (${code}).`;
}

/** URL of an admin action endpoint: `POST <serverURL><api>/<collection>/<id>/<action>`. */
export function adminActionUrl(routes: { serverURL: string; api: string }, collection: string, id: number | string, action: string): string {
  const base = routes.serverURL.replace(/\/+$/, "");

  return `${base}${routes.api}/${collection}/${encodeURIComponent(String(id))}/${action}`;
}

export type RefundForm = {
  amount: string;
  unit: "IRR" | "IRT";
  reason: string;
  mode: "manual" | "provider";
  /** Refunded quantity per invoice item id, as typed; blank or `0` means not refunded. */
  items: Record<string, string>;
};

export type RefundBody = {
  baseAmount: { amount: number; unit: "IRR" | "IRT" };
  reason: string;
  mode: "manual" | "provider";
  items?: { id: string; quantity: number }[];
  idempotencyKey?: string;
};

/** A random key that names one refund request. Uses no `randomUUID`, which a browser offers only in a secure context. */
export function newIdempotencyKey(): string {
  return Array.from(crypto.getRandomValues(new Uint8Array(16)), (byte) => byte.toString(16).padStart(2, "0")).join("");
}

const WHOLE_NUMBER = /^\d+$/;

/** Checks the refund form and builds the endpoint body with the key of the form, or the code of the first bad field. */
export function buildRefundBody(form: RefundForm, idempotencyKey?: string): { body: RefundBody } | { error: string } {
  const amountText = form.amount.trim();
  const amount = WHOLE_NUMBER.test(amountText) ? Number(amountText) : Number.NaN;

  if (!Number.isSafeInteger(amount) || amount <= 0) return { error: "INVALID_AMOUNT" };

  const reason = form.reason.trim();

  if (reason.length === 0 || reason.length > 1000) return { error: "INVALID_REASON" };

  const items: { id: string; quantity: number }[] = [];

  for (const [id, quantityText] of Object.entries(form.items)) {
    const text = quantityText.trim();

    if (text === "" || text === "0") continue;
    if (!WHOLE_NUMBER.test(text)) return { error: "INVALID_ITEMS" };
    items.push({ id, quantity: Number(text) });
  }

  return {
    body: {
      baseAmount: { amount, unit: form.unit },
      reason,
      mode: form.mode,
      ...(items.length > 0 ? { items } : {}),
      ...(idempotencyKey === undefined ? {} : { idempotencyKey }),
    },
  };
}

export type InvoiceItemRow = { id: string; title: string; quantity: number };

type FormFields = Record<string, { value?: unknown } | undefined>;

/**
 * The invoice's `items` rows from Payload form state (`items.<n>.itemId`, ...). None when an id repeats: a refund line
 * names only the id, so the form cannot say which of those rows came back.
 */
export function readInvoiceItems(fields: FormFields): InvoiceItemRow[] {
  const count = fields.items?.value;
  const rows: InvoiceItemRow[] = [];

  if (typeof count !== "number") return rows;

  for (let index = 0; index < count; index++) {
    const id = fields[`items.${index}.itemId`]?.value;
    const title = fields[`items.${index}.title`]?.value;
    const quantity = fields[`items.${index}.quantity`]?.value;

    if (typeof id === "string") rows.push({ id, title: typeof title === "string" ? title : id, quantity: typeof quantity === "number" ? quantity : 0 });
  }

  return new Set(rows.map(({ id }) => id)).size < rows.length ? [] : rows;
}

export type SavedFilter =
  | { label: string; kind: "awaiting-review" }
  | { label: string; kind: "delivery-overdue"; overdueDeliveryMs: number };

/** Query string of a saved list filter, relative to the list URL. `now` dates the overdue cut-off. */
export function savedFilterHref(filter: SavedFilter, now: number): string {
  const params = new URLSearchParams();

  if (filter.kind === "awaiting-review") {
    params.set("where[status][equals]", "awaiting-review");
  } else {
    params.set("where[and][0][delivery.status][equals]", "pending");
    params.set("where[and][1][paidAt][less_than]", new Date(now - filter.overdueDeliveryMs).toISOString());
  }

  return `?${params.toString()}`;
}

/** The error code of a refused admin call: `SESSION_EXPIRED` for 401, else the JSON body's `code`. */
export function readErrorCode(status: number, body: unknown): string | undefined {
  if (status === 401) return "SESSION_EXPIRED";
  if (typeof body !== "object" || body === null) return undefined;

  const { code } = body as { code?: unknown };

  return typeof code === "string" ? code : undefined;
}

/** The `reason` that a refused admin call gives beside its code, if any. */
export function readErrorReason(body: unknown): string | undefined {
  if (typeof body !== "object" || body === null) return undefined;

  const { reason } = body as { reason?: unknown };

  return typeof reason === "string" ? reason : undefined;
}
