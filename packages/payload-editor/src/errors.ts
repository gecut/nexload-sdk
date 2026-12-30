export type PayloadEditorConfigErrorCode
  = | "PAYLOAD_EDITOR_DEFINITION_REQUIRED"
    | "PAYLOAD_EDITOR_UNKNOWN_PRESET"
    | "PAYLOAD_EDITOR_UNKNOWN_FEATURE"
    | "PAYLOAD_EDITOR_INVALID_FEATURE_OPTIONS"
    | "PAYLOAD_EDITOR_INVALID_HEADING_SIZES"
    | "PAYLOAD_EDITOR_INVALID_COLLECTIONS"
    | "PAYLOAD_EDITOR_INVALID_MAX_DEPTH"
    | "PAYLOAD_EDITOR_INVALID_EXTENSION"
    | "PAYLOAD_EDITOR_DUPLICATE_FEATURE";

const errorBrand = Symbol.for("@nexload-sdk/payload-editor/PayloadEditorConfigError");

/** A class check would miss the error of a second installed copy, and a check of the name would accept a foreign error. */
function isBrandedError (value: unknown): boolean {
  return value instanceof TypeError && Object.hasOwn(
    value, errorBrand
  );
}

export class PayloadEditorConfigError extends TypeError {
  /** `instanceof PayloadEditorConfigError` accepts an error of a second installed copy too. A subclass accepts only its own. */
  static override [Symbol.hasInstance] (value: unknown): boolean {
    return this === PayloadEditorConfigError ? isBrandedError(value) : super[Symbol.hasInstance](value);
  }

  readonly code: PayloadEditorConfigErrorCode;

  readonly path: string;

  readonly hint?: string;

  constructor (
    code: PayloadEditorConfigErrorCode,
    path: string,
    message: string,
    hint?: string
  ) {
    super(message);
    this.name = "PayloadEditorConfigError";
    this.code = code;
    this.path = path;
    this.hint = hint;
    Object.defineProperty(
      this, errorBrand, { value: true, }
    );
  }
}

/** Says whether `error` is a `PayloadEditorConfigError`, also of a second installed copy, and has `code` when one is given. */
export function isPayloadEditorConfigError (
  error: unknown,
  code?: PayloadEditorConfigErrorCode
): error is PayloadEditorConfigError {
  return error instanceof PayloadEditorConfigError && (code === undefined || error.code === code);
}
