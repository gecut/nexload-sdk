import type { z } from "zod";

import type { Logger } from "@nexload-sdk/logger";

import type { PaymentAdapter, TaskResult } from "../adapter/types.js";

import { MoneySchema, ProviderRefSchema, VerifyReportSchema } from "../contract/schemas.js";

/** A provider's verify or inquiry answer as `recordVerification` takes it. */
export type VerifyReport = z.output<typeof VerifyReportSchema>;
export type SafeTaskResult = Omit<TaskResult, "providerData"> & { providerData?: unknown };

type Redactor = Pick<PaymentAdapter, "redact">;
type Fields = Record<string, unknown>;
type TextField = "refNumber" | "cardMasked" | "failureCode";

const TASK_STATUSES: readonly unknown[] = ["succeeded", "pending", "failed"] satisfies TaskResult["status"][];

/** An adapter answered without a status that the engine knows. The caller handles it like a call that threw. */
export class UnusableAnswerError extends Error {
  readonly code = "UNUSABLE_ANSWER";

  constructor() {
    super("The adapter answered without a usable status");
    this.name = "UnusableAnswerError";
  }
}

const asFields = (answer: unknown): Fields => (answer !== null && typeof answer === "object" ? (answer as Fields) : {});

/**
 * Whether the request to CMS can carry `value` and its database can store it. A cycle and a BigInt make `JSON.stringify`
 * throw, and a function is no JSON. PostgreSQL refuses U+0000 and half of a surrogate pair, in a key too.
 */
function isStorable(value: unknown): boolean {
  try {
    const json = JSON.stringify(value) as string | undefined;

    // JSON writes both characters as an escape. An escaped backslash goes first, so that a written-out "\u0000" passes.
    return json !== undefined && !/\\u(?:0000|d)/.test(json.replaceAll("\\\\", ""));
  } catch {
    // Handled: the caller leaves the value out and logs its field name.
    return false;
  }
}

/** The text fields of an answer. A number becomes text. The names of the fields that were not storable text go to `invalid`. */
function readTexts(answer: Fields, names: readonly TextField[], invalid: string[]): Partial<Record<TextField, string>> {
  const texts: Partial<Record<TextField, string>> = {};

  for (const name of names) {
    const value = answer[name];

    if (value === undefined) continue;

    const isText = typeof value === "string" && isStorable(value);

    if (!isText) invalid.push(name);
    if (isText || Number.isFinite(value)) texts[name] = String(value);
  }

  return texts;
}

/** The provider data as the adapter redacts it, or nothing when that fails or cannot be sent. Raw data never leaves here. */
function readProviderData(adapter: Redactor, answer: Fields, invalid: string[]): { providerData?: unknown } {
  if (answer.providerData === undefined) return {};

  try {
    const providerData = adapter.redact(answer.providerData);

    if (providerData === undefined) return {};
    if (isStorable(providerData)) return { providerData };
  } catch {
    // Handled: the field is left out and named in the log line of the answer. The error may quote provider data.
  }
  invalid.push("providerData");

  return {};
}

/**
 * The entries of `providerRef` that CMS can store. Each is judged alone: the next inquiry or a refund can need one
 * reference, and an unusable one beside it must not take it away.
 */
function readProviderRef(value: unknown, name: string, invalid: string[]): { providerRef?: Record<string, unknown> } {
  if (value === undefined) return {};

  const parsed = ProviderRefSchema.safeParse(value);
  const entries = parsed.success ? Object.entries(parsed.data).filter(([, entry]) => entry !== undefined) : [];
  const storable = entries.filter(([key, entry]) => isStorable(key) && isStorable(entry));

  if (!parsed.success || storable.length < entries.length) invalid.push(name);

  return storable.length > 0 ? { providerRef: Object.fromEntries(storable) } : {};
}

/** Logs the names of the invalid fields once per answer, never their values. */
function logInvalid(log: Logger, fields: Fields, invalid: readonly string[]): void {
  if (invalid.length === 0) return;

  log.error(
    { event: "payment.provider.result_invalid", ...fields, fields: invalid, outcome: "failure" },
    "The adapter answered with invalid fields; a number was stored as text, anything else was left out",
  );
}

/**
 * A verify or inquiry answer as `recordVerification` takes it, or undefined when it has no usable status. An adapter
 * passes on what a provider sent, so one wrong optional field must not keep a payment from being recorded: the field
 * is left out, and one error line names it. A success without a valid amount cannot be checked against the attempt. It
 * becomes `retryable` (never a mismatch), so the provider is asked again.
 */
export function safeReport(adapter: Redactor, answer: unknown, log: Logger, fields: Fields): VerifyReport | undefined {
  const raw = asFields(answer);
  const status = VerifyReportSchema.shape.status.safeParse(raw.status);

  if (!status.success) return undefined;

  const invalid: string[] = [];
  const amount = MoneySchema.safeParse(raw.verifiedAmount);
  const providerRef = readProviderRef(raw.providerRef, "providerRef", invalid);

  if (!amount.success && (status.data === "paid" || status.data === "already-verified")) {
    log.error(
      { event: "payment.provider.verified_amount_missing", ...fields, status: status.data, outcome: "retry" },
      "Provider reported success without a valid amount; the attempt is asked about again",
    );
    logInvalid(log, fields, invalid);

    return { status: "retryable", failureCode: "VERIFIED_AMOUNT_MISSING", ...providerRef };
  }
  if (!amount.success && raw.verifiedAmount !== undefined) invalid.unshift("verifiedAmount");

  const report: VerifyReport = {
    status: status.data,
    ...(amount.success ? { verifiedAmount: amount.data } : {}),
    ...readTexts(raw, ["refNumber", "cardMasked", "failureCode"], invalid),
    ...readProviderData(adapter, raw, invalid),
    ...providerRef,
  };

  logInvalid(log, fields, invalid);

  return report;
}

/**
 * The answer of a provider task in the same way, or undefined when it has no usable status. It never throws, so a
 * `redact` that fails does not make a finished cancel look like one to send again.
 */
export function safeTaskResult(adapter: Redactor, answer: unknown, log: Logger, fields: Fields): SafeTaskResult | undefined {
  const raw = asFields(answer);

  if (!TASK_STATUSES.includes(raw.status)) return undefined;

  const invalid: string[] = [];
  const result: SafeTaskResult = {
    status: raw.status as TaskResult["status"],
    ...readTexts(raw, ["refNumber", "failureCode"], invalid),
    ...readProviderData(adapter, raw, invalid),
  };

  logInvalid(log, fields, invalid);

  return result;
}

/** The references of a callback that CMS can store, or undefined when there are none. */
export function safeCallbackRef(providerRef: unknown, log: Logger, fields: Fields): Record<string, unknown> | undefined {
  const invalid: string[] = [];
  const read = readProviderRef(providerRef, "callback.providerRef", invalid);

  logInvalid(log, fields, invalid);

  return read.providerRef;
}
