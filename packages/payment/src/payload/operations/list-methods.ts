import type { PayloadRequest } from "payload";

import { convertMoney, type Money } from "@nexload-sdk/persian";

import type { AdapterDescriptor } from "../../adapter/types.js";

import { computePayable } from "../../core/pricing.js";
import { METHODS_SLUG } from "../collections/methods.js";
import { CARD_TO_CARD_TYPE } from "../collections/shared.js";
import { type Invoice, loadPayableInvoice } from "../invoices/invoice-api.js";

/** What listing needs from the resolved plugin options. */
export type ListMethodsOptions = {
  methodTypes: readonly AdapterDescriptor[];
  roundingStep: Money;
  cardToCardEnabled: boolean;
};

export type MethodOption = {
  methodId: string;
  type: string;
  title: string;
  logoUrl?: string;
  adjustment: { percent: number; amount: Money };
  payable: Money;
  requiresItems: boolean;
  eligibilityCheck: boolean;
  mode: "sandbox" | "live";
  sealedCredentials: string | null;
};

type StoredMethod = {
  id: string | number;
  type: string;
  title: string;
  logo?: string | null;
  adjustmentPercent?: number | null;
  minAmount?: { amount?: number | null; unit?: string | null } | null;
  maxAmount?: { amount?: number | null; unit?: string | null } | null;
  mode: "sandbox" | "live";
  cards?: { isEnabled?: boolean | null }[] | null;
};

function storedMoney(value: StoredMethod["minAmount"]): Money | undefined {
  if (!value || typeof value.amount !== "number" || (value.unit !== "IRR" && value.unit !== "IRT")) return undefined;

  return { amount: value.amount, unit: value.unit };
}

/** The blobs normal reads strip, read straight from the database in one query. */
async function readSealedCredentials(req: PayloadRequest, ids: readonly (string | number)[]): Promise<Map<string, string | null>> {
  const blobs = new Map<string, string | null>();

  if (ids.length === 0) return blobs;

  const raw = (await req.payload.db.find({
    collection: METHODS_SLUG as never,
    where: { id: { in: [...ids] } },
    pagination: false,
    req,
  })) as { docs: { id: string | number; sealedCredentials?: string | null }[] };

  for (const doc of raw.docs) blobs.set(String(doc.id), doc.sealedCredentials ?? null);

  return blobs;
}

function withinBounds(method: StoredMethod, payable: Money): boolean {
  const min = storedMoney(method.minAmount);
  const max = storedMoney(method.maxAmount);

  // Round toward the stricter side so a lossy IRR to IRT conversion never admits an amount outside the bounds.
  if (min && payable.amount < convertMoney(min, payable.unit, { rounding: "ceil" }).amount) return false;
  if (max && payable.amount > convertMoney(max, payable.unit, { rounding: "floor" }).amount) return false;

  return true;
}

/** Enabled methods the invoice can be paid with, priced and ordered by `sortOrder` then `title`. */
export async function eligibleMethods(
  req: PayloadRequest,
  invoice: Invoice,
  options: ListMethodsOptions,
): Promise<MethodOption[]> {
  const found = await req.payload.find({
    collection: METHODS_SLUG as never,
    where: { isEnabled: { equals: true } },
    sort: ["sortOrder", "title"],
    limit: 0,
    pagination: false,
    depth: 0,
    req,
    overrideAccess: true,
  });
  const descriptors = new Map<string, AdapterDescriptor>(options.methodTypes.map((descriptor) => [descriptor.type, descriptor]));
  const hasItems = invoice.items.length > 0;
  const result: MethodOption[] = [];
  const needsBlob: (string | number)[] = [];

  for (const method of found.docs as unknown as StoredMethod[]) {
    const isCardToCard = method.type === CARD_TO_CARD_TYPE;
    const descriptor = descriptors.get(method.type);

    // A stored type the plugin no longer knows, or card-to-card turned off, is not payable.
    if (isCardToCard ? !options.cardToCardEnabled : !descriptor) continue;
    if (isCardToCard && !method.cards?.some((card) => card.isEnabled !== false)) continue;

    const requiresItems = descriptor?.requiresItems ?? false;

    if (requiresItems && !hasItems) continue;

    const percent = method.adjustmentPercent ?? 0;
    let priced;

    try {
      priced = computePayable({ base: invoice.amount, percent, roundingStep: options.roundingStep });
    } catch (error) {
      // computePayable rejects results at or below zero; such a method cannot be offered.
      if (error instanceof RangeError) continue;
      throw error;
    }

    if (!withinBounds(method, priced.payable)) continue;

    const eligibilityCheck = descriptor?.capabilities.eligibility === true;

    result.push({
      methodId: String(method.id),
      type: method.type,
      title: method.title,
      ...(method.logo ? { logoUrl: method.logo } : {}),
      adjustment: { percent, amount: priced.adjustment },
      payable: priced.payable,
      requiresItems,
      eligibilityCheck,
      mode: method.mode,
      sealedCredentials: null,
    });
    if (eligibilityCheck) needsBlob.push(method.id);
  }

  const blobs = await readSealedCredentials(req, needsBlob);

  return result.map((option) => (option.eligibilityCheck ? { ...option, sealedCredentials: blobs.get(option.methodId) ?? null } : option));
}

export async function listMethods(
  req: PayloadRequest,
  input: { invoiceId: string; ownerId: string },
  options: ListMethodsOptions,
) {
  const invoice = await loadPayableInvoice(req, input.invoiceId, input.ownerId);

  return {
    invoice: { id: invoice.id, amount: invoice.amount, status: invoice.status, hasItems: invoice.items.length > 0 },
    methods: await eligibleMethods(req, invoice, options),
  };
}
