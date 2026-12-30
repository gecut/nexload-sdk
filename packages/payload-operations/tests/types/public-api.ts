import type { PayloadSDK } from "@payloadcms/sdk";
import { z } from "zod";

import {
  defineCMSOperations,
  isDefinedError,
  isTimeoutError,
  operation,
  safe,
  toResult,
  type CMSDefinedErrorFactories,
  type CMSDefinedOperationError,
  type CMSOperation,
  type CMSOperationCallOptions,
  type CMSOperationContract,
  type CMSOperationErrorDefinition,
  type CMSOperationErrorDefinitions,
  type CMSOperationErrorJSON,
  type CMSOperationResult,
  type CMSOperationsTree,
  type CMSSafeResult,
  type CMSSerializedError,
  type CMSValidationErrorData,
  type InferHandlerOutput,
  type InferOperationInput,
  type InferOperationOutput,
  type InferParsedOperationInput,
} from "../../src/index.js";
import {
  createOperationsClient,
  defineClientPlugin,
  type CMSClientPlugin,
  type CMSClientTransport,
  type CMSClientTransportRequest,
  type CreateOperationsClientOptions,
  type InferOperationsClient,
  type OperationsClientOptions,
} from "../../src/client/index.js";
import {
  createCMSClient,
  type CMSClient,
  type CMSClientOptions,
  type CMSPayloadClientOptions,
} from "../../src/cms/index.js";
import {
  defineCMSOperations as contractDefineCMSOperations,
  operation as contractOperation,
} from "../../src/contract/index.js";
import {
  CMSOperationError as errorsCMSOperationError,
  isCMSOperationError as errorsIsCMSOperationError,
  isDefinedError as errorsIsDefinedError,
  safe as errorsSafe,
  toResult as errorsToResult,
} from "../../src/errors/index.js";
import {
  isTimeoutError as timeoutIsTimeoutError,
  timeoutPlugin,
  type TimeoutPluginOptions,
} from "../../src/plugins/timeout/index.js";
import {
  CMSOperationError,
  createPayloadEndpoints,
  DEFAULT_MAX_BODY_BYTES,
  type CMSOperationAccess,
  type CMSOperationAccessContext,
  type CMSOperationAccessOverrides,
  type CMSOperationBodyLimitOverrides,
  type CMSOperationBodyLimits,
  type CMSOperationHandler,
  type CMSOperationHandlerContext,
  type CMSOperationHandlers,
  type CMSOperationMetadata,
  type CMSOperationSettledEvent,
  type CreatePayloadEndpointsOptions,
  type PayloadOperationEndpoints,
} from "../../src/server/index.js";

type Exact<X, Y> =
  (<T>() => T extends X ? 1 : 2) extends
  (<T>() => T extends Y ? 1 : 2) ? true : false;

// 1. Contract & Operation Tree definition
const operations = defineCMSOperations({
  ping: operation({
    input: z.object({ message: z.string() }),
    output: z.object({ reply: z.string() }),
    errors: {
      NOT_FOUND: {
        status: 404,
        message: "Resource not found",
        data: z.object({ id: z.string() }),
      },
    },
  }),
  nested: {
    run: operation({
      input: z.void(),
      output: z.boolean(),
    }),
  },
});

// async is optional in the definition and always a boolean on the operation
const assertOperationAsync: Exact<typeof operations.ping.async, boolean> = true;
const asyncOperation = operation({ async: true, input: z.void(), output: z.boolean() });
const assertAsyncOutput: Exact<InferOperationOutput<typeof asyncOperation>, boolean> = true;
void [assertOperationAsync, assertAsyncOutput];

// @ts-expect-error async must be a boolean
operation({ async: "yes", input: z.void(), output: z.boolean() });

type OperationsTree = typeof operations;
const assertTreeExtends: OperationsTree extends CMSOperationsTree ? true : false = true;
type OpsClientType = InferOperationsClient<OperationsTree>;
const assertOpsClientType: Exact<typeof opsClient, OpsClientType> = true;

type PingSignature = (
  input: { message: string },
  options?: CMSOperationCallOptions
) => Promise<{ reply: string }>;

