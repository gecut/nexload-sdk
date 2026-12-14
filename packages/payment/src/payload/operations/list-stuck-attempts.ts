import type { PayloadRequest } from "payload";

import type { Logger } from "@nexload-sdk/logger";
import type { Money } from "@nexload-sdk/persian";

import { touchRow, transition } from "@nexload-sdk/payload-db";

import type { AdapterDescriptor } from "../../adapter/types.js";
import type { AttemptStatus } from "../../core/status.js";

import { type StoredAttempt } from "../attempts/attempt-api.js";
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

type Stored = StoredAttempt & { updatedAt: string; createdAt: string };

/** Statuses the reconciler asks the provider about. */
const WAITING: readonly AttemptStatus[] = ["redirected", "verifying"];

async function findAttempts(req: PayloadRequest, where: Record<string, unknown>, limit: number): Promise<Stored[]> {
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
 * Expires up to `limit` gateway `created` attempts past their `expiresAt` (the customer never
 * reached the provider), each with a conditional transition so a concurrent start or attach wins
 * cleanly. Returns how many this call expired. Card-to-card attempts never expire by TTL: the
 * customer may be mid-transfer, so they end only by submit, withdraw, review or invoice cancel.
 */
async function expireCreated(req: PayloadRequest, now: Date, limit: number): Promise<number> {
  const stale = await findAttempts(
    req,
    {
      and: [
        { status: { equals: "created" } },
        { "methodSnapshot.type": { not_equals: CARD_TO_CARD_TYPE } },
        { expiresAt: { less_than: now.toISOString() } },
      ],
    },
    limit,
  );
  let expired = 0;

  for (const attempt of stale) {
    if (await transition<AttemptStatus>(req, ATTEMPTS_SLUG, attempt.id, "created", { status: "expired" })) expired += 1;
  }

  return expired;
}

/**
 * `listStuckAttempts` (spec 7.6): attempts in `redirected` / `verifying` untouched for longer than
 * their own adapter's `timing.reconcileAfterMs`, oldest first, up to `limit`. `pastVerifyDeadline`
 * says the provider's verify window (`verifyDeadlineMs`) has elapsed too, counted from `createdAt`:
 * a retry moves `updatedAt`, which must not push the window back. Each row carries the
 * method's mode and raw sealed credentials blob, read in one query. Types the plugin no longer
 * registers are skipped. An attempt whose method was deleted (nothing to call the provider with) is
 * not returned: its `updatedAt` is touched so the oldest-first scan reaches newer attempts next pass,
 * and it is logged as an error for an admin.
 *
 * First it expires gateway `created` attempts past `expiresAt` directly; those are never returned.
 */
export async function listStuckAttempts(
  req: PayloadRequest,
  input: { limit: number },
  options: ListStuckAttemptsOptions,
): Promise<{ attempts: StuckAttempt[] }> {
  const now = new Date();
  const expired = await expireCreated(req, now, input.limit);
  const perType = await Promise.all(
    options.methodTypes.map((descriptor) =>
      findAttempts(
        req,
        {
          and: [
            { status: { in: [...WAITING] } },
            { "methodSnapshot.type": { equals: descriptor.type } },
            { updatedAt: { less_than: new Date(now.getTime() - descriptor.timing.reconcileAfterMs).toISOString() } },
          ],
        },
        input.limit,
      ),
    ),
  );
  const descriptors = new Map(options.methodTypes.map((descriptor) => [descriptor.type, descriptor]));
  const oldest = perType
    .flat()
    .sort((a, b) => new Date(a.updatedAt).getTime() - new Date(b.updatedAt).getTime())
    .slice(0, input.limit);
  const methods = await readMethodRows(
    req,
    oldest.map((attempt) => relationId(attempt.method)).filter((id): id is string => id !== undefined),
  );
  const attempts: StuckAttempt[] = [];
  let methodMissing = 0;

  for (const attempt of oldest) {
    const descriptor = descriptors.get(attempt.methodSnapshot.type) as AdapterDescriptor;
    const methodId = relationId(attempt.method);
    const method = methodId === undefined ? undefined : methods.get(methodId);

    if (!method) {
      methodMissing += 1;
      // Touch it, or it keeps its oldest-first slot and starves newer stuck attempts.
      await touchRow(req, ATTEMPTS_SLUG, attempt.id, WAITING);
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
      mode: method.mode,
      sealedCredentials: method.sealedCredentials,
      pastVerifyDeadline: new Date(attempt.createdAt).getTime() < now.getTime() - descriptor.timing.verifyDeadlineMs,
      createdAt: new Date(attempt.createdAt).toISOString(),
    });
  }

  if (methodMissing > 0 || expired > 0) {
    options.logger.info({ event: "payment.reconcile.scanned", expired, stuck: attempts.length, methodMissing }, "Stuck attempts listed");
  }

  return { attempts };
}
