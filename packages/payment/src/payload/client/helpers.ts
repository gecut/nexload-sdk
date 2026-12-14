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
  REFUND_NOT_SUPPORTED: "This payment's provider does not support refunds through the system. Record a manual refund instead.",
  NETWORK_ERROR: "The server could not be reached. Check the connection and try again.",
};

/** A readable message for an admin endpoint's error code. */
export function adminErrorMessage(code: string | undefined): string {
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
};

const WHOLE_NUMBER = /^\d+$/;

/** Checks the refund form and builds the endpoint body, or the code of the first bad field. */
export function buildRefundBody(form: RefundForm): { body: RefundBody } | { error: string } {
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
    body: { baseAmount: { amount, unit: form.unit }, reason, mode: form.mode, ...(items.length > 0 ? { items } : {}) },
  };
}

export type InvoiceItemRow = { id: string; title: string; quantity: number };

type FormFields = Record<string, { value?: unknown } | undefined>;

/** The invoice's `items` rows from Payload form state (`items.<n>.itemId`, ...). */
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

  return rows;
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
