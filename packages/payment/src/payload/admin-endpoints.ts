import { addDataAndFileToRequest, type Endpoint, type PayloadRequest } from "payload";

import { isPaymentError } from "../core/errors.js";
import { approveCardToCard, rejectCardToCard, type ReviewOptions } from "./card-to-card/review.js";

export type AdminEndpointOptions = ReviewOptions & {
  isAdmin: (req: PayloadRequest) => boolean;
};

const MAX_REASON_LENGTH = 1000;

function json(status: number, body: unknown): Response {
  return Response.json(body, { status, headers: { "Cache-Control": "no-store" } });
}

/**
 * Wraps a review action: admin check, then the action; a `PaymentError` becomes a 4xx with its
 * code. Anything else propagates to Payload, which logs it and answers 500.
 */
function adminAction(
  action: "approve" | "reject",
  options: AdminEndpointOptions,
  run: (req: PayloadRequest, attemptId: string) => Promise<Response>,
): Endpoint {
  const log = options.logger;

  return {
    path: `/:id/${action}`,
    method: "post",
    handler: async (req) => {
      const attemptId = String(req.routeParams?.id ?? "");

      if (!options.isAdmin(req)) {
        log.warn({ event: "payment.card_to_card.review_forbidden", action, attemptId }, "Card-to-card review refused: caller is not a payment admin");

        return json(403, { code: "FORBIDDEN" });
      }

      try {
        return await run(req, attemptId);
      } catch (error) {
        // Handled here: an expected refusal (already reviewed, invoice paid elsewhere) is the admin's answer.
        if (!isPaymentError(error)) throw error;
        log.warn({ event: "payment.card_to_card.review_refused", action, attemptId, code: error.code }, "Card-to-card review refused");

        return json(error.code === "ATTEMPT_NOT_FOUND" ? 404 : 409, { code: error.code });
      }
    },
  };
}

/**
 * Admin review endpoints on `payment-attempts` (spec 7.3 step 3): `POST /:id/approve` and
 * `POST /:id/reject` with body `{ reason }`. Payment admins only (`isAdmin`); others get 403.
 */
export function cardToCardReviewEndpoints(options: AdminEndpointOptions): Endpoint[] {
  const log = options.logger;

  return [
    adminAction("approve", options, async (req, attemptId) => {
      const result = await approveCardToCard(req, attemptId, options);

      log.success({ event: "payment.card_to_card.approved", attemptId, invoiceStatus: result.invoiceStatus }, "Card-to-card payment approved");

      return json(200, result);
    }),
    adminAction("reject", options, async (req, attemptId) => {
      await addDataAndFileToRequest(req);

      const reason = (req.data as { reason?: unknown } | undefined)?.reason;

      if (typeof reason !== "string" || reason.trim().length === 0 || reason.length > MAX_REASON_LENGTH) {
        log.debug({ event: "payment.card_to_card.reject_invalid", attemptId }, "Card-to-card reject refused: reason missing or too long");

        return json(400, { code: "INVALID_REASON" });
      }

      const result = await rejectCardToCard(req, attemptId, reason.trim(), options);

      log.info({ event: "payment.card_to_card.rejected", attemptId }, "Card-to-card payment rejected");

      return json(200, result);
    }),
  ];
}
