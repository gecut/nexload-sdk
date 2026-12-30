import { z } from "zod";

import { createOperationsClient } from "@nexload-sdk/payload-operations/client";
import { defineCMSOperations, operation } from "@nexload-sdk/payload-operations/contract";

import { callEndpoint, OPERATIONS_BASE_PATH } from "./fixture.mjs";

// The operations contract of version 0.1.0, copied without a change of meaning. API and CMS are deployed one after the
// other, so for a while one side has these schemas and the other side has the ones in `src/contract`. Never bring this
// file up to date with `src`: a schema that must change here is a break of the wire.

const MoneySchema = z.object({
  amount: z.number().int().nonnegative(),
  unit: z.enum(["IRR", "IRT"]),
});

const RedirectSchema = z.discriminatedUnion("method", [
  z.object({ method: z.literal("GET"), url: z.string() }),
  z.object({ method: z.literal("POST"), url: z.string(), fields: z.record(z.string(), z.string()) }),
]);

const InvoiceItemSchema = z.object({
  id: z.string(),
  title: z.string(),
  quantity: z.number(),
  unitPrice: MoneySchema,
});

const CustomerSchema = z.object({
  mobile: z.string(),
  nationalCode: z.string().optional(),
});

const AttemptStatusSchema = z.enum([
  "created",
  "redirected",
  "verifying",
  "paid",
  "failed",
  "cancelled",
  "expired",
  "awaiting-review",
  "rejected",
]);

const InvoiceStatusSchema = z.enum([
  "open",
  "awaiting-review",
  "paid",
  "partially-refunded",
  "refunded",
  "cancelled",
]);

const VerifyStatusSchema = z.enum(["paid", "already-verified", "pending", "failed", "cancelled", "retryable"]);

const ModeSchema = z.enum(["sandbox", "live"]);

const SealedCredentialsSchema = z.string().nullable();

const ProviderRefSchema = z.record(z.string(), z.unknown());

const TaskKindSchema = z.enum(["deliver", "cancel", "update"]);

const VerifyReportSchema = z.object({
  status: VerifyStatusSchema,
  verifiedAmount: MoneySchema.optional(),
  refNumber: z.string().optional(),
  cardMasked: z.string().optional(),
  failureCode: z.string().optional(),
  providerData: z.unknown().optional(),
  providerRef: ProviderRefSchema.optional(),
});

const errorDefinitions = {
  INVOICE_NOT_OPEN: { message: "Invoice is not open for payment.", status: 409 },
  INVOICE_EXPIRED: { message: "Invoice payment window has ended.", status: 409 },
  METHOD_UNAVAILABLE: { message: "Payment method is unavailable.", status: 409 },
  PRICE_CHANGED: { message: "Payable amount changed.", status: 409 },
  IDEMPOTENCY_CONFLICT: { message: "Idempotency key was used with different parameters.", status: 409 },
  REVIEW_PENDING: { message: "Payment is awaiting review.", status: 409 },
  NOT_OWNER: { message: "Caller does not own this invoice.", status: 403 },
  ATTEMPT_NOT_FOUND: { message: "Payment attempt not found.", status: 404 },
  INVALID_TRANSITION: { message: "Status transition is not allowed.", status: 409 },
  AMOUNT_MISMATCH: { message: "Verified amount does not match the payable amount.", status: 409 },
  GATEWAY_TIMEOUT: { message: "Gateway did not answer in time.", status: 504 },
  GATEWAY_ERROR: { message: "Gateway returned an error.", status: 502 },
  VERIFY_WINDOW_MISSED: { message: "Verify window at the gateway has ended.", status: 409 },
  INVALID_CREDENTIALS: { message: "Gateway credentials are invalid.", status: 422 },
  TEST_CREDENTIALS_IN_LIVE: { message: "Test credentials are not allowed in live mode.", status: 422 },
  SEAL_KEY_UNKNOWN: { message: "Seal key is unknown.", status: 422 },
  SEAL_INVALID: { message: "Sealed credentials are invalid.", status: 422 },
  REFUND_EXCEEDS_PAID: { message: "Refund exceeds the paid amount.", status: 409 },
  REFUND_NOT_SUPPORTED: { message: "Payment method cannot refund through the provider.", status: 400 },
  DELIVERY_NOT_PENDING: { message: "Invoice is not awaiting delivery.", status: 409 },
  ITEMS_SUM_MISMATCH: { message: "Item totals do not match the invoice amount.", status: 422 },
};

