import type { Field, FieldHook } from "payload";

import { APIError } from "payload";
import * as z from "zod";

import type { CredentialsJsonSchema } from "./client/helpers.js";

import { createSealer, type Sealer } from "../seal/sealer.js";

/** Import path of the admin component; Payload resolves it through the host's import map. */
const CLIENT_COMPONENT = "@nexload-sdk/seal/payload/client#SealedCredentialsField";

/** Why the `beforeChange` hook refused the credentials input. Never holds the input itself. */
export type CredentialsInputRejection = {
  reason: "malformed-seal" | "schema" | "unknown-discriminator";
  /** The discriminator value the input was checked against. */
  discriminator: string | undefined;
  /** Schema issue paths and codes only: issue messages and inputs may echo the secret. */
  issues?: { path: string[]; code: string }[];
};

export type SealedCredentialsFieldOptions = {
  /** SPKI PEM of the project's public key (never the private one). */
  publicKey: string;
  /** For example `nexload:sms`. Must equal the API opener's purpose. */
  purpose: string;
  /** Credentials schema per discriminator value. Each must be representable as JSON Schema. */
  schemas: Readonly<Record<string, z.ZodType>>;
  /** Sibling field whose value selects the schema. Default `type`. */
  discriminatorField?: string;
  /** Write-only virtual input field. Default `credentialsInput`. */
  inputField?: string;
  /** Stored sealed token; never readable through Payload. Default `sealedCredentials`. */
  sealedField?: string;
  /** Read-only boolean telling whether credentials are stored. Default `hasCredentials`. */
  flagField?: string;
  /** Admin label of the input. Default `Credentials`. */
  label?: string;
  /** Admin description of the input. */
  description?: string;
  /**
   * Import-map path of the admin component. Default `@nexload-sdk/seal/payload/client#SealedCredentialsField`.
   * A package that wraps this field (and is the one the host installs) re-exports the component from its
   * own client entry and passes that path, because a strict package manager does not let the host
   * resolve `@nexload-sdk/seal` when it is only a transitive dependency.
   */
  clientComponent?: string;
  /** Builds the error thrown for a refused input. Default: Payload `APIError` with status 400. */
  rejectInput?: (rejection: CredentialsInputRejection) => Error;
};

type Data = Record<string, unknown> | undefined;

/** A write, as a collection's `beforeChange` hook sees it before the field hooks run. */
export type CredentialsChange = {
  data: Record<string, unknown> | undefined;
  operation: string;
  /** The stored document. Ignored on `create`, where a duplicate passes its source: a copy never holds credentials. */
  originalDoc?: Record<string, unknown> | undefined;
};

export type SealedCredentialsField = {
  /** Spread into the collection's top-level `fields`. With `versions.drafts` every write is refused. */
  fields: Field[];
  /**
   * Whether the document has credentials once this write is stored. Call it from the collection's
   * `beforeChange` hook. It does not check the input itself: the field refuses the write when that is not valid.
   */
  willHoldCredentials(change: CredentialsChange): boolean;
};

function jsonSchemaOf(key: string, schema: z.ZodType): CredentialsJsonSchema {
  try {
    // zod adds a hidden property with functions, and React warns about it on each render: a client component takes plain data.
    return structuredClone(z.toJSONSchema(schema, { io: "input" })) as CredentialsJsonSchema;
  } catch (error) {
    throw new TypeError(
      `sealedCredentialsField: the schema for "${key}" cannot be represented as JSON Schema, so the admin panel cannot check it: ${error instanceof Error ? error.message : String(error)}`,
      { cause: error },
    );
  }
}

function defaultRejection(rejection: CredentialsInputRejection): Error {
  return new APIError(`Credentials input refused (${rejection.reason}).`, 400, { ...rejection }, true);
}

function isEmptyInput(value: unknown): boolean {
  return value === undefined || value === null || value === "";
}

/** Resolved options every helper below works from. */
type FieldContext = {
  options: SealedCredentialsFieldOptions;
  sealer: Sealer;
  discriminatorField: string;
  inputField: string;
  sealedField: string;
  flagField: string;
  reject: (rejection: CredentialsInputRejection) => Error;
  schemaFor: (value: unknown) => z.ZodType | undefined;
  hasSchema: (data: Data) => boolean;
};

