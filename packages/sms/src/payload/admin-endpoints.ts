import type { Endpoint, PayloadRequest } from "payload";

import type { Logger } from "@nexload-sdk/logger";

import { adminAction, json } from "@nexload-sdk/plugin-kit/cms";

import { isSmsError } from "../core/errors.js";
import { retryMessage } from "./admin/retry-message.js";

const STATUSES = { MESSAGE_NOT_FOUND: 404 };

type ActionScope = Parameters<typeof adminAction>[0];

/** Admin action on `sms-messages`: an `SmsError` becomes a 4xx with its code (404 for an unknown message, else 409). */
function smsAction(scope: ActionScope, options: { isAdmin: (req: PayloadRequest) => boolean; logger: Logger }, run: (req: PayloadRequest, id: string) => Promise<Response>): Endpoint {
  return adminAction(scope, { ...options, isRefusal: isSmsError, statuses: STATUSES, role: "an SMS admin" }, run);
}

/** Admin retry endpoint on `sms-messages`: `POST /:id/retry`. SMS admins only; others get 403. */
export function messageRetryEndpoints(options: { isAdmin: (req: PayloadRequest) => boolean; logger: Logger }): Endpoint[] {
  const log = options.logger;

  return [
    smsAction({ action: "retry", event: "sms.message.retry", idField: "messageId", label: "SMS retry" }, options, async (req, messageId) => {
      const result = await retryMessage(req, messageId);

      log.info({ event: "sms.message.retried", messageId }, "SMS queued again by an admin");

      return json(200, result);
    }),
  ];
}
