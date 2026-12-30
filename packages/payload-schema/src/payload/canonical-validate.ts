import type { Validate } from "payload";

import { validations } from "payload";

import type { FieldSeed } from "../internal/field-definition.js";

import { parseCanonical } from "../internal/canonical-parse.js";
import { issuesMessage } from "./canonical-issues.js";

const canonicalValidateKey = Symbol.for("@nexload-sdk/payload-schema/canonical-validate");
const accept: Validate = () => true;

export function isCanonicalValidate (value: unknown): boolean {
  return typeof value === "function" && Object.hasOwn(
    value, canonicalValidateKey
  );
}

/** The `validate` that the field would have without a canonical schema. Payload adds its own only to a field without one. */
function ownValidate (
  payloadType: string, own: PropertyDescriptor | undefined, options: Parameters<Validate>[1]
): Validate {
  // `options` holds every property of the field, so it stands for the field that a getter belongs to.
  const validate: unknown = own?.get ? own.get.call(options) : own?.value;

  if (validate !== undefined) return typeof validate === "function" ? validate as Validate : accept;
  if ("virtual" in options && options.virtual) return accept;

  return (validations[payloadType as keyof typeof validations] as Validate | undefined) ?? accept;
}

/** The admin form asks while someone types: an emptied input is `""`, and rows are a number. */
function isUnfinishedEntry (
  payloadType: string, value: unknown, event: unknown
): boolean {
  if (event !== "onChange") return false;

  return value === "" || (typeof value === "number" && (payloadType === "array" || payloadType === "blocks"));
}

/** Reports the canonical issues as the text of the field, then asks the `validate` of the host or of Payload. */
export function canonicalValidate (
  seed: FieldSeed, entity: string, fieldPath: string, own: PropertyDescriptor | undefined
): Validate {
  const { isEmpty, kind, payloadType, runtimeSchema, } = seed;
  const validate: Validate = (
    value: unknown, options
  ) => {
    const ask = (candidate: unknown): ReturnType<Validate> => ownValidate(
      payloadType, own, options
    )(
      candidate, options
    );

    if (value === null || value === undefined || !runtimeSchema) return ask(value);
    if (typeof value === "string" && isEmpty?.(value)) return ask(null);
    if (isUnfinishedEntry(
      payloadType, value, options.event
    )) return ask(value);
    const result = parseCanonical(
      runtimeSchema, value, { entity, fieldPath, fieldKind: kind, }
    );

    return result.success ? ask(result.data) : issuesMessage(result.error);
  };

  return Object.defineProperty(
    validate, canonicalValidateKey, { value: true, }
  );
}
