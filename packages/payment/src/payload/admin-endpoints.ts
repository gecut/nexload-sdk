import { addDataAndFileToRequest, type Endpoint, type PayloadRequest } from "payload";

import type { Logger } from "@nexload-sdk/logger";
import type { Money } from "@nexload-sdk/persian";

import { isPaymentError } from "../core/errors.js";
import { retryTask } from "./admin/retry-task.js";
import { approveCardToCard, rejectCardToCard, type ReviewOptions } from "./card-to-card/review.js";
import { loadInvoiceRow } from "./invoices/invoice-api.js";
import { RefundAmountError, type RefundInput, refundInvoice, type RefundLine } from "./refunds/refund-api.js";
import { loadTask } from "./tasks/queue.js";

export type AdminEndpointOptions = ReviewOptions & {
  isAdmin: (req: PayloadRequest) => boolean;
};

const MAX_REASON_LENGTH = 1000;

function json(status: number, body: unknown): Response {
  return Response.json(body, { status, headers: { "Cache-Control": "no-store" } });
}

/** HTTP status for a refused admin action. */
function refusalStatus(code: string): number {
  if (code === "ATTEMPT_NOT_FOUND") return 404;
  if (code === "REFUND_NOT_SUPPORTED" || code === "ITEMS_SUM_MISMATCH") return 400;

  return 409;
}

type ActionScope = {
  /** Last path segment: `POST /:id/<action>`. */
  action: string;
  /** Event name stem: logs `<stem>_forbidden` and `<stem>_refused`, for example `payment.card_to_card.review`. */
  event: string;
  /** Log field the route id goes in, for example `attemptId`. */
  idField: string;
  /** Short subject for log messages, for example `Card-to-card review`. */
  label: string;
};

/**
 * Wraps an admin action: admin check, then the action; a `PaymentError` becomes a 4xx with its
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
        log.warn({ event: `${event}_forbidden`, action, [idField]: id }, `${label} refused: caller is not a payment admin`);

        return json(403, { code: "FORBIDDEN" });
      }

      try {
        return await run(req, id);
      } catch (error) {
        // Handled here: an expected refusal (already reviewed, invoice paid elsewhere, nothing left to refund) is the admin's answer.
        if (!isPaymentError(error)) throw error;
        log.warn({ event: `${event}_refused`, action, [idField]: id, code: error.code }, `${label} refused`);

        return json(refusalStatus(error.code), { code: error.code });
      }
    },
  };
}

const REVIEW_SCOPE = (action: "approve" | "reject"): ActionScope => ({ action, event: "payment.card_to_card.review", idField: "attemptId", label: "Card-to-card review" });

/**
 * Admin review endpoints on `payment-attempts` (spec 7.3 step 3): `POST /:id/approve` and
 * `POST /:id/reject` with body `{ reason }`. Payment admins only (`isAdmin`); others get 403.
 */
