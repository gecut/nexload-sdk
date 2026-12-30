import type { CollectionConfig, FieldAccess } from "payload";

import { MessageStatusSchema } from "../../contract/schemas.js";
import { messageRetryActionField, savedFiltersComponent } from "./admin-components.js";
import { jsonField, readOnlyDate } from "./fields.js";
import { PROVIDERS_SLUG } from "./providers.js";
import { ADMIN_GROUP, type CollectionContext } from "./shared.js";

export const MESSAGES_SLUG = "sms-messages";

/**
 * Tokens of a sensitive message (OTP) are never readable through Payload: admin, REST, GraphQL or MCP. Without a document
 * (Payload checks the field that way before it runs a `where` on it) the answer is no: a query on `tokens` would otherwise
 * let a reader guess an OTP code one value at a time.
 */
const tokensReadable: FieldAccess = ({ doc }) => doc !== undefined && (doc as { sensitive?: unknown }).sensitive !== true;

/** Queue and log of every SMS. Rows are written only by the package; API's worker claims them with a lease on `claimedAt`. */
export function messagesCollection({ access }: CollectionContext): CollectionConfig {
  return {
    slug: MESSAGES_SLUG,
    defaultSort: "-createdAt",
    // Nobody edits a message in the panel, so a lock protects nothing.
    lockDocuments: false,
    admin: {
      group: ADMIN_GROUP,
      useAsTitle: "receptor",
      defaultColumns: ["receptor", "template", "status", "tries", "providerType", "createdAt"],
      components: {
        beforeListTable: [
          savedFiltersComponent([
            { label: "Failed", kind: "status", status: "failed" },
            { label: "Queued", kind: "status", status: "queued" },
            { label: "Today", kind: "today" },
          ]),
        ],
      },
    },
    access: { read: access.admin, create: access.nobody, update: access.nobody, delete: access.admin },
    fields: [
      { name: "template", type: "text", required: true, index: true, admin: { readOnly: true } },
      { name: "receptor", type: "text", required: true, index: true, admin: { readOnly: true } },
      { name: "tokens", type: "json", access: { read: tokensReadable }, admin: { readOnly: true, description: "Hidden for sensitive templates; cleared once a sensitive message is sent or failed." } },
      { name: "sensitive", type: "checkbox", defaultValue: false, admin: { readOnly: true } },
      { name: "mode", type: "select", required: true, defaultValue: "queued", options: ["queued", "immediate"], admin: { readOnly: true } },
      { name: "status", type: "select", required: true, defaultValue: "queued", index: true, options: [...MessageStatusSchema.options], admin: { readOnly: true } },
      { name: "tries", type: "number", required: true, defaultValue: 0, min: 0, admin: { readOnly: true } },
      {
        name: "heldTries",
        type: "number",
        required: true,
        defaultValue: 0,
        min: 0,
        admin: { readOnly: true, description: "Retries held by a provider setup problem (account, credentials, mapping). They do not count toward the try limit." },
      },
      {
        name: "claims",
        type: "number",
        required: true,
        defaultValue: 0,
        min: 0,
        admin: { readOnly: true, description: "Times the worker claimed the message since its last report. A message claimed too often without a report fails with CLAIM_LIMIT." },
      },
      readOnlyDate("nextAttemptAt", { index: true }),
      readOnlyDate("claimedAt", { index: true }),
      readOnlyDate("expiresAt", { index: true }),
      { name: "provider", type: "relationship", relationTo: PROVIDERS_SLUG, index: true, admin: { readOnly: true } },
      { name: "providerType", type: "text", admin: { readOnly: true } },
      { name: "providerMessageId", type: "text", admin: { readOnly: true } },
      readOnlyDate("sentAt"),
      { name: "lastError", type: "text", admin: { readOnly: true } },
      jsonField("providerData"),
      {
        name: "idempotencyKey",
        type: "text",
        unique: true,
        admin: { readOnly: true, condition: (data) => Boolean(data.idempotencyKey), description: "Given by the code that queued the message. No other message can have it." },
      },
      messageRetryActionField(),
    ],
  };
}