type NestedRunSignature = (
  input?: void,
  options?: CMSOperationCallOptions
) => Promise<boolean>;

const assertPingSignature: typeof opsClient.ping extends PingSignature ? true : false = true;
const assertNestedRunSignature: typeof opsClient.nested.run extends NestedRunSignature ? true : false = true;
void [assertTreeExtends, assertOpsClientType, assertPingSignature, assertNestedRunSignature];

// 2. Pure Operations Client (./client)
const opsClient = createOperationsClient({
  baseURL: "https://example.com/api",
  operations,
});

type PingInput = InferOperationInput<typeof operations.ping>;
const assertPingInput: Exact<PingInput, { message: string }> = true;

type PingOutput = InferOperationOutput<typeof operations.ping>;
const assertPingOutput: Exact<PingOutput, { reply: string }> = true;

const pingResult = opsClient.ping({ message: "hello" });
void pingResult;

const nestedResult = opsClient.nested.run(undefined);
void nestedResult;

// @ts-expect-error createOperationsClient requires baseURL
createOperationsClient({ operations });

// @ts-expect-error createOperationsClient requires operations
createOperationsClient({ baseURL: "https://example.com" });

// @ts-expect-error ping requires message
void opsClient.ping({});

// @ts-expect-error nested.run does not accept string
void opsClient.nested.run("invalid");

// 3. CMS Client (./cms)
const cmsClient = createCMSClient({
  payload: {
    baseURL: "https://example.com/api",
  },
  operations,
});

const assertCMSClientOps: Exact<typeof cmsClient.operations, InferOperationsClient<typeof operations>> = true;
const assertCMSClientPayload: Exact<typeof cmsClient.payload, PayloadSDK> = true;
void [assertCMSClientOps, assertCMSClientPayload];

// @ts-expect-error createCMSClient requires payload.baseURL
createCMSClient({ operations, payload: {} });

// @ts-expect-error createCMSClient requires operations
createCMSClient({ payload: { baseURL: "https://example.com" } });

// 4. Safe & Error handling (. and ./errors)
async function testSafe() {
  const result = await safe(opsClient.ping({ message: "ping" }));
  if (result[1] !== undefined) {
    const reply: string = result[1].reply;
    void reply;
  } else if (result[2]) {
    if (isDefinedError(result[0], "NOT_FOUND")) {
      const id: string = result[0].data.id;
      void id;
      // @ts-expect-error NOT_FOUND data has id, not unknownField
      void result[0].data.unknownField;
    }
  } else {
    if (isTimeoutError(result[0])) {
      void result[0];
    }
  }
}
void testSafe;

const orders = defineCMSOperations({
  buy: operation({
    errors: {
      NOT_FOUND: { data: z.object({ id: z.string() }), message: "Not found", status: 404 },
      SOLD_OUT: { message: "Sold out", status: 409 },
    },
    input: z.void(),
    output: z.object({ id: z.string() }),
  }),
});
const ordersClient = createOperationsClient({ baseURL: "https://example.com/api", operations: orders });

async function testToResult() {
  const result = await toResult(ordersClient.buy(undefined));

  if (result.ok) {
    const assertData: Exact<typeof result.data, { id: string }> = true;
    void assertData;
    // @ts-expect-error a success has no error
    void result.error;
  } else if (result.error.code === "NOT_FOUND") {
    const assertErrorData: Exact<typeof result.error.data, { id: string }> = true;
    const assertStatus: Exact<typeof result.error.status, number> = true;
    void [assertErrorData, assertStatus];
  } else {
    const assertCode: Exact<typeof result.error.code, "SOLD_OUT"> = true;
    const assertNoData: Exact<typeof result.error.data, undefined> = true;
    void [assertCode, assertNoData];
  }

  // An operation without errors
  const withoutErrors = await toResult(opsClient.nested.run(undefined));
  if (!withoutErrors.ok) {
    const assertNever: Exact<typeof withoutErrors.error, never> = true;
    void assertNever;
  }
  const assertNoErrorCodes: Exact<typeof operations.nested.run.errors, Readonly<Record<string, never>>> = true;
  void assertNoErrorCodes;

  // A promise that does not name its errors, such as that of an async function
  const untyped = await toResult(Promise.resolve("x"));
  if (!untyped.ok) {
    const assertUntypedCode: Exact<typeof untyped.error.code, string> = true;
    const assertUntypedData: Exact<typeof untyped.error.data, unknown> = true;
    void [assertUntypedCode, assertUntypedData];
  }
}
void testToResult;

