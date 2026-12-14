import type { CollectionAfterReadHook, CollectionBeforeChangeHook, Field } from "payload";

import { APIError } from "payload";
import { z } from "zod";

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

export type SealedCredentialsField = {
  /** Spread into the collection's top-level `fields`. */
  fields: Field[];
  /** Register both on the collection: `hooks: { beforeChange: [...], afterRead: [...] }`. */
  hooks: { beforeChange: CollectionBeforeChangeHook; afterRead: CollectionAfterReadHook };
  /** The server-side sealer bound to `publicKey` and `purpose`. */
  sealer: Sealer;
};

type Data = Record<string, unknown> | undefined;

function jsonSchemaOf(key: string, schema: z.ZodType): CredentialsJsonSchema {
  try {
    return z.toJSONSchema(schema, { io: "input" }) as CredentialsJsonSchema;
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

/**
 * Payload pieces for credentials only the API can read. The admin panel validates input against the
 * discriminator's schema and seals it in the browser; the Local API may pass an object, which is
 * validated and sealed here. Only the hooks write the sealed and flag fields, and every Payload read
 * strips the sealed value; read it server-side through the database adapter (`req.payload.db`).
 */
export function sealedCredentialsField(options: SealedCredentialsFieldOptions): SealedCredentialsField {
  const sealer = createSealer({ publicKey: options.publicKey, purpose: options.purpose });
  const discriminatorField = options.discriminatorField ?? "type";
  const inputField = options.inputField ?? "credentialsInput";
  const sealedField = options.sealedField ?? "sealedCredentials";
  const flagField = options.flagField ?? "hasCredentials";
  const reject = options.rejectInput ?? defaultRejection;
  const keys = Object.keys(options.schemas);

  if (keys.length === 0) throw new TypeError("sealedCredentialsField: schemas must hold at least one schema");

  const jsonSchemas = Object.fromEntries(keys.map((key) => [key, jsonSchemaOf(key, options.schemas[key] as z.ZodType)]));
  const schemaFor = (value: unknown): z.ZodType | undefined =>
    typeof value === "string" && Object.hasOwn(options.schemas, value) ? options.schemas[value] : undefined;
  const hasSchema = (data: Data) => schemaFor(data?.[discriminatorField]) !== undefined;

  const beforeChange: CollectionBeforeChangeHook = async ({ data, operation, originalDoc }) => {
    const input: unknown = data[inputField];

    delete data[inputField];
    delete data[sealedField];
    delete data[flagField];

    if (isEmptyInput(input)) {
      const changed = operation === "update" && data[discriminatorField] !== undefined && data[discriminatorField] !== originalDoc?.[discriminatorField];

      // Credentials sealed for one discriminator value are meaningless for another.
      if (changed) data[sealedField] = null;
      if (operation === "create" || changed) data[flagField] = false;

      return data;
    }

    const value: unknown = data[discriminatorField] ?? originalDoc?.[discriminatorField];
    const discriminator = typeof value === "string" ? value : undefined;
    const schema = schemaFor(discriminator);

    if (!schema) throw reject({ reason: "unknown-discriminator", discriminator });

    if (typeof input === "string") {
      // A token the browser sealed. Only its header can be checked here; API validates what it opens.
      if (!(await sealer.isSealed(input))) throw reject({ reason: "malformed-seal", discriminator });

      data[sealedField] = input;
      data[flagField] = true;

      return data;
    }

    const parsed = schema.safeParse(input);

    if (!parsed.success) {
      throw reject({
        reason: "schema",
        discriminator,
        issues: parsed.error.issues.map((issue) => ({ path: issue.path.map(String), code: issue.code })),
      });
    }

    data[sealedField] = await sealer.seal(parsed.data);
    data[flagField] = true;

    return data;
  };

  /** The token never leaves CMS through Payload, whatever `overrideAccess` or `showHiddenFields` say. */
  const afterRead: CollectionAfterReadHook = ({ doc }) => {
    delete doc[sealedField];
    delete doc[inputField];

    return doc;
  };

  const fields: Field[] = [
    {
      name: inputField,
      type: "json",
      label: options.label ?? "Credentials",
      // Virtual and stripped after read, so there is never a value to read.
      virtual: true,
      // Inline feedback in the admin form; the beforeChange hook is what refuses the save.
      validate: async (value: unknown) => {
        if (typeof value !== "string" || value === "") return true;

        try {
          return (await sealer.isSealed(value)) ? true : "Fix the credential errors, or clear every credential to keep the stored ones.";
        } catch {
          // The configured public key does not import; the beforeChange hook surfaces the SealError.
          return "The seal public key is misconfigured on the server. Contact the developer.";
        }
      },
      admin: {
        condition: (data) => hasSchema(data),
        description: options.description ?? "Write-only. Sealed in the browser; leave empty to keep the stored credentials.",
        components: {
          Field: {
            path: options.clientComponent ?? CLIENT_COMPONENT,
            clientProps: { publicKey: options.publicKey, purpose: sealer.purpose, schemas: jsonSchemas, discriminatorField, flagField },
          },
        },
      },
    },
    {
      name: sealedField,
      type: "text",
      access: { read: () => false, create: () => false, update: () => false },
      admin: { hidden: true },
    },
    {
      name: flagField,
      type: "checkbox",
      defaultValue: false,
      access: { create: () => false, update: () => false },
      admin: { readOnly: true, condition: (data) => hasSchema(data) },
    },
  ];

  return { fields, hooks: { beforeChange, afterRead }, sealer };
}
