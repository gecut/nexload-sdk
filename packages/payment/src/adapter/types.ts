import type { z } from "zod";

import type { Logger } from "@nexload-sdk/logger";
import type { Money } from "@nexload-sdk/persian";

import type { PaymentErrorCode } from "../core/errors.js";

export type Redirect =
  | { method: "GET"; url: string }
  | { method: "POST"; url: string; fields: Record<string, string> };

export type VerifyStatus = "paid" | "already-verified" | "pending" | "failed" | "cancelled" | "retryable";

type VerifyResultFields = {
  refNumber?: string;
  cardMasked?: string;
  failureCode?: PaymentErrorCode | string;
  providerData?: unknown;
  providerRef?: Record<string, unknown>;
};

/**
 * A provider's verify or inquiry answer. A success (`paid`, `already-verified`) must carry the
 * amount the provider holds: without it the payment cannot be checked against the attempt, and API
 * treats the answer as `retryable` instead of recording it.
 */
export type VerifyResult =
  | (VerifyResultFields & { status: "paid" | "already-verified"; verifiedAmount: Money })
  | (VerifyResultFields & { status: "pending" | "failed" | "cancelled" | "retryable"; verifiedAmount?: Money });

export type AdapterCapabilities = {
  inquiry?: true;
  eligibility?: true;
  deliver?: true;
  cancel?: true;
  update?: true;
  /** The adapter can check credentials without a payment. The admin panel shows its "Test connection" button for it. */
  testConnection?: true;
};

export type AdapterDescriptor<C extends z.ZodObject = z.ZodObject> = {
  type: string;
  unit: "IRR" | "IRT";
  credentials: C;
  capabilities: AdapterCapabilities;
  timing: { verifyDeadlineMs: number; reconcileAfterMs: number };
  requiresItems: boolean;
  /**
   * The provider does not allow a higher price for paying with it. CMS then refuses a method of this type with an
   * `adjustmentPercent` above 0.
   */
  forbidsSurcharge?: boolean;
  /**
   * Whether the provider sends the authority back on the callback. With `required`, the default, a callback without one
   * changes nothing: the reconciler asks the provider instead. Use `none` only for a provider that never sends it. Then
   * anyone who knows an attempt id can start a verify of that attempt.
   */
  callbackAuthority?: "required" | "none";
  /**
   * Method syntax on purpose: a descriptor for a specific credentials schema must still be
   * assignable to `AdapterDescriptor` (for example in `paymentPlugin({ methodTypes })`).
   */
  testCredentials?(c: z.output<C>): boolean;
};

/**
 * Outcome of a worker task (`deliver`, `cancel`, `update`).
 * - `succeeded`: provider completed the operation.
 * - `pending`: provider accepted it but it is not final. The task runs again later, for as long as the provider needs,
 *   and gets this answer as `ctx.previous`.
 * - `failed`: provider rejected it; do not retry.
 * A thrown error is transient: the worker retries.
 */
export type TaskResult = {
  status: "succeeded" | "pending" | "failed";
  refNumber?: string;
  failureCode?: PaymentErrorCode | string;
  providerData?: unknown;
};

export type InvoiceItem = { id: string; title: string; quantity: number; unitPrice: Money };

export type DeliveryInput = { deliveredAt: Date; invoiceNumber: string; products: string[] };

export type ParsedCallback = {
  /** The authority that the callback carries. Leave it out only when the callback has none (see `callbackAuthority`). */
  authority?: string;
  outcomeHint: "success" | "cancelled" | "failed" | "unknown";
  providerRef?: Record<string, unknown>;
};

export type AdapterContext<C extends z.ZodObject = z.ZodObject> = {
  credentials: z.output<C>;
  mode: "sandbox" | "live";
  attempt: { id: string; authority?: string; providerRef?: Record<string, unknown> };
  amount: Money;
  /**
   * Only for `deliver`, `cancel` and `update`, and only when the provider has accepted this task before: what the
   * adapter answered with `pending`, with `providerData` as `redact` left it. Ask about that work then instead of
   * sending it again. A field that a later `pending` leaves out keeps its value.
   */
  previous?: { refNumber?: string; failureCode?: string; providerData?: unknown };
  /**
   * The invoice being paid, for the order id that some providers show in their panel. Only `request` gets it. `ref` is
   * what the host gave `createInvoice`; it is missing when CMS is older than this field.
   */
  invoice?: { id: string; ref?: { type: string; id: string } };
  items?: InvoiceItem[];
  customer?: { mobile: string; nationalCode?: string };
  callbackUrl: string;
  callback?: ParsedCallback;
  fetch: typeof fetch;
  signal: AbortSignal;
  logger: Logger;
};

export type RequestResult = {
  authority: string;
  redirect: Redirect;
  providerRef?: Record<string, unknown>;
};

/** Answer of an eligibility check. `title` and `description` are texts of the provider for the customer, such as the instalments. */
export type EligibilityResult = { eligible: boolean; reason?: string; title?: string; description?: string };

/** What a connection test works with. No attempt exists: `callbackUrl` is the base that every attempt's address starts with. */
export type ConnectionTestContext<C extends z.ZodObject = z.ZodObject> = Pick<AdapterContext<C>, "credentials" | "mode" | "callbackUrl" | "fetch" | "signal" | "logger">;

/**
 * Outcome of a connection test.
 * - `ok`: the provider accepted the credentials.
 * - `failed`: the provider refused the credentials, this server or the setup of the merchant.
 * - `unknown`: the answer says neither. A thrown error counts as this too.
 */
export type ConnectionTestResult = {
  status: "ok" | "failed" | "unknown";
  /** Upper case with `_`, as in the code of an error. Goes into the log. */
  code?: string;
  /** What the admin should know or do, shown in the panel as it is. Never a credential or a raw text of the provider. */
  message?: string;
};

export type AdapterImplementation<C extends z.ZodObject = z.ZodObject> = {
  request(ctx: AdapterContext<C>): Promise<RequestResult>;
  verify(ctx: AdapterContext<C>): Promise<VerifyResult>;
  inquiry?(ctx: AdapterContext<C>): Promise<VerifyResult>;
  eligibility?(ctx: AdapterContext<C>): Promise<EligibilityResult>;
  deliver?(ctx: AdapterContext<C> & { delivery: DeliveryInput }): Promise<TaskResult>;
  cancel?(ctx: AdapterContext<C>): Promise<TaskResult>;
  update?(ctx: AdapterContext<C>): Promise<TaskResult>;
  /** Checks the credentials with a call that moves no money and reaches no customer. */
  testConnection?(ctx: ConnectionTestContext<C>): Promise<ConnectionTestResult>;
  parseCallback(request: Request): Promise<ParsedCallback>;
  redact(raw: unknown): unknown;
};

export type PaymentAdapter<C extends z.ZodObject = z.ZodObject> = AdapterImplementation<C> & {
  readonly descriptor: AdapterDescriptor<C>;
};
