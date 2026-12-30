import type { PayloadRequest } from "payload";

import type { Logger } from "@nexload-sdk/logger";
import type { Money } from "@nexload-sdk/persian";

import { claimLease, claimLeases, endLease, withTransaction } from "@nexload-sdk/payload-db";

import { modeOf, type StoredAttempt } from "../attempts/attempt-api.js";
import { ATTEMPTS_SLUG } from "../collections/attempts.js";
import { INVOICES_SLUG } from "../collections/invoices.js";
import { TASKS_SLUG } from "../collections/tasks.js";
import { readMoney, type StoredInvoice } from "../invoices/invoice-api.js";
import { readMethodRows } from "../methods/method-rows.js";
import { onTaskFailed, withdrawalOf } from "../tasks/finish.js";
import { isAccepted, type StoredTask, type TaskKind, type TaskStatus } from "../tasks/queue.js";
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
  /** What the provider said when it accepted the task. Missing when it has not, `{}` when it said nothing. */
  previousResult?: unknown;
};

/** Claims in a row without a report after which a task fails: its worker dies or CMS refuses its report each time. */
const MAX_UNREPORTED_CLAIMS = 20;
const REPORT_MISSING = "REPORT_MISSING";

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

/** The invoices of `attempts` by id, with the fields that say whether a task is still wanted. */
async function loadInvoices(req: PayloadRequest, attempts: readonly StoredAttempt[]): Promise<Map<string, Pick<StoredInvoice, "delivery" | "paidAttempt">>> {
  if (attempts.length === 0) return new Map();

  const found = await req.payload.find({
    collection: INVOICES_SLUG as never,
    where: { id: { in: attempts.map((attempt) => attempt.invoice) } },
    select: { delivery: true, paidAttempt: true } as never,
    limit: 0,
    pagination: false,
    depth: 0,
    req,
    overrideAccess: true,
  });

  return new Map((found.docs as unknown as StoredInvoice[]).map((invoice) => [String(invoice.id), invoice]));
}

type Lease = { claimedAt: string; logger: Logger };

/**
 * Fails a task that this call has claimed, with `lastError` and in one transaction with `then`. One that cannot be
 * written keeps its lease and comes again.
 */
async function endClaimed(req: PayloadRequest, task: StoredTask, lastError: string, lease: Lease, then?: (failed: StoredTask) => Promise<void>): Promise<void> {
  const fields = { taskId: String(task.id), kind: task.kind, tries: task.tries, code: lastError };

  try {
    const failed = await withTransaction(req, async () => {
      const row = await endLease<TaskStatus, StoredTask>(req, TASKS_SLUG, task.id, lease.claimedAt, { status: "failed", lastError, claims: 0 });

      if (row) await then?.(row);

      return row;
    });

    if (!failed) return;
    if (then) lease.logger.warn({ event: "payment.task.failed", ...fields, outcome: "failure" }, "Payment task failed for good");
    else lease.logger.info({ event: "payment.task.withdrawn", ...fields, outcome: "success" }, "Payment task ended without a call, because nobody needs it any more");
  } catch (error) {
    // Handled: the other tasks of the claim still go out, and this one comes back after its lease.
    lease.logger.error({ event: "payment.task.end_failed", err: error, ...fields, outcome: "retry" }, "Could not end the payment task; it comes back after its lease");
  }
}

/** Leaves out the claimed tasks that nobody wants any more (`withdrawalOf`) and ends them, without an event. */
async function dropUnwanted(req: PayloadRequest, claimed: readonly StoredTask[], attempts: ReadonlyMap<string, StoredAttempt>, lease: Lease): Promise<StoredTask[]> {
  const invoices = await loadInvoices(req, [...attempts.values()]);
  const wanted: StoredTask[] = [];

  for (const task of claimed) {
    const attempt = attempts.get(String(task.attempt));
    const invoice = attempt && invoices.get(String(attempt.invoice));
    // A cancel that the provider accepted runs on there, so its answer still counts.
    const isRunning = task.kind === "cancel" && isAccepted(task);
    const reason = attempt && invoice && !isRunning ? withdrawalOf(task, attempt, invoice) : undefined;

    if (reason) await endClaimed(req, task, reason, lease);
    else wanted.push(task);
  }

  return wanted;
}

/**
 * `claimTasks` (spec 7.6): picks up to `limit` tasks that are `queued`, or `claimed` with a lease
 * older than `leaseMs` (the worker that held it stopped), and due, oldest first, and claims them with one
 * conditional update so two workers never hold one task. A task still inside its retry backoff
 * (`runAfter` in the future) is not picked. Each claimed task carries what the worker
 * needs to run the adapter: the attempt's type, mode, authority, `providerRef` and payable amount, and the method's
 * sealed credentials blob (never opened here), and the `claimedAt` of its lease, which
 * `reportTask` checks so only the current lease holder's report counts. A task whose method was deleted is still
 * returned, with `sealedCredentials: null`, so the worker reports it failed.
 *
 * Two kinds of tasks end here instead of going out: one that was claimed `MAX_UNREPORTED_CLAIMS` times without a report
 * fails with `REPORT_MISSING` and `onTaskFailed`, and one that nobody wants any more fails without an event.
 */
export async function claimTasks(req: PayloadRequest, input: { limit: number; leaseMs: number }, options: { logger: Logger }): Promise<{ tasks: ClaimedTask[] }> {
  const now = new Date();
  const leaseCutoff = new Date(now.getTime() - input.leaseMs);
  const lease = { claimedAt: now.toISOString(), logger: options.logger };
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
  const rows = candidates.docs as unknown as StoredTask[];
  const isLost = (task: StoredTask) => (task.claims ?? 0) >= MAX_UNREPORTED_CLAIMS;

  for (const task of rows.filter(isLost)) {
    if (await claimLease(req, TASKS_SLUG, task.id, now, leaseCutoff)) {
      await endClaimed(req, task, REPORT_MISSING, lease, (failed) => onTaskFailed(req, failed, REPORT_MISSING));
    }
  }

  // A row that is not among the won ones went to another worker.
  const won = new Set(await claimLeases(req, TASKS_SLUG, rows.filter((task) => !isLost(task)), now, leaseCutoff, { counter: "claims" }));
  const claimed = rows.filter((task) => won.has(task.id));
  const attempts = await loadAttempts(req, claimed.map((task) => task.attempt));
  const methodIds = [...attempts.values()].map((attempt) => relationId(attempt.method)).filter((id): id is string => id !== undefined);
  const methods = await readMethodRows(req, methodIds);
  const tasks: ClaimedTask[] = [];

  for (const task of await dropUnwanted(req, claimed, attempts, lease)) {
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
      claimedAt: lease.claimedAt,
      ...(isAccepted(task) ? { previousResult: task.result ?? {} } : {}),
    });
  }

  return { tasks };
}
