import type { Access, PayloadRequest } from "payload";

import type { CollectionAccess } from "./collections/shared.js";
import type { ResolvedPaymentOptions } from "./options.js";

const BEARER_PREFIX = "Bearer ";

const encoder = new TextEncoder();

async function sha256(value: string): Promise<Uint8Array> {
  return new Uint8Array(await crypto.subtle.digest("SHA-256", encoder.encode(value)));
}

/**
 * Compares two strings in time independent of where they differ. Both sides are hashed first,
 * so the comparison also hides the expected length.
 */
export async function constantTimeEqual(a: string, b: string): Promise<boolean> {
  const [left, right] = await Promise.all([sha256(a), sha256(b)]);
  let diff = 0;

  for (let i = 0; i < left.length; i++) diff |= (left[i] ?? 0) ^ (right[i] ?? 0);

  return diff === 0;
}

/** True when the request carries `Authorization: Bearer <serviceToken>`. */
export async function hasServiceToken(req: PayloadRequest, serviceToken: string): Promise<boolean> {
  const header = req.headers.get("authorization");

  if (header === null || !header.startsWith(BEARER_PREFIX)) return false;

  return constantTimeEqual(header.slice(BEARER_PREFIX.length).trim(), serviceToken);
}

export function createAccess(options: ResolvedPaymentOptions): CollectionAccess {
  const admin: Access = ({ req }) => options.isAdmin(req);

  const adminOrOwner =
    (ownerPath: string): Access =>
    ({ req }) => {
      if (options.isAdmin(req)) return true;
      if (!req.user || req.user.collection !== options.ownerCollection) return false;

      return { [ownerPath]: { equals: req.user.id } };
    };

  const nobody: Access = () => false;

  return { admin, adminOrOwner, nobody };
}