const errorsFor = (...codes) => Object.fromEntries(codes.map((code) => [code, errorDefinitions[code]]));

const ownerId = z.string().min(1);
const sealed = SealedCredentialsSchema;

const methodSchema = z.object({
  methodId: z.string(),
  type: z.string(),
  title: z.string(),
  logoUrl: z.string().optional(),
  adjustment: z.object({ percent: z.number(), amount: MoneySchema }),
  payable: MoneySchema,
  requiresItems: z.boolean(),
  eligibilityCheck: z.boolean(),
  mode: ModeSchema,
  sealedCredentials: sealed,
});

const taskSchema = z.object({
  taskId: z.string(),
  kind: TaskKindSchema,
  attemptId: z.string(),
  methodType: z.string(),
  mode: ModeSchema,
  sealedCredentials: sealed,
  authority: z.string(),
  providerRef: ProviderRefSchema.optional(),
  payable: MoneySchema,
  payload: z.unknown(),
  tries: z.number().int().nonnegative(),
  updatedAt: z.iso.datetime(),
  claimedAt: z.iso.datetime(),
});

const stuckAttemptSchema = z.object({
  attemptId: z.string(),
  methodType: z.string(),
  status: AttemptStatusSchema,
  authority: z.string().optional(),
  providerRef: ProviderRefSchema.optional(),
  payable: MoneySchema,
  mode: ModeSchema,
  sealedCredentials: sealed,
  pastVerifyDeadline: z.boolean(),
  createdAt: z.iso.datetime(),
});

