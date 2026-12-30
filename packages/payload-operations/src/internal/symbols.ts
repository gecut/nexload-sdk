// Registered symbols, so that two installed copies recognise each other's contracts and errors.
export const CMS_OPERATION_SYMBOL: unique symbol = Symbol.for("@nexload-sdk/payload-operations/operation");

export const CMS_OPERATION_ERROR_SYMBOL: unique symbol = Symbol.for("@nexload-sdk/payload-operations/error");

export const CMS_OPERATION_PROMISE_ERROR_SYMBOL: unique symbol = Symbol.for("@nexload-sdk/payload-operations/promise-error");
