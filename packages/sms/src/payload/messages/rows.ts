import type { PayloadRequest } from "payload";

import { MESSAGES_SLUG } from "../collections/messages.js";
import { PROVIDERS_SLUG } from "../collections/providers.js";

export type MessageStatus = "queued" | "claimed" | "sent" | "failed";

/** An `sms-messages` row as Payload returns it at depth 0 with `overrideAccess`. */
export type StoredMessage = {
  id: string | number;
  template: string;
  receptor: string;
  tokens?: unknown;
  sensitive?: boolean | null;
  mode: "queued" | "immediate";
  status: MessageStatus;
  tries: number;
  heldTries?: number | null;
  claims?: number | null;
  claimedAt?: string | null;
  nextAttemptAt?: string | null;
  expiresAt?: string | null;
  lastError?: string | null;
};

/** True when the message has an expiry and `now` is at or past it. */
export function isExpired(message: Pick<StoredMessage, "expiresAt">, now: Date): boolean {
  return typeof message.expiresAt === "string" && Date.parse(message.expiresAt) <= now.getTime();
}

/** What every write of `sent` or `failed` sets: no next attempt, which keeps finished rows out of the claim query, and no tokens of a sensitive message. */
export function endedFields(message: Pick<StoredMessage, "sensitive">): Record<string, unknown> {
  return { nextAttemptAt: null, ...(message.sensitive === true ? { tokens: null } : {}) };
}

export type ActiveProvider = { providerId: string; providerType: string; sender?: string; sealedCredentials: string | null };

type StoredProvider = { id: string | number; type: string; sender?: string | null; sealedCredentials?: string | null };

export async function loadMessage(req: PayloadRequest, id: string | number): Promise<StoredMessage | undefined> {
  const found = await req.payload.find({ collection: MESSAGES_SLUG as never, where: { id: { equals: id } }, limit: 1, pagination: false, depth: 0, req, overrideAccess: true });

  return found.docs[0] as unknown as StoredMessage | undefined;
}

/** The provider id to store in a relationship, or `null` when it was deleted (a foreign key would fail). */
export async function providerRef(req: PayloadRequest, providerId: string): Promise<string | number | null> {
  const found = await req.payload.find({ collection: PROVIDERS_SLUG as never, where: { id: { equals: providerId } }, limit: 1, pagination: false, depth: 0, req, overrideAccess: true });
  const doc = found.docs[0] as { id: string | number } | undefined;

  return doc?.id ?? null;
}

/**
 * The active provider with its sealed credentials, read through the database adapter: normal reads strip the token.
 * With two active rows (a concurrent activation race) the most recently updated one wins.
 */
export async function readActiveProvider(req: PayloadRequest): Promise<ActiveProvider | undefined> {
  const raw = (await req.payload.db.find({
    collection: PROVIDERS_SLUG as never,
    where: { isActive: { equals: true } },
    sort: "-updatedAt",
    limit: 1,
    pagination: false,
    req,
  })) as { docs: StoredProvider[] };
  const doc = raw.docs[0];

  if (!doc) return undefined;

  return { providerId: String(doc.id), providerType: doc.type, ...(doc.sender ? { sender: doc.sender } : {}), sealedCredentials: doc.sealedCredentials ?? null };
}
