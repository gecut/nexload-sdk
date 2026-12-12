import type { Access, PayloadRequest } from "payload";

import { sha256 } from "@noble/hashes/sha2.js";
import { utf8ToBytes } from "@noble/hashes/utils.js";

import type { CollectionAccess } from "./collections/shared.js";
import type { ResolvedPaymentOptions } from "./options.js";

const BEARER_PREFIX = "Bearer ";

/**
 * Compares two strings in time independent of where they differ. Both sides are hashed first,
 * so the comparison also hides the expected length.
 */
export function constantTimeEqual(a: string, b: string): boolean {
  const left = sha256(utf8ToBytes(a));
  const right = sha256(utf8ToBytes(b));
  let diff = 0;

  for (let i = 0; i < left.length; i++) diff |= (left[i] ?? 0) ^ (right[i] ?? 0);

  return diff === 0;
}

/** True when the request carries `Authorization: Bearer <serviceToken>`. */
export function hasServiceToken(req: PayloadRequest, serviceToken: string): boolean {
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
