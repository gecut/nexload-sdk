import type { Access } from "payload";

import type { CollectionAccess } from "./collections/shared.js";
import type { ResolvedPaymentOptions } from "./options.js";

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
