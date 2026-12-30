import type { PayloadRequest, Where } from "payload";

import type { AdapterDescriptor } from "../../adapter/types.js";
import type { AttemptStatus } from "../../core/status.js";
import type { StoredAttempt } from "./attempt-api.js";

import { ATTEMPTS_SLUG } from "../collections/attempts.js";

/**
 * The reconcile clock of an attempt. `nextReconcileAt` is the time when the worker may ask the provider again. Null
 * means "as soon as `updatedAt` is older than `reconcileAfterMs`" for an open attempt, which also covers rows from
 * before these columns, and "never" for an ended one. The window of an attempt is the time in which its customer can
 * still pay: it starts when CMS last gave out the redirect.
 */

/** How long after its window an attempt stays open, for a customer who is on the way back. */
export const WINDOW_MARGIN_MS = 5 * 60_000;
export const MAX_RECONCILE_DELAY_MS = 6 * 60 * 60_000;

type Timing = AdapterDescriptor["timing"];
export type AttemptClock = Pick<StoredAttempt, "expiresAt" | "redirectedAt" | "reconcileTries">;

/** The last time that both databases store in the same form. */
const LAST_TIME = Date.parse("9999-12-31T23:59:59.999Z");

const toIso = (time: number) => new Date(Math.min(Math.max(time, 0), LAST_TIME)).toISOString();

/** When the provider's verify window of the attempt closes. An attempt gets no redirect after `expiresAt`, so that is the latest start. */
export function windowEnd(attempt: AttemptClock, timing: Timing): number {
  return Date.parse(attempt.redirectedAt ?? attempt.expiresAt) + timing.verifyDeadlineMs;
}

/**
 * When to ask about the attempt again: after `reconcileAfterMs` while its window and margin last, then after a delay
 * that doubles with each try up to `MAX_RECONCILE_DELAY_MS`.
 */
export function nextReconcile(attempt: AttemptClock, timing: Timing, now: number): { nextReconcileAt: string; reconcileTries: number } {
  const tries = attempt.reconcileTries ?? 0;
  const { reconcileAfterMs } = timing;

  if (now <= windowEnd(attempt, timing) + WINDOW_MARGIN_MS) return { nextReconcileAt: toIso(now + reconcileAfterMs), reconcileTries: tries };

  const delay = Math.max(reconcileAfterMs, Math.min(reconcileAfterMs * 2 ** tries, MAX_RECONCILE_DELAY_MS));

  return { nextReconcileAt: toIso(now + delay), reconcileTries: tries + 1 };
}

/** The condition that the window and margin of an attempt are over at `now`, or, with `open`, that they are not. */
export function windowOver(timing: Timing, now: number, open = false): Where {
  const latestStart = toIso(now - timing.verifyDeadlineMs - WINDOW_MARGIN_MS);
  const compared = open ? { greater_than_equal: latestStart } : { less_than: latestStart };

  return { or: [{ redirectedAt: compared }, { and: [{ redirectedAt: { exists: false } }, { expiresAt: compared }] }] };
}

/**
 * Applies `data` to the attempt while it still has the status that was read and meets every condition. One update of
 * the changed columns only: `payload.update` would write the whole row over a status that moved meanwhile.
 */
async function updateAttempt(req: PayloadRequest, attempt: Pick<StoredAttempt, "id" | "status">, conditions: Where[], data: Record<string, unknown>): Promise<boolean> {
  const doc: unknown = await req.payload.db.updateOne({
    collection: ATTEMPTS_SLUG as never,
    where: { and: [{ id: { equals: attempt.id } }, { status: { equals: attempt.status } }, ...conditions] },
    data,
    req,
    options: { atomic: true },
  });

  return doc !== null;
}

/**
 * Sets the time of the next question for the status just read (`redirected`, `verifying` or ended), and adds
 * `providerRef` to the stored one. Returns false when the attempt moved on. `timing` is undefined for a type that is
 * not registered.
 */
export async function rescheduleAttempt(
  req: PayloadRequest,
  attempt: StoredAttempt,
  timing: Timing | undefined,
  providerRef?: Record<string, unknown>,
): Promise<boolean> {
  const now = Date.now();
  const clock = timing
    ? nextReconcile(attempt, timing, now)
    : { nextReconcileAt: toIso(now + MAX_RECONCILE_DELAY_MS), reconcileTries: (attempt.reconcileTries ?? 0) + 1 };

  if (!(await updateAttempt(req, attempt, [], clock))) return false;
  if (providerRef === undefined) return true;

  // The update above holds the row until the transaction ends, so no other report can add a reference in between.
  const current = (await req.payload.db.findOne({ collection: ATTEMPTS_SLUG as never, where: { id: { equals: attempt.id } }, req })) as unknown as StoredAttempt | null;

  return updateAttempt(req, attempt, [], { providerRef: { ...current?.providerRef, ...providerRef } });
}

/**
 * Ends a `redirected` attempt that nobody came back from, as one update that also checks its window. A callback or a
 * replayed start that arrives first keeps it open. Returns whether the attempt ended.
 */
export async function endAbandoned(
  req: PayloadRequest,
  attempt: StoredAttempt,
  timing: Timing | undefined,
  end: { status: AttemptStatus; failureCode?: string },
): Promise<boolean> {
  // Without the timing of the type nobody knows whether the customer can still pay.
  if (!timing) return false;

  return updateAttempt(req, { id: attempt.id, status: "redirected" }, [windowOver(timing, Date.now())], { ...end, nextReconcileAt: null });
}

/**
 * Starts the window again when CMS gives out the redirect of a `redirected` attempt once more. An attempt whose delay
 * had grown is due now; otherwise the next question keeps its time, so `updatedAt` stays. Returns false when the
 * attempt moved on.
 */
export function restartWindow(req: PayloadRequest, attempt: StoredAttempt): Promise<boolean> {
  return updateAttempt(req, { id: attempt.id, status: "redirected" }, [], {
    redirectedAt: new Date().toISOString(),
    updatedAt: null,
    ...((attempt.reconcileTries ?? 0) > 0 ? { nextReconcileAt: new Date().toISOString(), reconcileTries: 0 } : {}),
  });
}

/** Marks an ended attempt for the worker, because a callback asked about it and no final answer is stored yet. */
export async function watchEnded(req: PayloadRequest, attempt: StoredAttempt, timing: Timing | undefined): Promise<void> {
  const nextReconcileAt = toIso(Date.now() + (timing?.reconcileAfterMs ?? MAX_RECONCILE_DELAY_MS));

  await updateAttempt(req, attempt, [], { nextReconcileAt, reconcileTries: 0 });
}

/** Stops asking about an ended attempt, unless a callback or another report set a new time after `attempt` was read. */
export async function unwatchEnded(req: PayloadRequest, attempt: StoredAttempt): Promise<void> {
  if (!attempt.nextReconcileAt) return;

  await updateAttempt(req, attempt, [{ nextReconcileAt: { equals: attempt.nextReconcileAt } }], { nextReconcileAt: null });
}
