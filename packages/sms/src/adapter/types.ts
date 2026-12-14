import type { z } from "zod";

import type { Logger } from "@nexload-sdk/logger";

import type { SmsErrorCode } from "../core/errors.js";

/** What an adapter and a descriptor see of a template. */
export type SmsTemplateShape = { name: string; tokens: readonly string[]; optional: readonly string[] };

export type SmsAdapterDescriptor<T extends string = string, C extends z.ZodObject = z.ZodObject, M extends z.ZodType = z.ZodType> = {
  /** `/^[a-z][a-z0-9-]*$/`, for example `kavenegar`. */
  type: T;
  /** Credentials schema; the admin panel renders and seals it (`SealedCredentialsField`). */
  credentials: C;
  /** Schema of one template's entry for this provider, for example `{ pattern }` or `{ bodyId }`. */
  mapping: M;
  /** Method syntax on purpose: a specific descriptor must stay assignable to `AnySmsAdapterDescriptor`. */
  testCredentials?(c: z.output<C>): boolean;
  /** Extra check of a template against this provider. Returns an error message, or undefined when the template fits. */
  checkTemplate?(template: SmsTemplateShape, mapping: z.output<M>): string | undefined;
};

export type AnySmsAdapterDescriptor = SmsAdapterDescriptor<string, z.ZodObject, z.ZodType>;

/**
 * A provider's answer. `sent` means accepted by the provider. `failed` is a permanent rejection (invalid number,
 * unknown template, invalid token): it is not retried. A thrown error is transient: the worker retries.
 */
export type SendResult =
  | { status: "sent"; messageId?: string; providerData?: unknown }
  | { status: "failed"; failureCode: SmsErrorCode | string; providerData?: unknown };

export type SmsAdapterContext<C extends z.ZodObject = z.ZodObject, M extends z.ZodType = z.ZodType> = {
  credentials: z.output<C>;
  mapping: z.output<M>;
  template: SmsTemplateShape;
  /** Normalized `09XXXXXXXXX`. */
  receptor: string;
  /** Every template token; an absent optional token is `""`. */
  tokens: Readonly<Record<string, string>>;
  sender?: string;
  fetch: typeof fetch;
  signal: AbortSignal;
  logger: Logger;
};

export type SmsAdapterImplementation<C extends z.ZodObject = z.ZodObject, M extends z.ZodType = z.ZodType> = {
  send(ctx: SmsAdapterContext<C, M>): Promise<SendResult>;
  /** Returns `raw` without secrets, message text or receptor; stored as `providerData`. */
  redact(raw: unknown): unknown;
};

export type SmsAdapter<C extends z.ZodObject = z.ZodObject, M extends z.ZodType = z.ZodType> = SmsAdapterImplementation<C, M> & {
  readonly descriptor: SmsAdapterDescriptor<string, C, M>;
};
