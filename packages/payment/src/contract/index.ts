import { z } from "zod";

import { defineCMSOperations, operation } from "@nexload-sdk/payload-operations/contract";

import type { PaymentErrorCode } from "../core/errors.js";

import {
  AttemptStatusSchema,
  CustomerSchema,
  InvoiceItemSchema,
  InvoiceStatusSchema,
  ModeSchema,
  MoneySchema,
  ProviderRefSchema,
  RedirectSchema,
  SealedCredentialsSchema,
  SignedMoneySchema,
  TaskKindSchema,
  VerifyReportSchema,
} from "./schemas.js";

export * from "./connection-test.js";
export * from "./schemas.js";

type ErrorDefinition = { message: string; status: number };

const errorDefinitions: Record<PaymentErrorCode, ErrorDefinition> = {
  INVOICE_NOT_OPEN: { message: "Invoice is not open for payment.", status: 409 },
  INVOICE_EXPIRED: { message: "Invoice payment window has ended.", status: 409 },
  METHOD_UNAVAILABLE: { message: "Payment method is unavailable.", status: 409 },
  PRICE_CHANGED: { message: "Payable amount changed.", status: 409 },
  IDEMPOTENCY_CONFLICT: { message: "Idempotency key was used with different parameters.", status: 409 },
  REVIEW_PENDING: { message: "Payment is awaiting review.", status: 409 },
  VERIFICATION_IN_PROGRESS: { message: "Another payment for this invoice is being verified.", status: 409 },
  NOT_OWNER: { message: "Caller does not own this invoice.", status: 403 },
  ATTEMPT_NOT_FOUND: { message: "Payment attempt not found.", status: 404 },
  INVALID_TRANSITION: { message: "Status transition is not allowed.", status: 409 },
  AMOUNT_MISMATCH: { message: "Verified amount does not match the payable amount.", status: 409 },
  GATEWAY_TIMEOUT: { message: "Gateway did not answer in time.", status: 504 },
  GATEWAY_ERROR: { message: "Gateway returned an error.", status: 502 },
  // Raised by API itself when CMS is silent, so no operation declares it.
  CMS_TIMEOUT: { message: "CMS did not answer in time.", status: 504 },
  VERIFY_WINDOW_MISSED: { message: "Verify window at the gateway has ended.", status: 409 },
  INVALID_CREDENTIALS: { message: "Gateway credentials are invalid.", status: 422 },
  TEST_CREDENTIALS_IN_LIVE: { message: "Test credentials are not allowed in live mode.", status: 422 },
  SEAL_KEY_UNKNOWN: { message: "Seal key is unknown.", status: 422 },
  SEAL_INVALID: { message: "Sealed credentials are invalid.", status: 422 },
  REFUND_EXCEEDS_PAID: { message: "Refund exceeds the paid amount.", status: 409 },
  REFUND_NOT_SUPPORTED: { message: "Payment method cannot refund through the provider.", status: 400 },
  // Raised by the admin endpoints only, so no operation declares it.
  REFUND_IN_PROGRESS: { message: "Another provider refund of this invoice is in progress.", status: 409 },
  DELIVERY_NOT_PENDING: { message: "Invoice is not awaiting delivery.", status: 409 },
  ITEMS_SUM_MISMATCH: { message: "Item totals do not match the invoice amount.", status: 422 },
};

function errorsFor<const K extends PaymentErrorCode>(...codes: K[]): { [P in K]: ErrorDefinition } {
  const out = {} as { [P in K]: ErrorDefinition };

  for (const code of codes) out[code] = errorDefinitions[code];

  return out;
}

const ownerId = z.string().min(1);
const sealed = SealedCredentialsSchema;
/** `true` when the attempt is paid but its invoice could not take the payment. Missing otherwise, and when CMS is older. */
const late = z.boolean().optional();

const methodSchema = z.object({
  methodId: z.string(),
  type: z.string(),
  title: z.string(),
  logoUrl: z.string().optional(),
  adjustment: z.object({ percent: z.number(), amount: SignedMoneySchema }),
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
  // The result of the last report that the provider accepted the task and is not done. Missing for a task that the
  // provider has not accepted, and when CMS is older than this field.
  previousResult: z.unknown().optional(),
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

export const paymentContract = defineCMSOperations({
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
        // What the invoice is for, as the host set it. Missing when CMS is older than this field.
        ref: z.object({ type: z.string(), id: z.string() }).optional(),
      }),
      errors: errorsFor(
        "NOT_OWNER",
        "INVOICE_NOT_OPEN",
        "INVOICE_EXPIRED",
        "METHOD_UNAVAILABLE",
        "PRICE_CHANGED",
        "IDEMPOTENCY_CONFLICT",
        "REVIEW_PENDING",
        "VERIFICATION_IN_PROGRESS",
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
    // Ends an attempt that never reached the provider. CMS refuses it once a redirect was attached.
    failAttempt: operation({
      input: z.object({ attemptId: z.string(), code: z.string().min(1) }),
      output: z.object({ status: AttemptStatusSchema }),
      errors: errorsFor("ATTEMPT_NOT_FOUND", "INVALID_TRANSITION"),
    }),
    beginVerify: operation({
      // `peek: true` reads what a verify would use without moving the attempt, so API can check the
      // callback's authority against the stored one before anything changes.
      input: z.object({
        attemptId: z.string(),
        peek: z.boolean().optional(),
        // As in `recordVerification`, stored before API asks the provider, so that it is not lost when API ends in
        // between. An older CMS ignores it.
        callbackRef: ProviderRefSchema.optional(),
      }),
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
        z.object({ state: z.literal("final"), status: AttemptStatusSchema, invoiceId: z.string(), late }),
      ]),
      errors: errorsFor("ATTEMPT_NOT_FOUND", "INVALID_TRANSITION"),
    }),
    recordVerification: operation({
      input: z.object({
        attemptId: z.string(),
        result: VerifyReportSchema,
        // References that the browser brought in the callback. CMS adds those that the attempt lacks: they never replace
        // a stored one or one of `result.providerRef`. An older CMS ignores them.
        callbackRef: ProviderRefSchema.optional(),
        // API knows of no callback and the provider reports no payment. CMS ends the attempt only while it is still
        // `redirected` and its window plus 5 minutes is over; otherwise the result counts as `retryable`. For an
        // attempt that ended before, it stops the asking.
        abandoned: z.boolean().optional(),
      }),
      output: z.object({
        attemptStatus: AttemptStatusSchema,
        invoiceStatus: InvoiceStatusSchema,
        invoiceId: z.string(),
        late,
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
        // `retry` with the error "PENDING" says that the provider accepted the task and is not done: CMS asks for as
        // long as it takes. With any other error the outcome is unknown.
        outcome: z.enum(["succeeded", "failed", "retry"]),
        result: z.unknown().optional(),
        error: z.string().optional(),
      }),
      output: z.object({ status: z.string() }),
      errors: errorsFor("INVALID_TRANSITION"),
    }),
  },
});
