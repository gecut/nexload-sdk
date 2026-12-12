/**
 * Pure logic behind the admin components: no React, no Payload runtime. Safe in the browser.
 */
import { z } from "zod";

import { sealCredentials } from "../../seal/seal.js";

/**
 * A method type's credentials schema as JSON Schema (`z.toJSONSchema(descriptor.credentials,
 * { io: "input" })`), built by the plugin. zod schemas cannot cross to the client; this can.
 */
export type CredentialsJsonSchema = {
  type?: unknown;
  properties?: Record<string, CredentialPropertySchema>;
  required?: string[];
  [key: string]: unknown;
};

type CredentialPropertySchema = { type?: unknown; enum?: unknown[]; [key: string]: unknown };

/** How `CredentialsField` renders one credential key, from its JSON Schema type. */
export type CredentialInputKind = "boolean" | "enum" | "number" | "secret";

export type CredentialInputField = { name: string; required: boolean; kind: CredentialInputKind; options?: string[] };

export type SealPublicKey = { keyId: string; publicKey: string };

/** One schema issue, with the credential key it belongs to (`""` for the whole object). */
export type CredentialIssue = { path: string; message: string };

export type SealedInput =
  | { status: "empty" }
  | { status: "invalid"; issues: CredentialIssue[] }
  | { status: "sealed"; blob: string };

function inputKind(property: CredentialPropertySchema): Pick<CredentialInputField, "kind" | "options"> {
  if (Array.isArray(property.enum) && property.enum.every((option) => typeof option === "string")) {
    return { kind: "enum", options: property.enum as string[] };
  }
  if (property.type === "boolean") return { kind: "boolean" };
  if (property.type === "number" || property.type === "integer") return { kind: "number" };

  return { kind: "secret" };
}

/** The inputs to render: one per top-level schema property, in schema order. */
export function credentialInputs(schema: CredentialsJsonSchema): CredentialInputField[] {
  const required = new Set(schema.required ?? []);

  return Object.entries(schema.properties ?? {}).map(([name, property]) => ({ name, required: required.has(name), ...inputKind(property) }));
}

/**
 * The value an input holds, typed for its kind. Only `""` is blank (returned as `undefined`); text
 * is never trimmed. A number input with text that is not a number keeps the text, so the schema
 * reports it.
 */
export function readInputValue(kind: CredentialInputKind, raw: boolean | string): unknown {
  if (kind === "boolean") return raw === true;
  if (raw === "") return undefined;
  if (kind === "number" && typeof raw === "string") {
    const parsed = Number(raw);

    return Number.isNaN(parsed) ? raw : parsed;
  }

  return raw;
}

const rebuilt = new WeakMap<CredentialsJsonSchema, z.ZodType>();

function zodSchemaOf(schema: CredentialsJsonSchema): z.ZodType {
  let built = rebuilt.get(schema);

  if (!built) {
    built = z.fromJSONSchema(schema as Parameters<typeof z.fromJSONSchema>[0]);
    rebuilt.set(schema, built);
  }

  return built;
}

/**
 * Checks the typed credentials against the method type's full schema (rebuilt from its JSON
 * Schema) and seals exactly what the schema returns. Only the schema's keys are kept and
 * `undefined` values (blank inputs, untouched checkboxes) are dropped. Nothing typed is `empty` (keep the stored credentials); a schema
 * failure is `invalid` with each issue's key and is never sealed. The result never carries the
 * plaintext.
 */
export function sealCredentialInputs(values: Record<string, unknown>, schema: CredentialsJsonSchema, key: SealPublicKey): SealedInput {
  const inputs = credentialInputs(schema);
  const filled: Record<string, unknown> = {};

  for (const input of inputs) {
    const value = values[input.name];

    if (value !== undefined) filled[input.name] = value;
  }

  if (Object.keys(filled).length === 0) return { status: "empty" };

  const parsed = zodSchemaOf(schema).safeParse(filled);

  if (!parsed.success) {
    return { status: "invalid", issues: parsed.error.issues.map((issue) => ({ path: issue.path.map(String).join("."), message: issue.message })) };
  }

  return { status: "sealed", blob: sealCredentials(parsed.data, key) };
}

/** Issues grouped by the input they belong to (first path segment); the rest go to `other`. */
export function groupIssues(issues: readonly CredentialIssue[], names: readonly string[]): { byName: Map<string, CredentialIssue[]>; other: CredentialIssue[] } {
  const known = new Set(names);
  const byName = new Map<string, CredentialIssue[]>();
  const other: CredentialIssue[] = [];

  for (const issue of issues) {
    const [name = ""] = issue.path.split(".");

    if (known.has(name)) byName.set(name, [...(byName.get(name) ?? []), issue]);
    else other.push(issue);
  }

  return { byName, other };
}

/**
 * Whether the saved document holds credentials for the type now selected in the form. Read from
 * the saved document, so a save (also one that changed the type) shows at once; credentials sealed
 * for another type are cleared on save, so they do not count.
 */
export function hasStoredCredentials(saved: Record<string, unknown> | undefined, formType: unknown): boolean {
  return saved?.hasCredentials === true && saved.type === formType;
}

/** `set` shows "set" with a Replace button; `editing` shows the inputs. */
export function credentialsState({ hasCredentials, replacing }: { hasCredentials: boolean; replacing: boolean }): "editing" | "set" {
  return hasCredentials && !replacing ? "set" : "editing";
}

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

/**
 * Value `CredentialsField` submits while the typed credentials fail the schema. It is not a sealed
 * blob, so the field's validation shows an error and CMS refuses to save it.
 */
export const INVALID_CREDENTIALS_INPUT = "invalid";

/** The error code of a refused admin call: `SESSION_EXPIRED` for 401, else the JSON body's `code`. */
export function readErrorCode(status: number, body: unknown): string | undefined {
  if (status === 401) return "SESSION_EXPIRED";
  if (typeof body !== "object" || body === null) return undefined;

  const { code } = body as { code?: unknown };

  return typeof code === "string" ? code : undefined;
}
