import type { PayloadRequest, Where } from "payload";

import type { Logger } from "@nexload-sdk/logger";
import type { Money } from "@nexload-sdk/persian";

import { claimLeases } from "@nexload-sdk/payload-db";

import { modeOf, type StoredAttempt } from "../attempts/attempt-api.js";
import { ATTEMPTS_SLUG } from "../collections/attempts.js";
import { INVOICES_SLUG } from "../collections/invoices.js";
import { TASKS_SLUG } from "../collections/tasks.js";
import { endRowLease } from "../db/move-row.js";
import { withTransaction } from "../db/transactions.js";
import { readMoney, type StoredInvoice } from "../invoices/invoice-api.js";
import { readMethodRows } from "../methods/method-rows.js";
import { logWithdrawn, onTaskFailed, withdrawalOf } from "../tasks/finish.js";
import { isAccepted, MAX_TASK_DELAY_MS, type StoredTask, type TaskKind, type TaskStatus } from "../tasks/queue.js";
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

/**
 * Claims in a row without a report after which a task is lost: its worker dies or CMS refuses its report each time. It
 * fails, or, when the provider has accepted it, waits for the longest time.
 */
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

const taskFields = (task: StoredTask) => ({ taskId: String(task.id), kind: task.kind, tries: task.tries });

/**
 * Moves a task that this call has claimed to `data`, in one transaction with `then`, and returns whether it did, with
 * the answer of `then`. One that cannot be written keeps its lease and comes again.
 */
async function endClaimed(
  req: PayloadRequest,
  task: StoredTask,
  lease: Lease,
  data: { status: TaskStatus; lastError: string } & Record<string, unknown>,
  then?: (ended: StoredTask) => Promise<string | undefined>,
): Promise<{ withdrawal?: string } | undefined> {
  try {
    return await withTransaction(req, async () => {
      const row = await endRowLease<TaskStatus, StoredTask>(req, TASKS_SLUG, task.id, lease.claimedAt, { claims: 0, ...data });

      return row ? { withdrawal: await then?.(row) } : undefined;
    });
  } catch (error) {
    // Handled: the other tasks of the claim still go out, and this one comes back after its lease.
    lease.logger.error(
      { event: "payment.task.end_failed", err: error, ...taskFields(task), code: data.lastError, outcome: "retry" },
      "Could not end the payment task; it comes back after its lease",
    );

    return undefined;
  }
}

/**
 * Leaves out the claimed tasks that nobody wants any more (`withdrawalOf`) and ends them, without an event. `claimed`
 * holds the rows as they were before the claim.
 */
async function dropUnwanted(req: PayloadRequest, claimed: readonly StoredTask[], attempts: ReadonlyMap<string, StoredAttempt>, lease: Lease): Promise<StoredTask[]> {
  const invoices = await loadInvoices(req, [...attempts.values()]);
  const wanted: StoredTask[] = [];

  for (const task of claimed) {
    const attempt = attempts.get(String(task.attempt));
    const invoice = attempt && invoices.get(String(attempt.invoice));
    // A cancel that the provider accepted runs on there, so its answer still counts.
    const isRunning = task.kind === "cancel" && isAccepted(task);
    const reason = attempt && invoice && !isRunning ? withdrawalOf(task, attempt, invoice) : undefined;

    if (!reason) wanted.push(task);
    // An earlier claim without a report may have reached the provider, and so may a call that failed.
    else if (await endClaimed(req, task, lease, { status: "failed", lastError: reason })) logWithdrawn(lease.logger, task, reason, task.tries > 0 || (task.claims ?? 0) > 0);
  }

  return wanted;
}

