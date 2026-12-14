import type { Access } from "payload";

import type { Logger } from "@nexload-sdk/logger";

import type { AnySmsAdapterDescriptor } from "../../adapter/types.js";
import type { AnySmsTemplates } from "../../core/templates.js";

export const ADMIN_GROUP = "SMS";

export type CollectionAccess = { admin: Access; nobody: Access };

export type CollectionContext = {
  access: CollectionAccess;
  providerTypes: readonly AnySmsAdapterDescriptor[];
  templates: AnySmsTemplates;
  sealPublicKey: string;
  logger: Logger;
};
