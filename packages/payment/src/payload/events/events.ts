import { createLocalReq, type Payload, type PayloadRequest } from "payload";

import { runAfterCommit } from "@nexload-sdk/payload-hooks";

import type { PaymentEventName } from "../collections/shared.js";

import { EVENTS_SLUG } from "../collections/events.js";
import { type EventRuntime, getEventRuntime, type PaymentEvent } from "./runtime.js";

/** The longest time that a commit, and so the answer of an operation, waits for the host's handler, for each event. */
const MAX_DISPATCH_WAIT_MS = 3_000;
/** The longest time that the redispatch job waits for the handler of one event before it goes on to the next. */
const MAX_REDISPATCH_WAIT_MS = 30_000;

/** The value of `work`, or `undefined` when it takes longer than `ms`. The work goes on. */
async function within<T>(work: Promise<T>, ms: number): Promise<T | undefined> {
  let timer: NodeJS.Timeout | undefined;
  const limit = new Promise<undefined>((resolve) => {
    timer = setTimeout(() => resolve(undefined), ms);
  });

  try {
    return await Promise.race([work, limit]);
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Dispatches an event, but waits no longer than `MAX_DISPATCH_WAIT_MS`: a customer's browser waits for the answer of
 * the operation, and the payment is stored already. A slower handler goes on, and its end is recorded as usual.
 */
async function dispatchInline(payload: Payload, eventId: string | number, name: PaymentEventName): Promise<void> {
  const runtime = getEventRuntime(payload);

  if ((await within(dispatchEvent(payload, eventId, runtime), MAX_DISPATCH_WAIT_MS)) !== undefined) return;

  runtime.logger.warn(
    { event: "payment.event.dispatch_slow", eventId: String(eventId), eventName: name, limitMs: MAX_DISPATCH_WAIT_MS },
    "Payment event handler is slow; the operation answers without waiting for it",
  );
}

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

  runAfterCommit(req, `payment-event:${eventId}`, () => dispatchInline(req.payload, eventId, name));

  return eventId;
}

const MAX_ERROR_LENGTH = 500;
const FIRST_RETRY_MS = 60_000;
const MAX_RETRY_MS = 60 * 60_000;
/** The failure of a handler that is logged as an error, once per event. The event is tried again after it too. */
const ALERT_AT_TRY = 10;

/** When to try again after failure number `tries`: a minute later, then twice as long each time, up to an hour. */
const nextDispatch = (tries: number) => new Date(Date.now() + Math.min(FIRST_RETRY_MS * 2 ** (tries - 1), MAX_RETRY_MS)).toISOString();

// A failed query of Drizzle: `Failed query: <sql>\nparams: <values>`. The values are user data, such as a phone number.
const QUERY_MARK = "Failed query:";
const VALUES_MARK = "params:";
// SQLSTATE class 22, "data exception": PostgreSQL quotes the value in some of these messages.
const DATA_EXCEPTION = /^22[0-9A-Z]{3}$/;

/** The text up to the values of a failed query. */
function withoutQueryValues(text: string): string {
  const query = text.indexOf(QUERY_MARK);
  const values = query === -1 ? -1 : text.indexOf(VALUES_MARK, query);

  return values === -1 ? text : text.slice(0, values).trimEnd();
}

/** The message of `error` without the values of a query, or its code when it has no message, such as `ECONNREFUSED`. */
function reasonOf(error: Error): string {
  const code = "code" in error && typeof error.code === "string" ? error.code : "";

  if (DATA_EXCEPTION.test(code)) return `The database refused a value (SQLSTATE ${code}).`;

  return withoutQueryValues(String(error.message)) || code;
}

/** Why it failed, without the values of a query. For a failed query of Drizzle, the reason that the database gave, if any. */
function safeMessage(failure: unknown): string {
  if (!(failure instanceof Error)) return withoutQueryValues(String(failure));

  const isQuery = String(failure.message).startsWith(QUERY_MARK);
  const databaseReason = isQuery && failure.cause instanceof Error ? reasonOf(failure.cause) : "";

  return databaseReason || reasonOf(failure);
}

const NO_REASON = "unknown";

/**
 * What the row keeps of a failure, never empty. Every payment admin can read it, and it stays until the event is
 * delivered. PostgreSQL refuses U+0000, and an object without a prototype has no text.
 */
function failureText(failure: unknown): string {
  try {
    return safeMessage(failure).slice(0, MAX_ERROR_LENGTH).replaceAll("\0", "") || NO_REASON;
  } catch {
    // Handled: the caller logs the failure, with this text.
    return NO_REASON;
  }
}

type StoredEvent = {
  id: string | number;
  name: PaymentEvent["name"];
  invoice: string | number | { id: string | number } | null;
  payload: unknown;
  dispatchedAt?: string | null;
  nextDispatchAt?: string | null;
  tries?: number | null;
};

const invoiceIdOf = (invoice: StoredEvent["invoice"]): string =>
  String(invoice !== null && typeof invoice === "object" ? invoice.id : invoice);

async function loadEvent(payload: Payload, eventId: string | number): Promise<StoredEvent | null> {
  return (await payload.findByID({
    collection: EVENTS_SLUG as never,
    id: eventId,
    depth: 0,
    overrideAccess: true,
    disableErrors: true,
  })) as unknown as StoredEvent | null;
}

/**
 * Whether this failure is the one to alert about. An event that failed before the backoff existed can be past the limit
 * already; it has no `nextDispatchAt` until its next failure, so that one alerts.
 */
const isAlert = (event: StoredEvent, tries: number) => tries === ALERT_AT_TRY || (tries > ALERT_AT_TRY && !event.nextDispatchAt);

/**
 * Stores a failed try of `event`, as it was loaded before that try, with the time of the next one. One conditional
 * update, so a delivery and a try that was recorded since stay as they are. Returns whether the row changed.
 */
async function storeFailure(payload: Payload, event: StoredEvent, tries: number, lastError: string): Promise<boolean> {
  const doc: unknown = await payload.db.updateOne({
    collection: EVENTS_SLUG as never,
    where: { and: [{ id: { equals: event.id } }, { dispatchedAt: { exists: false } }, { tries: { equals: event.tries ?? 0 } }] },
    data: { tries, lastError, nextDispatchAt: nextDispatch(tries) },
    options: { atomic: true },
  });

  return doc !== null;
}

/**
 * Records and logs a failed try of `event`, as it was loaded before that try. The event stays undispatched for the
 * redispatch job. Does nothing when the event was delivered since, or when this try or a later one is recorded already.
 */
async function recordFailure(payload: Payload, event: StoredEvent, failure: unknown, log: EventRuntime["logger"]): Promise<void> {
  const tries = (event.tries ?? 0) + 1;
  const lastError = failureText(failure);
  const fields = { err: failure instanceof Error ? failure : new Error(lastError), eventId: String(event.id), eventName: event.name };
  // True until the database says otherwise: when the update throws, the failure of the handler is still logged.
  let isRecorded = true;

  try {
    isRecorded = await storeFailure(payload, event, tries, lastError);
  } finally {
    // Handled here, so this is the one log for it.
    if (isRecorded) {
      log[isAlert(event, tries) ? "error" : "warn"](
        { ...fields, event: "payment.event.dispatch_failed", tries, outcome: "retry" },
        "Payment event handler failed; event kept for redispatch",
      );
    } else {
      log.debug(
        { ...fields, event: "payment.event.late_failure_ignored" },
        "Payment event handler failed after its event was delivered or its try was recorded; nothing changes",
      );
    }
  }
}

function logErrored(log: EventRuntime["logger"], eventId: string | number, error: unknown): void {
  log.error(
    { err: error, event: "payment.event.dispatch_errored", eventId: String(eventId), outcome: "failure" },
    "Payment event dispatch could not read or update the event",
  );
}

/**
 * Hands an undispatched event to the host's handler (outside any transaction, on a fresh request). On success
 * it sets `dispatchedAt`; on failure it bumps `tries`, sets `nextDispatchAt` and keeps the error message
 * (no stack, no payload, no query values) so the admin sees it and the redispatch job retries. Delivery is at least once.
 *
 * Never throws: a failing handler must not undo the payment state that caused the event. Returns
 * whether the event is now marked dispatched.
 */
async function deliver(payload: Payload, event: StoredEvent, runtime: EventRuntime): Promise<boolean> {
  const log = runtime.logger;

  try {
    const handler = runtime.handlers[event.name];
    // A handler can reject without a value, so the value does not say whether it failed.
    let hasFailed = false;
    let failure: unknown;

    if (handler) {
      try {
        await handler(
          { name: event.name, invoiceId: invoiceIdOf(event.invoice), payload: event.payload },
          await createLocalReq({}, payload),
        );
      } catch (error) {
        hasFailed = true;
        failure = error;
      }
    }

    if (!hasFailed) {
      await payload.update({
        collection: EVENTS_SLUG as never,
        id: event.id,
        data: { dispatchedAt: new Date().toISOString(), lastError: null, nextDispatchAt: null } as never,
        overrideAccess: true,
        depth: 0,
      });

      return true;
    }

    await recordFailure(payload, event, failure, log);

    return false;
  } catch (error) {
    logErrored(log, event.id, error);

    return false;
  }
}

/** Loads a stored event and hands it to the host's handler, as `deliver` does. An event that was delivered before is left alone. */
export async function dispatchEvent(payload: Payload, eventId: string | number, runtime: EventRuntime): Promise<boolean> {
  try {
    const event = await loadEvent(payload, eventId);

    return event && !event.dispatchedAt ? await deliver(payload, event, runtime) : Boolean(event?.dispatchedAt);
  } catch (error) {
    logErrored(runtime.logger, eventId, error);

    return false;
  }
}

/**
 * Dispatches an event for the redispatch job, but waits no longer than `MAX_REDISPATCH_WAIT_MS`, so a handler that never
 * finishes cannot hold back the other events. That counts as a failed try. The handler goes on: a later success is
 * recorded as usual, and a later failure is the same try, so it is not recorded again. Never throws; returns whether the
 * event is now marked dispatched.
 */
export async function redispatchEvent(payload: Payload, eventId: string | number, runtime: EventRuntime): Promise<boolean> {
  try {
    const event = await loadEvent(payload, eventId);

    if (!event || event.dispatchedAt) return Boolean(event?.dispatchedAt);

    const isDispatched = await within(deliver(payload, event, runtime), MAX_REDISPATCH_WAIT_MS);

    if (isDispatched !== undefined) return isDispatched;

    await recordFailure(payload, event, new Error(`The handler did not finish within ${MAX_REDISPATCH_WAIT_MS / 1_000} s.`), runtime.logger);

    return Boolean((await loadEvent(payload, eventId))?.dispatchedAt);
  } catch (error) {
    logErrored(runtime.logger, eventId, error);

    return false;
  }
}
