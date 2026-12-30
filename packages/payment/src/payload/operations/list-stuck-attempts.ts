import type { PayloadRequest, Where } from "payload";

import type { Logger } from "@nexload-sdk/logger";
import type { Money } from "@nexload-sdk/persian";

import type { AdapterDescriptor } from "../../adapter/types.js";
import type { AttemptStatus } from "../../core/status.js";

import { modeOf, type StoredAttempt, updateAttempt } from "../attempts/attempt-api.js";
import { rescheduleAttempt, windowEnd, windowOver } from "../attempts/clock.js";
import { ENDED, VERIFIABLE } from "../attempts/statuses.js";
import { ATTEMPTS_SLUG } from "../collections/attempts.js";
import { CARD_TO_CARD_TYPE } from "../collections/shared.js";
import { readMoney } from "../invoices/invoice-api.js";
import { readMethodRows } from "../methods/method-rows.js";
import { relationId } from "./start-attempt.js";

export type ListStuckAttemptsOptions = { methodTypes: readonly AdapterDescriptor[]; logger: Logger };

export type StuckAttempt = {
  attemptId: string;
  methodType: string;
  status: AttemptStatus;
  authority?: string;
  providerRef?: Record<string, unknown>;
  payable: Money;
  mode: "sandbox" | "live";
  sealedCredentials: string | null;
  pastVerifyDeadline: boolean;
  createdAt: string;
};

type Stored = StoredAttempt & { createdAt: string };

/** Statuses that an attempt without an authority can have while it is open. */
const UNSENT: readonly AttemptStatus[] = ["created", "redirected"];
const NO_AUTHORITY: Where = { authority: { exists: false } };

async function findAttempts(req: PayloadRequest, where: Where, limit: number): Promise<Stored[]> {
  const found = await req.payload.find({
    collection: ATTEMPTS_SLUG as never,
    where: where as never,
    sort: "updatedAt",
    limit,
    pagination: false,
    depth: 0,
    req,
    overrideAccess: true,
  });

  return found.docs as unknown as Stored[];
}

/**
 * Expires up to `limit` gateway attempts without an authority past their `expiresAt` (the customer never
 * reached the provider), each with a conditional update so a concurrent start or attach wins
 * cleanly. Returns how many this call expired. Such an attempt is `created`, or `redirected` when an older CMS without
 * adapter transactions stored the status and then failed to store the authority; no redirect went out for it.
 * Card-to-card attempts never expire by TTL: the customer may be mid-transfer, so they end only by submit, withdraw, review or invoice cancel.
 */
async function expireUnsent(req: PayloadRequest, now: Date, limit: number): Promise<number> {
  const stale = await findAttempts(
    req,
    {
      and: [
        { status: { in: [...UNSENT] } },
        NO_AUTHORITY,
        { "methodSnapshot.type": { not_equals: CARD_TO_CARD_TYPE } },
        { expiresAt: { less_than: now.toISOString() } },
      ],
    },
    limit,
  );
  let expired = 0;

  for (const attempt of stale) {
    if (await updateAttempt(req, attempt.id, UNSENT, { status: "expired", nextReconcileAt: null }, [NO_AUTHORITY])) expired += 1;
  }

  return expired;
}

/** The attempts of one type that are due: `inside` their window and its margin, and `past` them. Oldest change first. */
async function findDue(req: PayloadRequest, { type, timing }: AdapterDescriptor, now: number, limit: number): Promise<{ inside: Stored[]; past: Stored[] }> {
  const due: Where = { nextReconcileAt: { less_than_equal: new Date(now).toISOString() } };
  const untouched: Where = { updatedAt: { less_than: new Date(Math.max(0, now - timing.reconcileAfterMs)).toISOString() } };
  const ofType: Where = { "methodSnapshot.type": { equals: type } };
  const open: Where = {
    and: [{ status: { in: [...VERIFIABLE] } }, { or: [due, { and: [{ nextReconcileAt: { exists: false } }, untouched] }] }],
  };
  // An ended attempt is due only after a callback asked about it, so it never needs `updatedAt`.
  const ended: Where = { and: [{ status: { in: [...ENDED] } }, due] };
  const [inside, past] = await Promise.all([
    findAttempts(req, { and: [ofType, open, windowOver(timing, now, true)] }, limit),
    findAttempts(req, { and: [ofType, { or: [{ and: [open, windowOver(timing, now)] }, ended] }] }, limit),
  ]);

  return { inside, past };
}