// 5. Plugins (./plugins/timeout and ./client)
const plugin: CMSClientPlugin = timeoutPlugin({ timeout: 5000 });
const perOperationTimeout: CMSClientPlugin = timeoutPlugin({
  timeout: (request) => request.operation?.name === "files.upload" ? 30_000 : 5000,
});
// @ts-expect-error a timeout function returns milliseconds
timeoutPlugin({ timeout: () => "5s" });
const customPlugin: CMSClientPlugin = defineClientPlugin({
  name: "custom",
  wrapTransport: (next) => (req) => {
    req.onSettled?.(() => undefined);

    return next(req);
  },
});
void [plugin, perOperationTimeout, customPlugin];

// 6. Server endpoints (./server)
const assertDefaultMaxBodyBytes: Exact<typeof DEFAULT_MAX_BODY_BYTES, 1_048_576> = true;
void assertDefaultMaxBodyBytes;

const endpoints = createPayloadEndpoints({
  access: {
    default: () => true,
  },
  maxBodyBytes: 1048576,
  operations,
  handlers: {
    ping: async ({ input }) => {
      return { reply: `echo: ${input.message}` };
    },
    nested: {
      run: async () => true,
    },
  },
});
void endpoints;

const handlers: CMSOperationHandlers<typeof operations> = {
  ping: async ({ input }) => ({ reply: input.message }),
  nested: { run: async () => true },
};
const access = { default: () => true };

createPayloadEndpoints({
  access,
  handlers: {
    nested: {
      run: async ({ errors }) => {
        // @ts-expect-error the operation declares no errors
        throw errors.NOT_FOUND();
      },
    },
    ping: handlers.ping,
  },
  operations,
});

createPayloadEndpoints({ access, handlers, maxBodyBytes: {}, operations });
createPayloadEndpoints({
  access,
  handlers,
  maxBodyBytes: { default: 1024, overrides: { nested: { run: 2048 } } },
  operations,
});

// @ts-expect-error a limit for an unknown operation
createPayloadEndpoints({ access, handlers, maxBodyBytes: { overrides: { unknown: 1 } }, operations });

// @ts-expect-error a limit for an unknown operation of a namespace
createPayloadEndpoints({ access, handlers, maxBodyBytes: { overrides: { nested: { unknown: 1 } } }, operations });

// @ts-expect-error a limit is a number
createPayloadEndpoints({ access, handlers, maxBodyBytes: { overrides: { ping: "1" } }, operations });

createPayloadEndpoints({
  access,
  handlers,
  logFailures: false,
  onSettled: (event) => {
    const assertEvent: Exact<typeof event, CMSOperationSettledEvent> = true;
    const assertCode: Exact<typeof event.code, string | undefined> = true;
    const assertError: Exact<typeof event.error, unknown> = true;
    const assertNumbers: Exact<[typeof event.durationMs, typeof event.status], [number, number]> = true;
    const assertOperation: Exact<typeof event.operation, CMSOperationMetadata> = true;
    void [assertEvent, assertCode, assertError, assertNumbers, assertOperation, event.req.payload];
  },
  operations,
});
createPayloadEndpoints({ access, handlers, onSettled: async () => {}, operations });

// @ts-expect-error an observer is a function
createPayloadEndpoints({ access, handlers, onSettled: true, operations });

const serverError = new CMSOperationError({
  code: "NOT_FOUND",
  status: 404,
  message: "Not found",
  defined: true,
  data: { id: "123" },
});
void serverError;