const MALFORMED_INPUT_MESSAGE = "Fix the credential errors, or clear every credential to keep the stored ones.";
const MISCONFIGURED_KEY_MESSAGE = "The seal public key is misconfigured on the server. Contact the developer.";

function resolveContext(options: SealedCredentialsFieldOptions): FieldContext {
  if (Object.keys(options.schemas).length === 0) throw new TypeError("sealedCredentialsField: schemas must hold at least one schema");

  const discriminatorField = options.discriminatorField ?? "type";
  const schemaFor = (value: unknown): z.ZodType | undefined =>
    typeof value === "string" && Object.hasOwn(options.schemas, value) ? options.schemas[value] : undefined;

  return {
    options,
    sealer: createSealer({ publicKey: options.publicKey, purpose: options.purpose }),
    discriminatorField,
    inputField: options.inputField ?? "credentialsInput",
    sealedField: options.sealedField ?? "sealedCredentials",
    flagField: options.flagField ?? "hasCredentials",
    reject: options.rejectInput ?? defaultRejection,
    schemaFor,
    hasSchema: (data) => schemaFor(data?.[discriminatorField]) !== undefined,
  };
}

/**
 * What a write does to the credentials: `replace` them with the input, `keep` the stored ones, `clear`
 * them, or start with `none`. Both the field hook and `willHoldCredentials` go by it.
 */
function effectOf(ctx: FieldContext, { data, operation, originalDoc }: CredentialsChange): "clear" | "keep" | "none" | "replace" {
  if (!isEmptyInput(data?.[ctx.inputField])) return "replace";
  if (operation === "create") return "none";

  const next = data?.[ctx.discriminatorField];

  // Credentials sealed for one discriminator value are meaningless for another.
  return operation === "update" && next !== undefined && next !== originalDoc?.[ctx.discriminatorField] ? "clear" : "keep";
}

function willHoldCredentials(ctx: FieldContext, change: CredentialsChange): boolean {
  const effect = effectOf(ctx, change);

  return effect === "replace" || (effect === "keep" && change.originalDoc?.[ctx.flagField] === true);
}

type FieldOwner = { slug: string; versions?: { drafts?: unknown } };

/**
 * Payload stores a draft as a version. When it is published, the hooks see neither its token (reads hide
 * it) nor its input (which is never stored), so the document would keep credentials of before, perhaps
 * sealed for another discriminator value. A field cannot see its collection when the config is built.
 */
function refuseDrafts(owner: FieldOwner | null | undefined): void {
  if (!owner?.versions?.drafts) return;

  throw new APIError(`sealedCredentialsField does not support drafts. Turn off versions.drafts of "${owner.slug}".`, 500, undefined, true);
}

/** The token to store for a non-empty input, or the refusal `ctx.reject` builds. */
async function tokenFor(ctx: FieldContext, input: unknown, discriminator: string | undefined, schema: z.ZodType): Promise<string> {
  if (typeof input === "string") {
    // A token the browser sealed. Only its header can be checked here; API validates what it opens.
    if (!(await ctx.sealer.isSealed(input))) throw ctx.reject({ reason: "malformed-seal", discriminator });

    return input;
  }

  const parsed = schema.safeParse(input);

  if (!parsed.success) {
    throw ctx.reject({
      reason: "schema",
      discriminator,
      issues: parsed.error.issues.map((issue) => ({ path: issue.path.map(String), code: issue.code })),
    });
  }

  return ctx.sealer.seal(parsed.data);
}

/**
 * Runs on the input field, which comes first, so it sets the sealed and flag siblings on
 * `siblingData` before Payload moves on; Payload persists `siblingData` after the field hooks.
 */
