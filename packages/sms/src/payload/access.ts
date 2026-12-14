import type { Access } from "payload";

import type { CollectionAccess } from "./collections/shared.js";
import type { ResolvedSmsOptions } from "./options.js";

export function createAccess(options: ResolvedSmsOptions): CollectionAccess {
  const admin: Access = ({ req }) => options.isAdmin(req);
  const nobody: Access = () => false;

  return { admin, nobody };
}
