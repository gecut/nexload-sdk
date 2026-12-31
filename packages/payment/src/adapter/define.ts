import type { z } from "zod";

import type { AdapterCapabilities, AdapterDescriptor, AdapterImplementation, PaymentAdapter } from "./types.js";

const TYPE_PATTERN = /^[a-z][a-z0-9-]*$/;
const RESERVED_TYPES = new Set(["card-to-card"]);
const CALLBACK_AUTHORITIES = new Set<AdapterDescriptor["callbackAuthority"]>([undefined, "required", "none"]);
const CAPABILITY_KEYS = ["inquiry", "eligibility", "deliver", "cancel", "update", "testConnection"] as const satisfies readonly (keyof AdapterCapabilities)[];

export function defineAdapterDescriptor<C extends z.ZodObject>(d: AdapterDescriptor<C>): Readonly<AdapterDescriptor<C>> {
  if (!TYPE_PATTERN.test(d.type)) throw new Error(`Invalid adapter type "${d.type}"`);
  if (RESERVED_TYPES.has(d.type)) throw new Error(`Adapter type "${d.type}" is reserved`);
  const { verifyDeadlineMs, reconcileAfterMs } = d.timing;

  if (![verifyDeadlineMs, reconcileAfterMs].every((ms) => Number.isFinite(ms) && ms > 0)) throw new Error("Adapter timing values must be positive");
  if (!CALLBACK_AUTHORITIES.has(d.callbackAuthority)) throw new Error(`Adapter "${d.type}" has an invalid callbackAuthority: use "required" or "none"`);

  return Object.freeze(d);
}

export function defineAdapter<C extends z.ZodObject>(
  descriptor: AdapterDescriptor<C>,
  impl: AdapterImplementation<C>,
): PaymentAdapter<C> {
  for (const key of CAPABILITY_KEYS) {
    const flagged = descriptor.capabilities[key] === true;
    const present = typeof impl[key] === "function";

    if (flagged && !present) throw new Error(`Adapter "${descriptor.type}" declares capability "${key}" without an implementation`);
    if (!flagged && present) throw new Error(`Adapter "${descriptor.type}" implements "${key}" without declaring the capability`);
  }

  return Object.freeze({ ...impl, descriptor });
}
