import type { Endpoint, PayloadRequest } from "payload";

import type { Logger } from "@nexload-sdk/logger";

import { isSmsError } from "../core/errors.js";
import { retryMessage } from "./admin/retry-message.js";

function json(status: number, body: unknown): Response {
  return Response.json(body, { status, headers: { "Cache-Control": "no-store" } });
}

/** HTTP status for a refused admin action. */
function refusalStatus(code: string): number {
  return code === "MESSAGE_NOT_FOUND" ? 404 : 409;
}

type ActionScope = {
  /** Last path segment: `POST /:id/<action>`. */
  action: string;
  /** Event name stem: logs `<stem>_forbidden` and `<stem>_refused`, for example `sms.message.retry`. */
  event: string;
  /** Log field the route id goes in, for example `messageId`. */
  idField: string;
  /** Short subject for log messages, for example `SMS retry`. */
  label: string;
};

/**
 * Wraps an admin action: admin check, then the action; an `SmsError` becomes a 4xx with its
 * code. Anything else propagates to Payload, which logs it and answers 500.
 */
function adminAction(scope: ActionScope, options: { isAdmin: (req: PayloadRequest) => boolean; logger: Logger }, run: (req: PayloadRequest, id: string) => Promise<Response>): Endpoint {
  const log = options.logger;
  const { action, event, idField, label } = scope;

  return {
    path: `/:id/${action}`,
    method: "post",
    handler: async (req) => {
      const id = String(req.routeParams?.id ?? "");

      if (!options.isAdmin(req)) {
        log.warn({ event: `${event}_forbidden`, action, [idField]: id }, `${label} refused: caller is not an SMS admin`);

        return json(403, { code: "FORBIDDEN" });
      }

      try {
        return await run(req, id);
      } catch (error) {
        // Handled here: an expected refusal (not failed, sensitive, unknown) is the admin's answer.
        if (!isSmsError(error)) throw error;
        log.warn({ event: `${event}_refused`, action, [idField]: id, code: error.code }, `${label} refused`);

        return json(refusalStatus(error.code), { code: error.code });
      }
    },
  };
}

/** Admin retry endpoint on `sms-messages`: `POST /:id/retry`. SMS admins only; others get 403. */
export function messageRetryEndpoints(options: { isAdmin: (req: PayloadRequest) => boolean; logger: Logger }): Endpoint[] {
  const log = options.logger;

  return [
    adminAction({ action: "retry", event: "sms.message.retry", idField: "messageId", label: "SMS retry" }, options, async (req, messageId) => {
      const result = await retryMessage(req, messageId);

      log.info({ event: "sms.message.retried", messageId }, "SMS queued again by an admin");

      return json(200, result);
    }),
  ];
}