const oldContract = defineCMSOperations({
  payment: {
    listMethods: operation({
      input: z.object({ invoiceId: z.string(), ownerId }),
      output: z.object({
        invoice: z.object({
          id: z.string(),
          amount: MoneySchema,
          status: InvoiceStatusSchema,
          hasItems: z.boolean(),
        }),
        methods: z.array(methodSchema),
      }),
      errors: errorsFor("NOT_OWNER", "INVOICE_NOT_OPEN", "INVOICE_EXPIRED"),
    }),
    startAttempt: operation({
      input: z.object({
        invoiceId: z.string(),
        methodId: z.string(),
        ownerId,
        idempotencyKey: z.string().min(1),
        expectedPayable: MoneySchema,
        customer: CustomerSchema.optional(),
      }),
      output: z.object({
        attemptId: z.string(),
        status: AttemptStatusSchema,
        payable: MoneySchema,
        methodType: z.string(),
        mode: ModeSchema,
        sealedCredentials: sealed,
        items: z.array(InvoiceItemSchema).optional(),
        card: z.object({ number: z.string(), holderName: z.string(), bankName: z.string() }).optional(),
        redirect: RedirectSchema.optional(),
      }),
      errors: errorsFor(
        "NOT_OWNER",
        "INVOICE_NOT_OPEN",
        "INVOICE_EXPIRED",
        "METHOD_UNAVAILABLE",
        "PRICE_CHANGED",
        "IDEMPOTENCY_CONFLICT",
        "REVIEW_PENDING",
        "ITEMS_SUM_MISMATCH",
        "INVALID_TRANSITION",
      ),
    }),
    attachAuthority: operation({
      input: z.object({
        attemptId: z.string(),
        authority: z.string().min(1),
        redirect: RedirectSchema,
        providerRef: ProviderRefSchema.optional(),
      }),
      output: z.object({ status: AttemptStatusSchema }),
      errors: errorsFor("ATTEMPT_NOT_FOUND", "INVALID_TRANSITION"),
    }),
    failAttempt: operation({
      input: z.object({ attemptId: z.string(), code: z.string().min(1) }),
      output: z.object({ status: AttemptStatusSchema }),
      errors: errorsFor("ATTEMPT_NOT_FOUND", "INVALID_TRANSITION"),
    }),
    beginVerify: operation({
      // `peek: true` reads what a verify would use without moving the attempt, so API can check the
      // callback's authority against the stored one before anything changes.
      input: z.object({ attemptId: z.string(), peek: z.boolean().optional() }),
      output: z.discriminatedUnion("state", [
        z.object({
          state: z.literal("verify"),
          payable: MoneySchema,
          methodType: z.string(),
          mode: ModeSchema,
          sealedCredentials: sealed,
          authority: z.string(),
          providerRef: ProviderRefSchema.optional(),
        }),
        z.object({ state: z.literal("final"), status: AttemptStatusSchema, invoiceId: z.string() }),
      ]),
      errors: errorsFor("ATTEMPT_NOT_FOUND", "INVALID_TRANSITION"),
    }),
    recordVerification: operation({
      input: z.object({ attemptId: z.string(), result: VerifyReportSchema }),
      output: z.object({
        attemptStatus: AttemptStatusSchema,
        invoiceStatus: InvoiceStatusSchema,
        invoiceId: z.string(),
      }),
      errors: errorsFor("ATTEMPT_NOT_FOUND", "INVALID_TRANSITION"),
    }),
    submitCardToCard: operation({
      input: z.object({
        attemptId: z.string(),
        ownerId,
        trackingCode: z.string().min(1),
        payerCardLast4: z.string().regex(/^\d{4}$/),
        paidAt: z.iso.datetime(),
        receiptId: z.string().optional(),
      }),
      output: z.object({ status: AttemptStatusSchema }),
      errors: errorsFor("ATTEMPT_NOT_FOUND", "NOT_OWNER", "INVALID_TRANSITION", "REVIEW_PENDING"),
    }),
    withdrawCardToCard: operation({
      input: z.object({ attemptId: z.string(), ownerId }),
      output: z.object({ status: AttemptStatusSchema }),
      errors: errorsFor("ATTEMPT_NOT_FOUND", "NOT_OWNER", "INVALID_TRANSITION"),
    }),
    listStuckAttempts: operation({
      input: z.object({ limit: z.number().int().min(1).max(100) }),
      output: z.object({ attempts: z.array(stuckAttemptSchema) }),
    }),
    claimTasks: operation({
      input: z.object({ limit: z.number().int().min(1).max(50), leaseMs: z.number().int().positive() }),
      output: z.object({ tasks: z.array(taskSchema) }),
    }),
    reportTask: operation({
      input: z.object({
        taskId: z.string(),
        // The lease the report comes from, as `claimTasks` returned it.
        claimedAt: z.iso.datetime(),
        outcome: z.enum(["succeeded", "failed", "retry"]),
        result: z.unknown().optional(),
        error: z.string().optional(),
      }),
      output: z.object({ status: z.string() }),
      errors: errorsFor("INVALID_TRANSITION"),
    }),
  },
});

/** The operations client of an old API, with its service token, on the CMS of this version. */
export function oldClient(payload, serviceToken) {
  return createOperationsClient({
    baseURL: "http://localhost:3000",
    basePath: OPERATIONS_BASE_PATH,
    operations: oldContract,
    baseInit: { headers: { Authorization: `Bearer ${serviceToken}` } },
    fetch: (url, init) => callEndpoint(payload, url, init),
  });
}

/**
 * `cms` as it answers an API of this version while CMS is still old: each input loses the fields that the old CMS does
 * not know, and each answer the ones that it does not send. An input or an answer that the old schemas refuse rejects.
 * `calls` gets each call as the old CMS saw it.
 */
export function throughOldContract(cms, calls = []) {
  const operations = Object.entries(oldContract.payment).map(([name, { input, output }]) => [
    name,
    async (data, options) => {
      const known = input.parse(data);

      calls.push({ name, input: known });

      return output.parse(await cms.payment[name](known, options));
    },
  ]);

  return { payment: Object.fromEntries(operations) };
}