/** The first of each group, then the second of each, and so on; within a round, the oldest change first. */
function roundRobin(groups: readonly Stored[][]): Stored[] {
  const rounds = Math.max(0, ...groups.map((group) => group.length));

  return Array.from({ length: rounds }, (_, round) =>
    groups
      .map((group) => group[round])
      .filter((attempt) => attempt !== undefined)
      .sort((a, b) => Date.parse(a.updatedAt) - Date.parse(b.updatedAt)),
  ).flat();
}

/**
 * Fills `limit` slots. A fifth of them is for attempts past their window, so neither group starves the other, and
 * slots that one group leaves go to the other. A limit of one goes to an open window.
 */
function shareSlots(inside: readonly Stored[], past: readonly Stored[], limit: number): Stored[] {
  const forPast = Math.min(limit - 1, Math.ceil(limit / 5));
  const first = inside.slice(0, Math.max(limit - forPast, limit - past.length));

  return [...first, ...past.slice(0, limit - first.length)];
}

/**
 * `listStuckAttempts` (spec 7.6): up to `limit` attempts that the worker asks the provider about now, by their
 * reconcile clock (`attempts/clock.ts`). `redirected` and `verifying` attempts are due at `nextReconcileAt` or, without
 * one, once untouched for longer than their adapter's `timing.reconcileAfterMs`. An ended attempt is due at
 * `nextReconcileAt` only, which a callback sets. The slots are shared between attempts inside and past their window and
 * between the types, each oldest first. `pastVerifyDeadline` says that the provider's verify window (`verifyDeadlineMs`,
 * counted from the last redirect) is over. Each row carries the mode the attempt was started in and the method's raw
 * sealed credentials blob, read in one query. Types the plugin no longer registers are skipped. An attempt whose method
 * was deleted (nothing to call the provider with) is not returned: it is rescheduled, so it gives up its slot, and
 * logged as an error for an admin.
 *
 * First it expires gateway attempts that have no authority past `expiresAt` directly; those are never returned.
 */
export async function listStuckAttempts(
  req: PayloadRequest,
  input: { limit: number },
  options: ListStuckAttemptsOptions,
): Promise<{ attempts: StuckAttempt[] }> {
  const now = new Date();
  const expired = await expireUnsent(req, now, input.limit);
  const perType = await Promise.all(options.methodTypes.map((descriptor) => findDue(req, descriptor, now.getTime(), input.limit)));
  const descriptors = new Map(options.methodTypes.map((descriptor) => [descriptor.type, descriptor]));
  const listed = shareSlots(roundRobin(perType.map((type) => type.inside)), roundRobin(perType.map((type) => type.past)), input.limit);
  const methods = await readMethodRows(
    req,
    listed.map((attempt) => relationId(attempt.method)).filter((id): id is string => id !== undefined),
  );
  const attempts: StuckAttempt[] = [];
  let methodMissing = 0;

  for (const attempt of listed) {
    const descriptor = descriptors.get(attempt.methodSnapshot.type) as AdapterDescriptor;
    const methodId = relationId(attempt.method);
    const method = methodId === undefined ? undefined : methods.get(methodId);

    if (!method) {
      methodMissing += 1;
      // Or it keeps its slot and starves newer stuck attempts.
      await rescheduleAttempt(req, attempt, descriptor.timing);
      options.logger.error(
        { event: "payment.attempt.method_missing", attemptId: String(attempt.id), provider: attempt.methodSnapshot.type, outcome: "failure" },
        "Stuck attempt has no method to reconcile with; it needs an admin",
      );
      continue;
    }

    attempts.push({
      attemptId: String(attempt.id),
      methodType: attempt.methodSnapshot.type,
      status: attempt.status,
      ...(attempt.authority ? { authority: attempt.authority } : {}),
      ...(attempt.providerRef ? { providerRef: attempt.providerRef } : {}),
      payable: readMoney(attempt.payableAmount),
      mode: modeOf(attempt, method),
      sealedCredentials: method.sealedCredentials,
      pastVerifyDeadline: windowEnd(attempt, descriptor.timing) < now.getTime(),
      createdAt: new Date(attempt.createdAt).toISOString(),
    });
  }

  if (methodMissing > 0 || expired > 0) {
    options.logger.info({ event: "payment.reconcile.scanned", expired, stuck: attempts.length, methodMissing }, "Stuck attempts listed");
  }

  return { attempts };
}
