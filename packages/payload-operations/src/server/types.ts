import type {
  Endpoint,
  PayloadRequest
} from "payload";

import type {
  CMSOperationContract,
  CMSOperationsTree,
  InferHandlerOutput,
  InferParsedOperationInput
} from "../contract/types.js";
import type { CMSDefinedErrorFactories } from "../errors/types.js";

export interface CMSOperationMetadata<
  TOperation extends CMSOperationContract = CMSOperationContract
> {
  readonly definition: TOperation
  readonly name: string
  readonly path: string
}

export interface CMSOperationAccessContext<
  TOperation extends CMSOperationContract = CMSOperationContract
> {
  readonly operation: CMSOperationMetadata<TOperation>
  readonly req: PayloadRequest
}

export type CMSOperationAccess<
  TOperation extends CMSOperationContract = CMSOperationContract
> = (
  context: CMSOperationAccessContext<TOperation>
) => boolean | Promise<boolean>;

export interface CMSOperationHandlerContext<
  TOperation extends CMSOperationContract
> {
  readonly errors: CMSDefinedErrorFactories<TOperation>
  readonly input: InferParsedOperationInput<TOperation>
  readonly operation: CMSOperationMetadata<TOperation>
  readonly req: PayloadRequest
}

export type CMSOperationHandler<
  TOperation extends CMSOperationContract
> = (
  context: CMSOperationHandlerContext<TOperation>
) => Promise<InferHandlerOutput<TOperation>>;

export type CMSOperationHandlers<TOperations extends CMSOperationsTree> = {
  readonly [TKey in keyof TOperations]:
  TOperations[TKey] extends CMSOperationContract
    ? CMSOperationHandler<TOperations[TKey]>
    : TOperations[TKey] extends CMSOperationsTree
      ? CMSOperationHandlers<TOperations[TKey]>
      : never;
};

export type CMSOperationAccessOverrides<
  TOperations extends CMSOperationsTree
> = {
  readonly [TKey in keyof TOperations]?:
  TOperations[TKey] extends CMSOperationContract
    ? CMSOperationAccess<TOperations[TKey]>
    : TOperations[TKey] extends CMSOperationsTree
      ? CMSOperationAccessOverrides<TOperations[TKey]>
      : never;
};

/** A tree of numbers in the shape of the operations. An operation may be left out, but `undefined` is refused. */
export type CMSOperationBodyLimitOverrides<
  TOperations extends CMSOperationsTree
> = {
  readonly [TKey in keyof TOperations]?:
  TOperations[TKey] extends CMSOperationContract
    ? number
    : TOperations[TKey] extends CMSOperationsTree
      ? CMSOperationBodyLimitOverrides<TOperations[TKey]>
      : never;
};

export interface CMSOperationBodyLimits<
  TOperations extends CMSOperationsTree
> {
  /** The limit of every operation without an override. `DEFAULT_MAX_BODY_BYTES` when it is missing. */
  default?: number
  overrides?: CMSOperationBodyLimitOverrides<TOperations>
}

/** How one call of an operation ended. */
export interface CMSOperationSettledEvent {
  /** The error code of the response. Missing on success. */
  readonly code?: string
  /** Milliseconds from the start of the access check to the finished response. */
  readonly durationMs: number
  /**
   * Missing on success. For the code `INTERNAL_SERVER_ERROR` it is what the failure log gets: the original failure, or
   * for an operation error that the caller must not see an `Error` with it as `cause`. For another code it is the
   * `CMSOperationError` of the response, with its `data`.
   */
  readonly error?: unknown
  readonly operation: CMSOperationMetadata
  readonly req: PayloadRequest
  /** The HTTP status of the response. */
  readonly status: number
}

export interface CreatePayloadEndpointsOptions<
  TOperations extends CMSOperationsTree
> {
  access: {
    default: CMSOperationAccess
    overrides?: CMSOperationAccessOverrides<TOperations>
  }
  basePath?: string
  handlers: CMSOperationHandlers<TOperations>
  /**
   * Log each failure that the caller sees as `INTERNAL_SERVER_ERROR` through Payload's logger. `true` by default;
   * `false` needs `onSettled`. A failure of the observer is always logged.
   */
  logFailures?: boolean
  /** The largest request body in bytes: one number for the whole set, or a default with overrides. */
  maxBodyBytes?: CMSOperationBodyLimits<TOperations> | number
  /**
   * Called once for each call of an operation, also for a refused one. The response does not wait for a promise that it
   * returns, and a failure of the observer is logged and does not change the response.
   */
  onSettled?: (event: CMSOperationSettledEvent) => Promise<void> | void
  operations: TOperations
}

export type PayloadOperationEndpoints = readonly Endpoint[];