// 7. Verify contract/errors identical exports
const assertContractOp: Exact<typeof operation, typeof contractOperation> = true;
const assertContractDef: Exact<typeof defineCMSOperations, typeof contractDefineCMSOperations> = true;
const assertErrorsSafe: Exact<typeof safe, typeof errorsSafe> = true;
const assertErrorsToResult: Exact<typeof toResult, typeof errorsToResult> = true;
const assertErrorsDefined: Exact<typeof isDefinedError, typeof errorsIsDefinedError> = true;
const assertTimeoutIsTimeout: Exact<typeof isTimeoutError, typeof timeoutIsTimeoutError> = true;
const assertErrorsCMSOpError: Exact<typeof CMSOperationError, typeof errorsCMSOperationError> = true;
const assertErrorsIsCMSOpError: Exact<typeof errorsIsCMSOperationError, (error: unknown) => error is errorsCMSOperationError> = true;
void [
  assertContractOp,
  assertContractDef,
  assertErrorsSafe,
  assertErrorsToResult,
  assertErrorsDefined,
  assertTimeoutIsTimeout,
  assertErrorsCMSOpError,
  assertErrorsIsCMSOpError,
];

// 8. Type assignments to verify exported type aliases
type _T1 = CMSOperation;
type _T2 = CMSOperationCallOptions;
type _T3 = CMSOperationContract;
type _T4 = CMSOperationErrorDefinition;
type _T5 = CMSOperationErrorDefinitions;
type _T6 = InferHandlerOutput<typeof operations.ping>;
type _T7 = InferParsedOperationInput<typeof operations.ping>;
type _T8 = CMSDefinedErrorFactories<typeof operations.ping>;
type _T9 = CMSDefinedOperationError;
type _T10 = CMSOperationErrorJSON;
type _T11 = CMSSafeResult<string, CMSOperationError>;
type _T12 = CMSValidationErrorData;
type _T13 = OperationsClientOptions;
type _T14 = CreateOperationsClientOptions;
type _T15 = CMSClientTransport;
type _T16 = CMSClientTransportRequest;
type _T17 = CMSClient;
type _T18 = CMSClientOptions<typeof operations>;
type _T19 = CMSPayloadClientOptions;
type _T20 = TimeoutPluginOptions;
type _T21 = CMSOperationAccess;
type _T22 = CMSOperationAccessContext;
type _T23 = CMSOperationAccessOverrides<typeof operations>;
type _T24 = CMSOperationHandler<typeof operations.ping>;
type _T25 = CMSOperationHandlerContext<typeof operations.ping>;
type _T26 = CMSOperationHandlers<typeof operations>;
type _T27 = CMSOperationMetadata;
type _T28 = CreatePayloadEndpointsOptions<typeof operations>;
type _T29 = PayloadOperationEndpoints;
type _T30 = CMSOperationBodyLimits<typeof operations>;
type _T31 = CMSOperationBodyLimitOverrides<typeof operations>;
type _T32 = CMSOperationResult<string, CMSDefinedOperationError<typeof operations.ping>>;
type _T33 = CMSSerializedError<CMSDefinedOperationError<typeof operations.ping>>;

// @ts-expect-error createPayloadEndpoints without access
createPayloadEndpoints({ operations, handlers: { ping: async () => ({ reply: "" }), nested: { run: async () => true } } });

// @ts-expect-error createPayloadEndpoints without access.default
createPayloadEndpoints({ access: {}, operations, handlers: { ping: async () => ({ reply: "" }), nested: { run: async () => true } } });

// 9. Codec handler output type assertions
const codecDateOp = operation({
  input: z.void(),
  output: z.object({
    createdAt: z.codec(z.iso.datetime(), z.date(), {
      encode: (d) => d.toISOString(),
      decode: (s) => new Date(s),
    }),
  }),
});

// A handler returning Date for a codec output compiles
const _validCodecEndpoints = createPayloadEndpoints({
  access: { default: () => true },
  handlers: {
    codecDate: async () => ({
      createdAt: new Date(),
    }),
  },
  operations: {
    codecDate: codecDateOp,
  },
});
void _validCodecEndpoints;

createPayloadEndpoints({
  access: { default: () => true },
  handlers: {
    // @ts-expect-error returning a string there is a @ts-expect-error
    codecDate: async () => ({
      createdAt: "2026-11-22T10:30:00.000Z",
    }),
  },
  operations: {
    codecDate: codecDateOp,
  },
});
