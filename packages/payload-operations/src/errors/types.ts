import type { z } from "zod";

import type {
  CMSOperationContract,
  CMSOperationErrorDefinition
} from "../contract/types.js";
import type { CMS_OPERATION_PROMISE_ERROR_SYMBOL } from "../internal/symbols.js";
import type { CMSOperationError } from "./cms-operation-error.js";

export interface CMSOperationErrorJSON {
  code: string
  data?: unknown
  defined: boolean
  message: string
  status: number
}

export interface CMSValidationErrorData {
  issues: Array<{
    code?: string
    message: string
    path: Array<number | string>
  }>
}

type DefinedErrorFromDefinition<
  TCode extends string,
  TDefinition extends CMSOperationErrorDefinition
> = TDefinition extends { readonly data: infer TSchema extends z.ZodType }
  ? CMSOperationError<TCode, z.output<TSchema>, true>
  : CMSOperationError<TCode, undefined, true>;

export type CMSDefinedOperationError<
  TOperation extends CMSOperationContract = CMSOperationContract
> = {
  [TCode in keyof TOperation["errors"] & string]: DefinedErrorFromDefinition<
    TCode,
    TOperation["errors"][TCode]
  >;
}[keyof TOperation["errors"] & string];

type ErrorFactoryFromDefinition<
  TCode extends string,
  TDefinition extends CMSOperationErrorDefinition
> = TDefinition extends { readonly data: infer TSchema extends z.ZodType }
  ? (options: {
    cause?: unknown
    data: z.output<TSchema>
  }) => CMSOperationError<TCode, z.output<TSchema>, true>
  : (
    options?: { cause?: unknown }
  ) => CMSOperationError<TCode, undefined, true>;

export type CMSDefinedErrorFactories<
  TOperation extends CMSOperationContract
> = {
  readonly [TCode in keyof TOperation["errors"] & string]:
  ErrorFactoryFromDefinition<TCode, TOperation["errors"][TCode]>;
};

export type CMSSafeResult<TData, TDefinedError>
  = | readonly [error: null, data: TData, isDefined: false]
    | readonly [
      error: TDefinedError,
      data: undefined,
      isDefined: true
    ]
    | readonly [error: unknown, data: undefined, isDefined: false];

/** The data of a call. */
export type AwaitedData<TPromise> = TPromise extends PromiseLike<infer TData>
  ? Awaited<TData>
  : never;

/** The defined errors of a call. `never` when the promise does not name them. */
export type DefinedErrorOf<TPromise> = TPromise extends { readonly [CMS_OPERATION_PROMISE_ERROR_SYMBOL]?: infer TError }
  ? TError
  : never;

/** A defined error as plain data. A union of errors gives a union that `code` narrows. */
export type CMSSerializedError<TDefinedError = CMSOperationError>
  = TDefinedError extends CMSOperationError<infer TCode, infer TData>
    ? {
      readonly code: TCode
      readonly data: TData
      readonly message: string
      readonly status: number
    }
    : never;

export type CMSOperationResult<TData, TDefinedError = CMSOperationError>
  = | { readonly data: TData, readonly ok: true }
    | { readonly error: CMSSerializedError<TDefinedError>, readonly ok: false };

/** The result of a call. A promise that does not name its errors can still reject with any of them. */
export type CMSOperationResultOf<TPromise> = CMSOperationResult<
  AwaitedData<TPromise>,
  typeof CMS_OPERATION_PROMISE_ERROR_SYMBOL extends keyof TPromise
    ? DefinedErrorOf<TPromise>
    : CMSOperationError
>;
