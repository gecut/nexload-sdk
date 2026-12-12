import { createLocalReq, type Payload, type PayloadRequest } from "payload";

import { runAfterCommit } from "@nexload-sdk/payload-hooks";

import type { PaymentEventName } from "../collections/shared.js";

import { EVENTS_SLUG } from "../collections/events.js";
import { type EventRuntime, getEventRuntime, type PaymentEvent } from "./runtime.js";

/**
 * Inserts a `payment-events` row on the request's transaction, so the event exists exactly when the
 * state change that caused it commits, and schedules its dispatch for after that commit. Returns the
 * event id.
 */
export async function writeEvent(
  req: PayloadRequest,
  name: PaymentEventName,
  invoiceId: string | number,
  payload: Record<string, unknown>,
): Promise<string | number> {
  const doc = (await req.payload.create({
    collection: EVENTS_SLUG as never,
    data: { name, invoice: invoiceId, payload } as never,
    req,
    overrideAccess: true,
    depth: 0,
  })) as unknown as { id: string | number };
  const eventId = doc.id;

  runAfterCommit(req, `payment-event:${eventId}`, async () => {
    await dispatchEvent(req.payload, eventId, getEventRuntime(req.payload));
  });

  return eventId;
}

const MAX_ERROR_LENGTH = 500;

type StoredEvent = {
  id: string | number;
  name: PaymentEvent["name"];
  invoice: string | number | { id: string | number } | null;
  payload: unknown;
  dispatchedAt?: string | null;
  tries?: number | null;
};

const invoiceIdOf = (invoice: StoredEvent["invoice"]): string =>
  String(invoice !== null && typeof invoice === "object" ? invoice.id : invoice);

/**
 * Hands a stored event to the host's handler (outside any transaction, on a fresh request). On success
 * it sets `dispatchedAt`; on failure it bumps `tries` and keeps the error message (no stack, no
 * payload) so the admin sees it and the redispatch job retries. Delivery is at least once.
 *
 * Never throws: a failing handler must not undo the payment state that caused the event. Returns
 * whether the event is now marked dispatched.
 */
export async function dispatchEvent(payload: Payload, eventId: string | number, runtime: EventRuntime): Promise<boolean> {
  const log = runtime.logger;

  try {
    const event = (await payload.findByID({
      collection: EVENTS_SLUG as never,
      id: eventId,
      depth: 0,
      overrideAccess: true,
      disableErrors: true,
    })) as unknown as StoredEvent | null;

    if (!event || event.dispatchedAt) return Boolean(event?.dispatchedAt);

    const handler = runtime.handlers[event.name];
    let failure: unknown;

    if (handler) {
      try {
        await handler(
          { name: event.name, invoiceId: invoiceIdOf(event.invoice), payload: event.payload },
          await createLocalReq({}, payload),
        );
      } catch (error) {
        failure = error;
      }
    }

    if (failure === undefined) {
      await payload.update({
        collection: EVENTS_SLUG as never,
        id: eventId,
        data: { dispatchedAt: new Date().toISOString(), lastError: null } as never,
        overrideAccess: true,
        depth: 0,
      });

      return true;
    }

    const message = (failure instanceof Error ? failure.message : String(failure)).slice(0, MAX_ERROR_LENGTH);

    // Handled here (event stays undispatched for the redispatch job), so this is the one log for it.
    log.warn(
      { err: failure, event: "payment.event.dispatch_failed", eventId: String(eventId), eventName: event.name, tries: (event.tries ?? 0) + 1, outcome: "retry" },
      "Payment event handler failed; event kept for redispatch",
    );
    await payload.update({
      collection: EVENTS_SLUG as never,
      id: eventId,
      data: { tries: (event.tries ?? 0) + 1, lastError: message } as never,
      overrideAccess: true,
      depth: 0,
    });

    return false;
  } catch (error) {
    log.error(
      { err: error, event: "payment.event.dispatch_errored", eventId: String(eventId), outcome: "failure" },
      "Payment event dispatch could not read or update the event",
    );

    return false;
  }
}
