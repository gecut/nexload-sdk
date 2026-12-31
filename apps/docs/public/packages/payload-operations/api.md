# API Reference & Compatibility

Complete public API symbol reference, entrypoint exports, and runtime compatibility matrix for Payload Operations.

**Topic:** api
**Package:** `@nexload-sdk/payload-operations` v3.0.0
**Canonical page:** https://gecut.github.io/nexload-sdk/packages/payload-operations/api/
The complete public API symbol inventory is generated automatically from package source exports:

## Functions

### `createCMSClient`

```ts
createCMSClient<TPayloadConfig extends PayloadTypesShape = UntypedPayloadTypes, const TOperations extends CMSOperationsTree = CMSOperationsTree>(options: CMSClientOptions<TOperations>) => CMSClient<TPayloadConfig, TOperations>
```

**Exported from:** `@nexload-sdk/payload-operations/cms`

Public function exported by @nexload-sdk/payload-operations.

[Source](https://github.com/gecut/nexload-sdk/blob/main/packages/payload-operations/src/cms/create-cms-client.ts#L21)

### `createOperationsClient`

```ts
createOperationsClient<const TOperations extends CMSOperationsTree = CMSOperationsTree>(options: OperationsClientOptions<TOperations>) => InferOperationsClient<TOperations>
```

**Exported from:** `@nexload-sdk/payload-operations/client`

Public function exported by @nexload-sdk/payload-operations.

[Source](https://github.com/gecut/nexload-sdk/blob/main/packages/payload-operations/src/client/create-operations-client.ts#L12)

### `createPayloadEndpoints`

```ts
createPayloadEndpoints<const TOperations extends CMSOperationsTree>(options: CreatePayloadEndpointsOptions<TOperations>) => Endpoint[]
```

**Exported from:** `@nexload-sdk/payload-operations/server`

Public function exported by @nexload-sdk/payload-operations.

[Source](https://github.com/gecut/nexload-sdk/blob/main/packages/payload-operations/src/server/create-payload-endpoints.ts#L31)

### `createPayloadFetchAdapter`

```ts
createPayloadFetchAdapter(transport: CMSClientTransport) => typeof fetch
```

**Exported from:** `@nexload-sdk/payload-operations/cms`

Public function exported by @nexload-sdk/payload-operations.

[Source](https://github.com/gecut/nexload-sdk/blob/main/packages/payload-operations/src/cms/create-cms-client.ts#L81)

### `defineCMSOperations`

```ts
defineCMSOperations<const TOperations extends CMSOperationsTree>(operations: TOperations) => TOperations
```

**Exported from:** `@nexload-sdk/payload-operations`, `@nexload-sdk/payload-operations/contract`

Public function exported by @nexload-sdk/payload-operations.

[Source](https://github.com/gecut/nexload-sdk/blob/main/packages/payload-operations/src/contract/define-cms-operations.ts#L8)

### `defineClientPlugin`

```ts
defineClientPlugin<const TPlugin extends CMSClientPlugin>(plugin: TPlugin) => TPlugin
```

**Exported from:** `@nexload-sdk/payload-operations/client`

Public function exported by @nexload-sdk/payload-operations.

[Source](https://github.com/gecut/nexload-sdk/blob/main/packages/payload-operations/src/plugins/define-client-plugin.ts#L3)

### `isCMSOperationError`

```ts
isCMSOperationError(error: unknown) => error is CMSOperationError
```

**Exported from:** `@nexload-sdk/payload-operations/errors`

Never throws, also for a value that throws when it is read.

[Source](https://github.com/gecut/nexload-sdk/blob/main/packages/payload-operations/src/errors/cms-operation-error.ts#L47)

### `isDefinedError`

```ts
isDefinedError<TError extends CMSOperationError<string, unknown, true>>(error: TError) => error is TError
isDefinedError<TError extends CMSOperationError<string, unknown, true>, TCode extends TError["code"]>(error: TError, code: TCode) => error is Extract<TError, { code: TCode; }>
isDefinedError(error: unknown, code?: string) => error is CMSOperationError<string, unknown, true>
```

**Exported from:** `@nexload-sdk/payload-operations`, `@nexload-sdk/payload-operations/errors`

Public function exported by @nexload-sdk/payload-operations.

[Source](https://github.com/gecut/nexload-sdk/blob/main/packages/payload-operations/src/errors/is-defined-error.ts#L5)

### `isTimeoutError`

```ts
isTimeoutError(error: unknown) => boolean
```

**Exported from:** `@nexload-sdk/payload-operations`, `@nexload-sdk/payload-operations/plugins/timeout`

Public function exported by @nexload-sdk/payload-operations.

[Source](https://github.com/gecut/nexload-sdk/blob/main/packages/payload-operations/src/plugins/timeout/is-timeout-error.ts#L4)

### `operation`

```ts
operation<const TInput extends z.ZodType, const TOutput extends z.ZodType, const TErrors extends CMSOperationErrorDefinitions = Readonly<Record<string, never>>>(definition: { async?: boolean; errors?: TErrors; input: TInput; output: TOutput; }) => CMSOperation<TInput, TOutput, NoInfer<TErrors>>
```

**Exported from:** `@nexload-sdk/payload-operations`, `@nexload-sdk/payload-operations/contract`

Public function exported by @nexload-sdk/payload-operations.

[Source](https://github.com/gecut/nexload-sdk/blob/main/packages/payload-operations/src/contract/operation.ts#L16)

### `safe`

```ts
safe<const TPromise extends PromiseLike<unknown>>(promise: TPromise) => Promise<CMSSafeResult<AwaitedData<TPromise>, DefinedErrorOf<TPromise>>>
```

**Exported from:** `@nexload-sdk/payload-operations`, `@nexload-sdk/payload-operations/errors`

Resolves to `[null, data, false]`, `[definedError, undefined, true]` or `[error, undefined, false]`.
Rejects only with an error that Next.js throws to steer a render, such as that of `redirect()`.

[Source](https://github.com/gecut/nexload-sdk/blob/main/packages/payload-operations/src/errors/safe.ts#L10)

### `timeoutPlugin`

```ts
timeoutPlugin(options: TimeoutPluginOptions) => { readonly name: "timeout"; readonly wrapTransport: (next: CMSClientTransport) => (request: CMSClientTransportRequest) => Promise<Response>; }
```

**Exported from:** `@nexload-sdk/payload-operations/plugins/timeout`

Public function exported by @nexload-sdk/payload-operations.

[Source](https://github.com/gecut/nexload-sdk/blob/main/packages/payload-operations/src/plugins/timeout/timeout-plugin.ts#L16)

### `toResult`

```ts
toResult<const TPromise extends PromiseLike<unknown>>(promise: TPromise) => Promise<CMSOperationResult<AwaitedData<TPromise>, RejectedErrorOf<TPromise>>>
```

**Exported from:** `@nexload-sdk/payload-operations`, `@nexload-sdk/payload-operations/errors`

Turns a call into plain data that survives serialization, for example the return value of a
`"use cache"` function. Only a defined error becomes a result. Every other error is thrown as it
is, so a cache never stores a timeout or an outage.

The return type is spelled out with exported types, so that a caller can emit declarations.

[Source](https://github.com/gecut/nexload-sdk/blob/main/packages/payload-operations/src/errors/to-result.ts#L12)

## Classes

### `CMSOperationError`

```ts
class CMSOperationError
```

**Exported from:** `@nexload-sdk/payload-operations/errors`, `@nexload-sdk/payload-operations/server`

Public classe exported by @nexload-sdk/payload-operations.

[Source](https://github.com/gecut/nexload-sdk/blob/main/packages/payload-operations/src/errors/cms-operation-error.ts#L16)

## Constants

### `DEFAULT_MAX_BODY_BYTES`

```ts
DEFAULT_MAX_BODY_BYTES: 1048576
```

**Exported from:** `@nexload-sdk/payload-operations/server`

Public constant exported by @nexload-sdk/payload-operations.

[Source](https://github.com/gecut/nexload-sdk/blob/main/packages/payload-operations/src/server/constants.ts#L1)

## Interfaces

### `CMSClient`

```ts
interface CMSClient<
  TPayloadConfig extends PayloadTypesShape = PayloadTypes,
  TOperations extends CMSOperationsTree = CMSOperationsTree
> {
  readonly operations: InferOperationsClient<TOperations>
  readonly payload: PayloadSDK<TPayloadConfig>
}
```

**Exported from:** `@nexload-sdk/payload-operations/cms`

Public interface exported by @nexload-sdk/payload-operations.

[Source](https://github.com/gecut/nexload-sdk/blob/main/packages/payload-operations/src/cms/types.ts#L30)

### `CMSClientOptions`

```ts
interface CMSClientOptions<
  TOperations extends CMSOperationsTree
> {
  basePath?: string
  operations: TOperations
  payload: CMSPayloadClientOptions
  plugins?: readonly CMSClientPlugin[]
}
```

**Exported from:** `@nexload-sdk/payload-operations/cms`

Public interface exported by @nexload-sdk/payload-operations.

[Source](https://github.com/gecut/nexload-sdk/blob/main/packages/payload-operations/src/cms/types.ts#L21)

### `CMSClientPlugin`

```ts
interface CMSClientPlugin {
  readonly name: string
  wrapTransport(next: CMSClientTransport): CMSClientTransport
}
```

**Exported from:** `@nexload-sdk/payload-operations/client`, `@nexload-sdk/payload-operations/cms`

Public interface exported by @nexload-sdk/payload-operations.

[Source](https://github.com/gecut/nexload-sdk/blob/main/packages/payload-operations/src/transport/types.ts#L21)

### `CMSClientTransportRequest`

```ts
interface CMSClientTransportRequest {
  readonly init: RequestInit
  /**
   * Set when `source` is `"operation"`. Runs `callback` once when the call has ended, its body
   * included, or at once when it has ended already. A callback that throws fails a call
   * that succeeded; a call that failed keeps its own error.
   */
  readonly onSettled?: (callback: () => void) => void
  readonly operation?: {
    readonly name: string
    readonly path: string
  }
  readonly source: "operation" | "payload"
  readonly url: string
}
```

**Exported from:** `@nexload-sdk/payload-operations/client`, `@nexload-sdk/payload-operations/cms`

Public interface exported by @nexload-sdk/payload-operations.

[Source](https://github.com/gecut/nexload-sdk/blob/main/packages/payload-operations/src/transport/types.ts#L1)

### `CMSOperation`

```ts
interface CMSOperation<
  TInputSchema extends z.ZodType = z.ZodType,
  TOutputSchema extends z.ZodType = z.ZodType,
  TErrors extends CMSOperationErrorDefinitions = CMSOperationErrorDefinitions
> {
  readonly [CMS_OPERATION_SYMBOL]: true
  /** `true` when the schemas of the operation run asynchronously. */
  readonly async: boolean
  readonly errors: TErrors
  readonly input: TInputSchema
  readonly output: TOutputSchema
}
```

**Exported from:** `@nexload-sdk/payload-operations`, `@nexload-sdk/payload-operations/contract`

Public interface exported by @nexload-sdk/payload-operations.

[Source](https://github.com/gecut/nexload-sdk/blob/main/packages/payload-operations/src/contract/types.ts#L20)

### `CMSOperationAccessContext`

```ts
interface CMSOperationAccessContext<
  TOperation extends CMSOperationContract = CMSOperationContract
> {
  readonly operation: CMSOperationMetadata<TOperation>
  readonly req: PayloadRequest
}
```

**Exported from:** `@nexload-sdk/payload-operations/server`

Public interface exported by @nexload-sdk/payload-operations.

[Source](https://github.com/gecut/nexload-sdk/blob/main/packages/payload-operations/src/server/types.ts#L22)

### `CMSOperationBodyLimits`

```ts
interface CMSOperationBodyLimits<
  TOperations extends CMSOperationsTree
> {
  /** The limit of every operation without an override. `DEFAULT_MAX_BODY_BYTES` when it is missing. */
  default?: number
  overrides?: CMSOperationBodyLimitOverrides<TOperations>
}
```

**Exported from:** `@nexload-sdk/payload-operations/server`

Public interface exported by @nexload-sdk/payload-operations.

[Source](https://github.com/gecut/nexload-sdk/blob/main/packages/payload-operations/src/server/types.ts#L82)

### `CMSOperationErrorJSON`

```ts
interface CMSOperationErrorJSON {
  code: string
  data?: unknown
  defined: boolean
  message: string
  status: number
}
```

**Exported from:** `@nexload-sdk/payload-operations`, `@nexload-sdk/payload-operations/errors`

Public interface exported by @nexload-sdk/payload-operations.

[Source](https://github.com/gecut/nexload-sdk/blob/main/packages/payload-operations/src/errors/types.ts#L10)

### `CMSOperationHandlerContext`

```ts
interface CMSOperationHandlerContext<
  TOperation extends CMSOperationContract
> {
  readonly errors: CMSDefinedErrorFactories<TOperation>
  readonly input: InferParsedOperationInput<TOperation>
  readonly operation: CMSOperationMetadata<TOperation>
  readonly req: PayloadRequest
}
```

**Exported from:** `@nexload-sdk/payload-operations/server`

Public interface exported by @nexload-sdk/payload-operations.

[Source](https://github.com/gecut/nexload-sdk/blob/main/packages/payload-operations/src/server/types.ts#L35)

### `CMSOperationMetadata`

```ts
interface CMSOperationMetadata<
  TOperation extends CMSOperationContract = CMSOperationContract
> {
  readonly definition: TOperation
  readonly name: string
  readonly path: string
}
```

**Exported from:** `@nexload-sdk/payload-operations/server`

Public interface exported by @nexload-sdk/payload-operations.

[Source](https://github.com/gecut/nexload-sdk/blob/main/packages/payload-operations/src/server/types.ts#L14)

### `CMSOperationSettledEvent`

```ts
interface CMSOperationSettledEvent {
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
```

**Exported from:** `@nexload-sdk/payload-operations/server`

How one call of an operation ended.

[Source](https://github.com/gecut/nexload-sdk/blob/main/packages/payload-operations/src/server/types.ts#L91)

### `CMSPayloadClientOptions`

```ts
interface CMSPayloadClientOptions {
  baseInit?: RequestInit
  baseURL: string
  fetch?: typeof fetch
}
```

**Exported from:** `@nexload-sdk/payload-operations/cms`

Public interface exported by @nexload-sdk/payload-operations.

[Source](https://github.com/gecut/nexload-sdk/blob/main/packages/payload-operations/src/cms/types.ts#L15)

### `CMSValidationErrorData`

```ts
interface CMSValidationErrorData {
  issues: Array<{
    code?: string
    message: string
    path: Array<number | string>
  }>
}
```

**Exported from:** `@nexload-sdk/payload-operations`, `@nexload-sdk/payload-operations/errors`

Public interface exported by @nexload-sdk/payload-operations.

[Source](https://github.com/gecut/nexload-sdk/blob/main/packages/payload-operations/src/errors/types.ts#L18)

### `CreatePayloadEndpointsOptions`

```ts
interface CreatePayloadEndpointsOptions<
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
```

**Exported from:** `@nexload-sdk/payload-operations/server`

Public interface exported by @nexload-sdk/payload-operations.

[Source](https://github.com/gecut/nexload-sdk/blob/main/packages/payload-operations/src/server/types.ts#L108)

### `OperationsClientOptions`

```ts
interface OperationsClientOptions<
  TOperations extends CMSOperationsTree = CMSOperationsTree
> {
  baseInit?: RequestInit
  basePath?: string
  baseURL: string
  fetch?: typeof fetch
  operations: TOperations
  plugins?: readonly CMSClientPlugin[]
}
```

**Exported from:** `@nexload-sdk/payload-operations/client`

Public interface exported by @nexload-sdk/payload-operations.

[Source](https://github.com/gecut/nexload-sdk/blob/main/packages/payload-operations/src/client/types.ts#L12)

### `TimeoutPluginOptions`

```ts
interface TimeoutPluginOptions {
  /** Milliseconds for the whole call, its body included. A function chooses them for each request. */
  timeout: number | ((request: CMSClientTransportRequest) => number)
}
```

**Exported from:** `@nexload-sdk/payload-operations/plugins/timeout`

Public interface exported by @nexload-sdk/payload-operations.

[Source](https://github.com/gecut/nexload-sdk/blob/main/packages/payload-operations/src/plugins/timeout/timeout-plugin.ts#L11)

## Types

### `CMSClientTransport`

```ts
type CMSClientTransport = (
  request: CMSClientTransportRequest
) => Promise<Response>;
```

**Exported from:** `@nexload-sdk/payload-operations/client`, `@nexload-sdk/payload-operations/cms`

Public type exported by @nexload-sdk/payload-operations.

[Source](https://github.com/gecut/nexload-sdk/blob/main/packages/payload-operations/src/transport/types.ts#L17)

### `CMSDefinedErrorFactories`

```ts
type CMSDefinedErrorFactories<
  TOperation extends CMSOperationContract
> = {
  readonly [TCode in keyof TOperation["errors"] & string]:
  ErrorFactoryFromDefinition<TCode, TOperation["errors"][TCode]>;
};
```

**Exported from:** `@nexload-sdk/payload-operations`, `@nexload-sdk/payload-operations/errors`

Public type exported by @nexload-sdk/payload-operations.

[Source](https://github.com/gecut/nexload-sdk/blob/main/packages/payload-operations/src/errors/types.ts#L54)

### `CMSDefinedOperationError`

```ts
type CMSDefinedOperationError<
  TOperation extends CMSOperationContract = CMSOperationContract
> = {
  [TCode in keyof TOperation["errors"] & string]: DefinedErrorFromDefinition<
    TCode,
    TOperation["errors"][TCode]
  >;
}[keyof TOperation["errors"] & string];
```

**Exported from:** `@nexload-sdk/payload-operations`, `@nexload-sdk/payload-operations/errors`

Public type exported by @nexload-sdk/payload-operations.

[Source](https://github.com/gecut/nexload-sdk/blob/main/packages/payload-operations/src/errors/types.ts#L33)

### `CMSOperationAccess`

```ts
type CMSOperationAccess<
  TOperation extends CMSOperationContract = CMSOperationContract
> = (
  context: CMSOperationAccessContext<TOperation>
) => boolean | Promise<boolean>;
```

**Exported from:** `@nexload-sdk/payload-operations/server`

Public type exported by @nexload-sdk/payload-operations.

[Source](https://github.com/gecut/nexload-sdk/blob/main/packages/payload-operations/src/server/types.ts#L29)

### `CMSOperationAccessOverrides`

```ts
type CMSOperationAccessOverrides<
  TOperations extends CMSOperationsTree
> = {
  readonly [TKey in keyof TOperations]?:
  TOperations[TKey] extends CMSOperationContract
    ? CMSOperationAccess<TOperations[TKey]>
    : TOperations[TKey] extends CMSOperationsTree
      ? CMSOperationAccessOverrides<TOperations[TKey]>
      : never;
};
```

**Exported from:** `@nexload-sdk/payload-operations/server`

Public type exported by @nexload-sdk/payload-operations.

[Source](https://github.com/gecut/nexload-sdk/blob/main/packages/payload-operations/src/server/types.ts#L59)

### `CMSOperationBodyLimitOverrides`

```ts
type CMSOperationBodyLimitOverrides<
  TOperations extends CMSOperationsTree
> = {
  readonly [TKey in keyof TOperations]?:
  TOperations[TKey] extends CMSOperationContract
    ? number
    : TOperations[TKey] extends CMSOperationsTree
      ? CMSOperationBodyLimitOverrides<TOperations[TKey]>
      : never;
};
```

**Exported from:** `@nexload-sdk/payload-operations/server`

A tree of numbers in the shape of the operations. An operation may be left out, but `undefined` is refused.

[Source](https://github.com/gecut/nexload-sdk/blob/main/packages/payload-operations/src/server/types.ts#L71)

### `CMSOperationCallOptions`

```ts
type CMSOperationCallOptions = Omit<RequestInit, "body" | "method">;
```

**Exported from:** `@nexload-sdk/payload-operations`, `@nexload-sdk/payload-operations/contract`

Public type exported by @nexload-sdk/payload-operations.

[Source](https://github.com/gecut/nexload-sdk/blob/main/packages/payload-operations/src/contract/types.ts#L37)

### `CMSOperationContract`

```ts
type CMSOperationContract = CMSOperation;
```

**Exported from:** `@nexload-sdk/payload-operations`, `@nexload-sdk/payload-operations/contract`

Public type exported by @nexload-sdk/payload-operations.

[Source](https://github.com/gecut/nexload-sdk/blob/main/packages/payload-operations/src/contract/types.ts#L33)

### `CMSOperationErrorDefinition`

```ts
type CMSOperationErrorDefinition<
  TDataSchema extends z.ZodType | undefined = z.ZodType | undefined
> = Readonly<{
  data?: TDataSchema
  message: string
  status: number
}>;
```

**Exported from:** `@nexload-sdk/payload-operations`, `@nexload-sdk/payload-operations/contract`

Public type exported by @nexload-sdk/payload-operations.

[Source](https://github.com/gecut/nexload-sdk/blob/main/packages/payload-operations/src/contract/types.ts#L8)

### `CMSOperationErrorDefinitions`

```ts
type CMSOperationErrorDefinitions = Readonly<
  Record<string, CMSOperationErrorDefinition<z.ZodType | undefined>>
>;
```

**Exported from:** `@nexload-sdk/payload-operations`, `@nexload-sdk/payload-operations/contract`

Public type exported by @nexload-sdk/payload-operations.

[Source](https://github.com/gecut/nexload-sdk/blob/main/packages/payload-operations/src/contract/types.ts#L16)

### `CMSOperationHandler`

```ts
type CMSOperationHandler<
  TOperation extends CMSOperationContract
> = (
  context: CMSOperationHandlerContext<TOperation>
) => Promise<InferHandlerOutput<TOperation>>;
```

**Exported from:** `@nexload-sdk/payload-operations/server`

Public type exported by @nexload-sdk/payload-operations.

[Source](https://github.com/gecut/nexload-sdk/blob/main/packages/payload-operations/src/server/types.ts#L44)

### `CMSOperationHandlers`

```ts
type CMSOperationHandlers<TOperations extends CMSOperationsTree> = {
  readonly [TKey in keyof TOperations]:
  TOperations[TKey] extends CMSOperationContract
    ? CMSOperationHandler<TOperations[TKey]>
    : TOperations[TKey] extends CMSOperationsTree
      ? CMSOperationHandlers<TOperations[TKey]>
      : never;
};
```

**Exported from:** `@nexload-sdk/payload-operations/server`

Public type exported by @nexload-sdk/payload-operations.

[Source](https://github.com/gecut/nexload-sdk/blob/main/packages/payload-operations/src/server/types.ts#L50)

### `CMSOperationPromise`

```ts
type CMSOperationPromise<TData, TError> = Promise<TData> & { readonly [CMS_OPERATION_PROMISE_ERROR_SYMBOL]?: TError };
```

**Exported from:** `@nexload-sdk/payload-operations`, `@nexload-sdk/payload-operations/contract`

What a call returns: a promise that names the declared errors of its operation in its type.

[Source](https://github.com/gecut/nexload-sdk/blob/main/packages/payload-operations/src/contract/types.ts#L40)

### `CMSOperationResult`

```ts
type CMSOperationResult<TData, TDefinedError = CMSOperationError>
  = | { readonly data: TData, readonly ok: true }
    | { readonly error: CMSSerializedError<TDefinedError>, readonly ok: false };
```

**Exported from:** `@nexload-sdk/payload-operations`, `@nexload-sdk/payload-operations/errors`

Public type exported by @nexload-sdk/payload-operations.

[Source](https://github.com/gecut/nexload-sdk/blob/main/packages/payload-operations/src/errors/types.ts#L97)

### `CMSOperationsTree`

```ts
type CMSOperationsTree = Readonly<{ [key: string]: CMSOperationContract | CMSOperationsTree }>;
```

**Exported from:** `@nexload-sdk/payload-operations`, `@nexload-sdk/payload-operations/contract`

Public type exported by @nexload-sdk/payload-operations.

[Source](https://github.com/gecut/nexload-sdk/blob/main/packages/payload-operations/src/contract/types.ts#L35)

### `CMSSafeResult`

```ts
type CMSSafeResult<TData, TDefinedError>
  = | readonly [error: null, data: TData, isDefined: false]
    | readonly [
      error: TDefinedError,
      data: undefined,
      isDefined: true
    ]
    | readonly [error: unknown, data: undefined, isDefined: false];
```

**Exported from:** `@nexload-sdk/payload-operations`, `@nexload-sdk/payload-operations/errors`

Public type exported by @nexload-sdk/payload-operations.

[Source](https://github.com/gecut/nexload-sdk/blob/main/packages/payload-operations/src/errors/types.ts#L61)

### `CMSSerializedError`

```ts
type CMSSerializedError<TDefinedError = CMSOperationError>
  = TDefinedError extends CMSOperationError<infer TCode, infer TData>
    ? {
      readonly code: TCode
      readonly data: TData
      readonly message: string
      readonly status: number
    }
    : never;
```

**Exported from:** `@nexload-sdk/payload-operations`, `@nexload-sdk/payload-operations/errors`

A defined error as plain data. A union of errors gives a union that `code` narrows.

[Source](https://github.com/gecut/nexload-sdk/blob/main/packages/payload-operations/src/errors/types.ts#L87)

### `CreateOperationsClientOptions`

```ts
type CreateOperationsClientOptions<
  TOperations extends CMSOperationsTree = CMSOperationsTree
> = OperationsClientOptions<TOperations>;
```

**Exported from:** `@nexload-sdk/payload-operations/client`

Public type exported by @nexload-sdk/payload-operations.

[Source](https://github.com/gecut/nexload-sdk/blob/main/packages/payload-operations/src/client/types.ts#L23)

### `InferHandlerOutput`

```ts
type InferHandlerOutput<TOperation extends CMSOperationContract>
  = z.output<TOperation["output"]>;
```

**Exported from:** `@nexload-sdk/payload-operations`, `@nexload-sdk/payload-operations/contract`

Public type exported by @nexload-sdk/payload-operations.

[Source](https://github.com/gecut/nexload-sdk/blob/main/packages/payload-operations/src/contract/types.ts#L52)

### `InferOperationInput`

```ts
type InferOperationInput<TOperation extends CMSOperationContract>
  = z.input<TOperation["input"]>;
```

**Exported from:** `@nexload-sdk/payload-operations`, `@nexload-sdk/payload-operations/contract`

Public type exported by @nexload-sdk/payload-operations.

[Source](https://github.com/gecut/nexload-sdk/blob/main/packages/payload-operations/src/contract/types.ts#L42)

### `InferOperationOutput`

```ts
type InferOperationOutput<TOperation extends CMSOperationContract>
  = z.output<TOperation["output"]>;
```

**Exported from:** `@nexload-sdk/payload-operations`, `@nexload-sdk/payload-operations/contract`

Public type exported by @nexload-sdk/payload-operations.

[Source](https://github.com/gecut/nexload-sdk/blob/main/packages/payload-operations/src/contract/types.ts#L49)

### `InferOperationsClient`

```ts
type InferOperationsClient<TOperations extends CMSOperationsTree> = {
  readonly [TKey in keyof TOperations]:
  TOperations[TKey] extends CMSOperationContract
    ? CMSOperationMethod<TOperations[TKey]>
    : TOperations[TKey] extends CMSOperationsTree
      ? InferOperationsClient<TOperations[TKey]>
      : never;
};
```

**Exported from:** `@nexload-sdk/payload-operations/client`, `@nexload-sdk/payload-operations/cms`

Public type exported by @nexload-sdk/payload-operations.

[Source](https://github.com/gecut/nexload-sdk/blob/main/packages/payload-operations/src/client/types.ts#L35)

### `InferParsedOperationInput`

```ts
type InferParsedOperationInput<
  TOperation extends CMSOperationContract
> = z.output<TOperation["input"]>;
```

**Exported from:** `@nexload-sdk/payload-operations`, `@nexload-sdk/payload-operations/contract`

Public type exported by @nexload-sdk/payload-operations.

[Source](https://github.com/gecut/nexload-sdk/blob/main/packages/payload-operations/src/contract/types.ts#L45)

### `PayloadOperationEndpoints`

```ts
type PayloadOperationEndpoints = readonly Endpoint[];
```

**Exported from:** `@nexload-sdk/payload-operations/server`

Public type exported by @nexload-sdk/payload-operations.

[Source](https://github.com/gecut/nexload-sdk/blob/main/packages/payload-operations/src/server/types.ts#L132)

***

## Exported Subpaths

To preserve clean bundle boundaries and prevent leaking Payload server code into client applications, `@nexload-sdk/payload-operations` exposes explicit subpaths:

| Subpath | Target Environment | Description |
|---|---|---|
| `@nexload-sdk/payload-operations` | Universal (Browser/Node) | Root entrypoint exporting `operation`, `defineCMSOperations`, `safe`, `toResult`, `isDefinedError`, `isTimeoutError`, and types. Pure, depends only on `zod` (no client, no payload, no `@payloadcms/sdk`). |
| `@nexload-sdk/payload-operations/contract` | Universal (Browser/Node) | Pure contract modeling: `defineCMSOperations`, `operation`, and type inference helpers (`InferOperationInput`, `InferOperationOutput`, etc.). |
| `@nexload-sdk/payload-operations/errors` | Universal (Browser/Node) | Error boundaries and pattern matching: `safe`, `toResult`, `isDefinedError`, `CMSOperationError`, `isCMSOperationError`, and types. |
| `@nexload-sdk/payload-operations/client` | Universal (Browser/Node) | Pure operations client: `createOperationsClient`, `defineClientPlugin`, `InferOperationsClient`, and transport types. Zero `@payloadcms/sdk` dependency. |
| `@nexload-sdk/payload-operations/cms` | Universal (Browser/Node) | Integrated CMS client: `createCMSClient`, `createPayloadFetchAdapter`, and types. Requires `@payloadcms/sdk` (optional peer). |
| `@nexload-sdk/payload-operations/plugins/timeout` | Universal (Browser/Node) | Timeout plugin: `timeoutPlugin`, `isTimeoutError`, and `TimeoutPluginOptions`. |
| `@nexload-sdk/payload-operations/server` | **Node.js / Payload Server Only** | Server endpoint generator: `createPayloadEndpoints`, `CMSOperationError`, `DEFAULT_MAX_BODY_BYTES`, and server types such as `CMSOperationSettledEvent` and `CMSOperationBodyLimits`. Never import in client bundles! |

***

## Runtime Compatibility Matrix

| Runtime / Engine | Version Requirement | Verification Status |
|---|---|---|
| **Node.js** | `^22.23.5 \|\| ^24.22.3 \|\| >=26.13.1` | Tested on Node 22 and 24 |
| **Payload CMS** (`payload`) | `>=3.95.0 <4.0.0` | Tested on 3.95.0 and 3.97.0 |
| **`@payloadcms/sdk`** | `>=3.95.0 <4.0.0` | Optional peer dependency (required only for `./cms`) |
| **Zod** (`zod`) | `>=4.6.0 <5.0.0` | Tested on Zod 4.6.7 |
| **Module Format** | ESM only | Native ECMAScript Modules (`"type": "module"`) |
| **Side Effects** | `false` | Tree-shaking enabled across all bundlers |
