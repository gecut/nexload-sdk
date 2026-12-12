/**
 * Pure logic behind the admin components: no React, no Payload runtime. Safe in the browser.
 */
import { sealCredentials } from "../../seal/seal.js";

/** One credential key of a method type, as `CredentialsField` renders it. */
export type CredentialInputField = { name: string; required: boolean };

export type SealPublicKey = { keyId: string; publicKey: string };

export type SealedInput =
  | { status: "empty" }
  | { status: "incomplete"; missing: string[] }
  | { status: "sealed"; blob: string };

/**
 * Seals the typed credentials with the public key. Only the descriptor's keys are kept and blank
 * values are dropped. Nothing typed is `empty` (keep the stored credentials); a required key left
 * blank is `incomplete`. The result never carries the plaintext.
 */
export function sealCredentialInputs(values: Record<string, string>, fields: readonly CredentialInputField[], key: SealPublicKey): SealedInput {
  const filled: Record<string, string> = {};

  for (const field of fields) {
    const value = values[field.name]?.trim() ?? "";

    if (value.length > 0) filled[field.name] = value;
  }

  if (Object.keys(filled).length === 0) return { status: "empty" };

  const missing = fields.filter((field) => field.required && filled[field.name] === undefined).map((field) => field.name);

  if (missing.length > 0) return { status: "incomplete", missing };

  return { status: "sealed", blob: sealCredentials(filled, key) };
}

/** `set` shows "set" with a Replace button; `editing` shows the inputs. */
export function credentialsState({ hasCredentials, replacing }: { hasCredentials: boolean; replacing: boolean }): "editing" | "set" {
  return hasCredentials && !replacing ? "set" : "editing";
}

const ERROR_MESSAGES: Record<string, string> = {
  FORBIDDEN: "Only payment admins can do this.",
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

/**
 * Value `CredentialsField` submits while a required credential is blank. It is not a sealed blob,
 * so the field's validation shows an error and CMS refuses to save it.
 */
export const INCOMPLETE_CREDENTIALS = "incomplete";

/** The `code` of an admin endpoint's JSON error body, if it has one. */
export function readErrorCode(body: unknown): string | undefined {
  if (typeof body !== "object" || body === null) return undefined;

  const { code } = body as { code?: unknown };

  return typeof code === "string" ? code : undefined;
}
