/**
 * Keys that every copy of this package shares in one process. A workspace can install two copies, for another version or
 * another set of peers, so a class or a local symbol does not recognise the objects of the other copy.
 *
 * The number after `@` is the format version. Raise it when an older copy cannot read the object.
 */
export const entityBindingSymbol: unique symbol = Symbol.for("@nexload-sdk/payload-schema/entity-binding@1");
export const fieldSeedSymbol: unique symbol = Symbol.for("@nexload-sdk/payload-schema/field-seed@1");
/** On a `validate` that reports the canonical issues of its field. */
export const canonicalValidateSymbol: unique symbol = Symbol.for("@nexload-sdk/payload-schema/canonical-validate");
export const schemaErrorSymbol: unique symbol = Symbol.for("@nexload-sdk/payload-schema/PayloadSchemaError");

export const otherMajorHint = "An object of another major version of this package is not accepted.";
