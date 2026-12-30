import type { PayloadRequest } from "payload";

import type { Money } from "@nexload-sdk/persian";

import { claimLease } from "@nexload-sdk/payload-db";

import { modeOf, type StoredAttempt } from "../attempts/attempt-api.js";
import { ATTEMPTS_SLUG } from "../collections/attempts.js";
import { TASKS_SLUG } from "../collections/tasks.js";
import { readMoney } from "../invoices/invoice-api.js";
import { readMethodRows } from "../methods/method-rows.js";
import { type StoredTask, type TaskKind } from "../tasks/queue.js";
import { relationId } from "./start-attempt.js";

export type ClaimedTask = {
  taskId: string;
  kind: TaskKind;
  attemptId: string;
  methodType: string;
  mode: "sandbox" | "live";
  sealedCredentials: string | null;
  authority: string;
  providerRef?: Record<string, unknown>;
  payable: Money;
  payload: unknown;
  tries: number;
  updatedAt: string;
  /** The lease this claim holds; `reportTask` must send it back. */
  claimedAt: string;
};

/** Attempts by id, in one query. */
export async function loadAttempts(req: PayloadRequest, ids: readonly (string | number)[]): Promise<Map<string, StoredAttempt>> {
  if (ids.length === 0) return new Map();

  const found = await req.payload.find({
    collection: ATTEMPTS_SLUG as never,
    where: { id: { in: [...ids] } },
    limit: 0,
    pagination: false,
    depth: 0,
    req,
    overrideAccess: true,
  });

  return new Map((found.docs as unknown as StoredAttempt[]).map((attempt) => [String(attempt.id), attempt]));
}

/**
 * `claimTasks` (spec 7.6): picks up to `limit` tasks that are `queued`, or `claimed` with a lease
 * older than `leaseMs` (the worker that held it stopped), and due, oldest first, and claims each with a
 * conditional update so two workers never hold one task. A task still inside its retry backoff
 * (`runAfter` in the future) is not picked. Each claimed task carries what the worker
 * needs to run the adapter: the attempt's type, mode, authority, `providerRef` and payable amount, and the method's
 * sealed credentials blob (never opened here), and the `claimedAt` of its lease, which
 * `reportTask` checks so only the current lease holder's report counts. A task whose method was deleted is still
 * returned, with `sealedCredentials: null`, so the worker reports it failed.
 */
export async function claimTasks(req: PayloadRequest, input: { limit: number; leaseMs: number }): Promise<{ tasks: ClaimedTask[] }> {
  const now = new Date();
  const leaseCutoff = new Date(now.getTime() - input.leaseMs);
  const candidates = await req.payload.find({
    collection: TASKS_SLUG as never,
    where: {
      and: [
        { or: [{ status: { equals: "queued" } }, { and: [{ status: { equals: "claimed" } }, { claimedAt: { less_than: leaseCutoff.toISOString() } }] }] },
        { runAfter: { less_than_equal: now.toISOString() } },
      ],
    },
    sort: "createdAt",
    limit: input.limit,
    pagination: false,
    depth: 0,
    req,
    overrideAccess: true,
  });
  const claimed: StoredTask[] = [];

  for (const task of candidates.docs as unknown as StoredTask[]) {
    // Losing a claim means another worker took the task: skip it.
    if (await claimLease(req, TASKS_SLUG, task.id, now, leaseCutoff)) claimed.push(task);
  }

  const attempts = await loadAttempts(req, claimed.map((task) => task.attempt));
  const methodIds = [...attempts.values()].map((attempt) => relationId(attempt.method)).filter((id): id is string => id !== undefined);
  const methods = await readMethodRows(req, methodIds);
  const tasks: ClaimedTask[] = [];

  for (const task of claimed) {
    const attempt = attempts.get(String(task.attempt));

    if (!attempt) continue;

    const methodId = relationId(attempt.method);
    const method = methodId === undefined ? undefined : methods.get(methodId);

    tasks.push({
      taskId: String(task.id),
      kind: task.kind,
      attemptId: String(attempt.id),
      methodType: attempt.methodSnapshot.type,
      mode: modeOf(attempt, method ?? { mode: "live" }),
      sealedCredentials: method?.sealedCredentials ?? null,
      authority: attempt.authority ?? "",
      ...(attempt.providerRef ? { providerRef: attempt.providerRef } : {}),
      payable: readMoney(attempt.payableAmount),
      payload: task.payload ?? {},
      tries: task.tries,
      updatedAt: new Date(task.updatedAt).toISOString(),
      claimedAt: now.toISOString(),
    });
  }

  return { tasks };
}
