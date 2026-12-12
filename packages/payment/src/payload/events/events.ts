import type { Payload, PayloadRequest } from "payload";

import { runAfterCommit } from "@nexload-sdk/payload-hooks";

import type { PaymentEventName } from "../collections/shared.js";

import { EVENTS_SLUG } from "../collections/events.js";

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

  runAfterCommit(req, `payment-event:${eventId}`, () => dispatchEvent(req.payload, eventId));

  return eventId;
}

/**
 * Hands a stored event to the host's handler. Not wired yet: the event stays undispatched
 * (`dispatchedAt` empty) until handler dispatch lands.
 */
export function dispatchEvent(_payload: Payload, _eventId: string | number): Promise<void> {
  return Promise.resolve();
}