/** The due tasks that `where` finds, oldest first: `queued`, or `claimed` with a lease that ran out. */
async function findDue(req: PayloadRequest, now: Date, leaseCutoff: Date, where: Where, limit: number): Promise<StoredTask[]> {
  const found = await req.payload.find({
    collection: TASKS_SLUG as never,
    where: {
      and: [
        { or: [{ status: { equals: "queued" } }, { and: [{ status: { equals: "claimed" } }, { claimedAt: { less_than: leaseCutoff.toISOString() } }] }] },
        { runAfter: { less_than_equal: now.toISOString() } },
        where,
      ],
    },
    sort: "createdAt",
    limit,
    pagination: false,
    depth: 0,
    req,
    overrideAccess: true,
  });

  return found.docs as unknown as StoredTask[];
}

/**
 * Ends the oldest lost task (`MAX_UNREPORTED_CLAIMS`). One per call, because its event waits for the host's handler
 * while the worker waits for its tasks. A task that the provider accepted has an unknown outcome, so it does not fail:
 * its refund keeps its amount, and the provider is asked again later.
 */
async function endLostTask(req: PayloadRequest, leaseMs: number, logger: Logger): Promise<void> {
  const now = new Date();
  const leaseCutoff = new Date(now.getTime() - leaseMs);
  const lease = { claimedAt: now.toISOString(), logger };
  const lost = await findDue(req, now, leaseCutoff, { claims: { greater_than_equal: MAX_UNREPORTED_CLAIMS } }, 1);
  // With the counter, so a report that arrives after the read keeps the task. Outside the transaction that ends it, so
  // one that cannot be ended waits for its lease.
  const won = await claimLeases(req, TASKS_SLUG, lost, now, leaseCutoff, { counter: "claims" });

  if (won.length === 0) return;

  const [task] = await dropUnwanted(req, lost, await loadAttempts(req, lost.map((row) => row.attempt)), lease);

  if (!task) return;

  const fields = { ...taskFields(task), code: REPORT_MISSING };

  if (isAccepted(task)) {
    const runAfter = new Date(now.getTime() + MAX_TASK_DELAY_MS).toISOString();
    // `lastError` changes here, so a row from before `polls` gets its first one.
    const polls = Math.max(task.polls ?? 0, 1);

    if (await endClaimed(req, task, lease, { status: "queued", lastError: REPORT_MISSING, claimedAt: null, runAfter, polls })) {
      logger.error(
        { event: "payment.task.report_missing", ...fields, outcome: "retry" },
        "The provider accepted this task, but no worker reports about it; it is asked again later",
      );
    }

    return;
  }

  const ended = await endClaimed(req, task, lease, { status: "failed", lastError: REPORT_MISSING }, (failed) => onTaskFailed(req, failed, REPORT_MISSING));

  if (ended?.withdrawal) logWithdrawn(logger, task, ended.withdrawal, true);
  else if (ended) logger.warn({ event: "payment.task.failed", ...fields, outcome: "failure" }, "Payment task failed for good");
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
 * Two kinds of tasks end here instead of going out. One that was claimed `MAX_UNREPORTED_CLAIMS` times without a report
 * fails with `REPORT_MISSING` and `onTaskFailed`, or is queued again when the provider had accepted it; each call ends
 * at most one of these. One that nobody wants any more fails without an event.
 */
export async function claimTasks(req: PayloadRequest, input: { limit: number; leaseMs: number }, options: { logger: Logger }): Promise<{ tasks: ClaimedTask[] }> {
  await endLostTask(req, input.leaseMs, options.logger);

  // Taken after the lost task, whose event can take seconds, so the tasks below get their whole lease.
  const now = new Date();
  const leaseCutoff = new Date(now.getTime() - input.leaseMs);
  const lease = { claimedAt: now.toISOString(), logger: options.logger };
  const rows = await findDue(req, now, leaseCutoff, { or: [{ claims: { less_than: MAX_UNREPORTED_CLAIMS } }, { claims: { exists: false } }] }, input.limit);
  // A row that is not among the won ones went to another worker.
  const won = new Set(await claimLeases(req, TASKS_SLUG, rows, now, leaseCutoff, { counter: "claims" }));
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