export function cardToCardReviewEndpoints(options: AdminEndpointOptions): Endpoint[] {
  const log = options.logger;

  return [
    adminAction(REVIEW_SCOPE("approve"), options, async (req, attemptId) => {
      const result = await approveCardToCard(req, attemptId, options);

      log.success({ event: "payment.card_to_card.approved", attemptId, invoiceStatus: result.invoiceStatus }, "Card-to-card payment approved");

      return json(200, result);
    }),
    adminAction(REVIEW_SCOPE("reject"), options, async (req, attemptId) => {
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

const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === "object" && value !== null && !Array.isArray(value);

function readBaseAmount(value: unknown): Money | undefined {
  if (!isRecord(value) || typeof value.amount !== "number" || !Number.isSafeInteger(value.amount) || value.amount <= 0) return undefined;
  if (value.unit !== "IRR" && value.unit !== "IRT") return undefined;

  return { amount: value.amount, unit: value.unit };
}

function readLines(value: unknown): RefundLine[] | undefined | false {
  if (value === undefined) return undefined;
  if (!Array.isArray(value) || value.length === 0) return false;

  const lines: RefundLine[] = [];

  for (const line of value) {
    if (!isRecord(line) || typeof line.id !== "string" || line.id.length === 0) return false;
    if (typeof line.quantity !== "number" || !Number.isSafeInteger(line.quantity) || line.quantity < 1) return false;
    lines.push({ id: line.id, quantity: line.quantity });
  }

  return lines;
}

/** Validates the refund body; returns the input or the 400 code naming the bad field. */
function readRefundBody(data: unknown): RefundInput | { invalid: string } {
  const body = isRecord(data) ? data : {};
  const baseAmount = readBaseAmount(body.baseAmount);
  const { reason, mode } = body;
  const items = readLines(body.items);

  if (!baseAmount) return { invalid: "INVALID_AMOUNT" };
  if (typeof reason !== "string" || reason.trim().length === 0 || reason.length > MAX_REASON_LENGTH) return { invalid: "INVALID_REASON" };
  if (mode !== "manual" && mode !== "provider") return { invalid: "INVALID_MODE" };
  if (items === false) return { invalid: "INVALID_ITEMS" };

  return { baseAmount, reason: reason.trim(), mode, ...(items === undefined ? {} : { items }) };
}

export type RefundEndpointOptions = {
  isAdmin: (req: PayloadRequest) => boolean;
  logger: Logger;
  methodTypes: ReviewOptions["methodTypes"];
  reviewerCollection: string;
};

/**
 * Admin refund endpoint on `payment-invoices` (spec 7.7): `POST /:id/refund` with body
 * `{ baseAmount: Money; reason: string; mode: 'manual' | 'provider'; items?: { id; quantity }[] }`.
 * Payment admins only (`isAdmin`); others get 403. Answers `{ refundId, status, amount,
 * invoiceStatus }`. Refusals: 400 (`INVALID_*`, `ITEMS_SUM_MISMATCH`, `REFUND_NOT_SUPPORTED`), 404
 * (`INVOICE_NOT_FOUND`), 409 (`REFUND_EXCEEDS_PAID`, `INVALID_TRANSITION`).
 */
export function refundEndpoints(options: RefundEndpointOptions): Endpoint[] {
  const log = options.logger;

  return [
    adminAction({ action: "refund", event: "payment.refund", idField: "invoiceId", label: "Refund" }, options, async (req, invoiceId) => {
      await addDataAndFileToRequest(req);

      const input = readRefundBody(req.data);

      if ("invalid" in input) {
        log.debug({ event: "payment.refund.input_rejected", invoiceId, code: input.invalid }, "Refund refused: invalid input");

        return json(400, { code: input.invalid });
      }
      if (!(await loadInvoiceRow(req, invoiceId))) return json(404, { code: "INVOICE_NOT_FOUND" });

      try {
        const result = await refundInvoice(req, invoiceId, input, options);

        log.success(
          { event: "payment.refund.created", invoiceId, refundId: result.refundId, mode: input.mode, status: result.status, invoiceStatus: result.invoiceStatus },
          "Refund recorded",
        );

        return json(200, result);
      } catch (error) {
        // An amount that does not convert to the attempt's unit is the admin's input error.
        if (!(error instanceof RefundAmountError)) throw error;
        log.debug({ event: "payment.refund.input_rejected", invoiceId, code: error.code }, "Refund refused: invalid amount");

        return json(400, { code: error.code });
      }
    }),
  ];
}

/**
 * Admin retry endpoint on `payment-tasks` (spec 7.8 step 3): `POST /:id/retry` re-queues a task
 * that failed for good. Payment admins only; others get 403. 404 for an unknown task, 409 when it
 * is not `failed` or its refund no longer fits (`REFUND_EXCEEDS_PAID`), 400 when its refund can no
 * longer go through the provider (`REFUND_NOT_SUPPORTED`).
 */
export function taskRetryEndpoints(options: { isAdmin: (req: PayloadRequest) => boolean; logger: Logger; methodTypes: ReviewOptions["methodTypes"] }): Endpoint[] {
  const log = options.logger;

  return [
    adminAction({ action: "retry", event: "payment.task.retry", idField: "taskId", label: "Task retry" }, options, async (req, taskId) => {
      if (!(await loadTask(req, taskId))) return json(404, { code: "TASK_NOT_FOUND" });

      const result = await retryTask(req, taskId, options);

      log.info({ event: "payment.task.retried", taskId }, "Payment task queued again by an admin");

      return json(200, result);
    }),
  ];
}