function beforeChangeHook(ctx: FieldContext): FieldHook {
  return async ({ collection, global, operation = "create", previousSiblingDoc, siblingData }) => {
    refuseDrafts(collection ?? global);

    const data = siblingData as Record<string, unknown>;
    const originalDoc = previousSiblingDoc as Data;
    const input: unknown = data[ctx.inputField];
    const effect = effectOf(ctx, { data, operation, originalDoc });

    delete data[ctx.inputField];
    delete data[ctx.sealedField];
    delete data[ctx.flagField];

    if (effect !== "replace") {
      if (effect === "clear") data[ctx.sealedField] = null;
      if (effect !== "keep") data[ctx.flagField] = false;

      return undefined;
    }

    const value: unknown = data[ctx.discriminatorField] ?? originalDoc?.[ctx.discriminatorField];
    const discriminator = typeof value === "string" ? value : undefined;
    const schema = ctx.schemaFor(discriminator);

    if (!schema) throw ctx.reject({ reason: "unknown-discriminator", discriminator });

    data[ctx.sealedField] = await tokenFor(ctx, input, discriminator, schema);
    data[ctx.flagField] = true;

    return undefined;
  };
}

/**
 * The token never leaves CMS through Payload, whatever `overrideAccess` or `showHiddenFields` say.
 * The key is removed from the document, as the old collection hook did, so reads never show `null`.
 */
function hideSealedValueHook(ctx: FieldContext): FieldHook {
  return ({ siblingData }) => {
    delete (siblingData as Record<string, unknown>)[ctx.sealedField];

    return undefined;
  };
}

/** Inline feedback in the admin form; the beforeChange hook is what refuses the save. */
async function validateInput(sealer: Sealer, value: unknown): Promise<string | true> {
  if (typeof value !== "string" || value === "") return true;

  try {
    return (await sealer.isSealed(value)) ? true : MALFORMED_INPUT_MESSAGE;
  } catch {
    // The configured public key does not import; the beforeChange hook surfaces the SealError.
    return MISCONFIGURED_KEY_MESSAGE;
  }
}

function inputFieldConfig(ctx: FieldContext): Field {
  const { options, sealer } = ctx;
  const schemas = Object.fromEntries(Object.entries(options.schemas).map(([key, schema]) => [key, jsonSchemaOf(key, schema)]));

  return {
    name: ctx.inputField,
    type: "json",
    label: options.label ?? "Credentials",
    // Virtual and stripped after read, so there is never a value to read.
    virtual: true,
    hooks: { beforeChange: [beforeChangeHook(ctx)] },
    validate: (value: unknown) => validateInput(sealer, value),
    admin: {
      condition: (data) => ctx.hasSchema(data),
      description: options.description ?? "Write-only. Sealed in the browser; leave empty to keep the stored credentials.",
      components: {
        Field: {
          path: options.clientComponent ?? CLIENT_COMPONENT,
          clientProps: { publicKey: options.publicKey, purpose: sealer.purpose, schemas, discriminatorField: ctx.discriminatorField, flagField: ctx.flagField },
        },
      },
    },
  };
}

function fieldConfigs(ctx: FieldContext): Field[] {
  return [
    inputFieldConfig(ctx),
    {
      name: ctx.sealedField,
      type: "text",
      access: { read: () => false, create: () => false, update: () => false },
      hooks: { afterRead: [hideSealedValueHook(ctx)] },
      admin: { hidden: true },
    },
    {
      name: ctx.flagField,
      type: "checkbox",
      defaultValue: false,
      access: { create: () => false, update: () => false },
      admin: { readOnly: true, condition: (data) => ctx.hasSchema(data) },
    },
  ];
}

/**
 * Payload pieces for credentials only the API can read. The admin panel validates input against the
 * discriminator's schema and seals it in the browser; the Local API may pass an object, which is
 * validated and sealed here. The hooks live on the fields, so spreading `fields` into a collection is
 * the whole wiring: only the input field's `beforeChange` writes the sealed and flag fields, and the
 * sealed field's `afterRead` hides its value on every Payload read. Read the token server-side
 * through the database adapter (`req.payload.db`). `versions.drafts` is not supported: a write then fails.
 */
export function sealedCredentialsField(options: SealedCredentialsFieldOptions): SealedCredentialsField {
  const ctx = resolveContext(options);

  return { fields: fieldConfigs(ctx), willHoldCredentials: (change) => willHoldCredentials(ctx, change) };
}
