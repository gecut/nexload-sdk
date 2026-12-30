/**
 * Pure logic behind `SealedCredentialsField`: no React, no Payload runtime. Safe in the browser.
 */
import * as z from "zod";

import type { Sealer } from "../../seal/sealer.js";

/**
 * A credentials schema as JSON Schema (`z.toJSONSchema(schema, { io: "input" })`), built by
 * `sealedCredentialsField`. zod schemas cannot cross to the client; this can.
 */
export type CredentialsJsonSchema = {
  type?: unknown;
  properties?: Record<string, CredentialPropertySchema>;
  required?: string[];
  [key: string]: unknown;
};

type CredentialPropertySchema = { type?: unknown; enum?: unknown[]; [key: string]: unknown };

/** How `SealedCredentialsField` renders one credential key, from its JSON Schema type. */
export type CredentialInputKind = "boolean" | "enum" | "number" | "secret";

export type CredentialInputField = { name: string; required: boolean; kind: CredentialInputKind; options?: string[] };

/** One schema issue, with the credential key it belongs to (`""` for the whole object). */
export type CredentialIssue = { path: string; message: string };

export type CheckedInput =
  | { status: "empty" }
  | { status: "invalid"; issues: CredentialIssue[] }
  | { status: "valid"; data: unknown };

export type SealedInput =
  | { status: "empty" }
  | { status: "invalid"; issues: CredentialIssue[] }
  | { status: "sealed"; token: string };

/** Sibling field names the component reads from the saved document. */
export type CredentialsFieldNames = { discriminatorField: string; flagField: string };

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
 * Checks the typed credentials against the full schema (rebuilt from its JSON Schema). Only the
 * schema's keys are kept and `undefined` values (blank inputs, untouched checkboxes) are dropped.
 * Nothing typed is `empty` (keep the stored credentials); a schema failure is `invalid` with each
 * issue's key; otherwise `valid` with exactly what the schema returns.
 */
export function checkCredentialInputs(values: Record<string, unknown>, schema: CredentialsJsonSchema): CheckedInput {
  const filled: Record<string, unknown> = {};

  for (const input of credentialInputs(schema)) {
    const value = values[input.name];

    if (value !== undefined) filled[input.name] = value;
  }

  if (Object.keys(filled).length === 0) return { status: "empty" };

  const parsed = zodSchemaOf(schema).safeParse(filled);

  if (!parsed.success) {
    return { status: "invalid", issues: parsed.error.issues.map((issue) => ({ path: issue.path.map(String).join("."), message: issue.message })) };
  }

  return { status: "valid", data: parsed.data };
}

/** `checkCredentialInputs`, then seals a valid result. The result never carries the plaintext. */
export async function sealCredentialInputs(
  values: Record<string, unknown>,
  schema: CredentialsJsonSchema,
  sealer: Pick<Sealer, "seal">,
): Promise<SealedInput> {
  const checked = checkCredentialInputs(values, schema);

  if (checked.status !== "valid") return checked;

  return { status: "sealed", token: await sealer.seal(checked.data) };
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
 * Whether the saved document holds credentials for the discriminator value now selected in the form.
 * Read from the saved document, so a save (also one that changed the discriminator) shows at once;
 * credentials sealed for another value are cleared on save, so they do not count.
 */
export function hasStoredCredentials(saved: Record<string, unknown> | undefined, names: CredentialsFieldNames, formDiscriminator: unknown): boolean {
  return saved?.[names.flagField] === true && saved[names.discriminatorField] === formDiscriminator;
}

/** `set` shows "Set" with a Replace button; `editing` shows the inputs. */
export function credentialsState({ hasCredentials, replacing }: { hasCredentials: boolean; replacing: boolean }): "editing" | "set" {
  return hasCredentials && !replacing ? "set" : "editing";
}

/**
 * Value the component submits while the typed credentials fail the schema or are still being sealed.
 * It is not a token, so the field's validation shows an error and CMS refuses to save it.
 */
export const INVALID_CREDENTIALS_INPUT = "invalid";
