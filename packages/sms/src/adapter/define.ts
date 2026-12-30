import type * as z from "zod";

import type { SmsAdapter, SmsAdapterDescriptor, SmsAdapterImplementation } from "./types.js";

const TYPE_PATTERN = /^[a-z][a-z0-9-]*$/;

const isSchema = (value: unknown): boolean => typeof (value as { safeParse?: unknown } | null)?.safeParse === "function";

export function defineSmsAdapterDescriptor<const T extends string, C extends z.ZodObject, M extends z.ZodType>(
  d: SmsAdapterDescriptor<T, C, M>,
): Readonly<SmsAdapterDescriptor<T, C, M>> {
  if (!TYPE_PATTERN.test(d.type)) throw new Error(`Invalid adapter type "${d.type}"`);
  if (!isSchema(d.credentials) || !("shape" in d.credentials)) throw new Error(`Adapter "${d.type}": credentials must be a zod object`);
  if (!isSchema(d.mapping)) throw new Error(`Adapter "${d.type}": mapping must be a zod schema`);

  return Object.freeze(d);
}

export function defineSmsAdapter<C extends z.ZodObject, M extends z.ZodType>(
  descriptor: SmsAdapterDescriptor<string, C, M>,
  impl: SmsAdapterImplementation<C, M>,
): SmsAdapter<C, M> {
  if (typeof impl.send !== "function") throw new Error(`Adapter "${descriptor.type}" has no send`);
  if (typeof impl.redact !== "function") throw new Error(`Adapter "${descriptor.type}" has no redact`);

  return Object.freeze({ ...impl, descriptor });
}
