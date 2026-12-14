import { z } from "zod";

import type { Money } from "@nexload-sdk/persian";

import type { AdapterContext, InvoiceItem, PaymentAdapter, TaskResult, VerifyResult } from "../adapter/types.js";

import { InvoiceItemSchema, MoneySchema } from "../contract/schemas.js";
import { isPaymentError } from "../core/errors.js";
import { adapterErrorFields, callCms, contextFor, credentialsFor, isTimeout, lacksVerifiedAmount, type ServerRuntime, toReport, withDeadline } from "./runtime.js";

export type WorkerOptions = {
  /** Time between passes. Default: the smallest `reconcileAfterMs` among registered adapters, floored at 30 s. */
  intervalMs?: number;
  /** How long a claimed task stays this worker's before another worker may take it. Default 120 s. */
  leaseMs?: number;
};

export type PaymentWorker = {
  /** Stops scheduling passes and resolves once a running pass has finished. */
  stop(): Promise<void>;
  /** Runs one reconcile pass and one task pass. Does nothing once the worker is stopped. */
  tick(): Promise<void>;
};

type Cms = ServerRuntime["cms"];
type StuckAttempt = Awaited<ReturnType<Cms["listStuckAttempts"]>>["attempts"][number];
type ClaimedTask = Awaited<ReturnType<Cms["claimTasks"]>>["tasks"][number];
type ReportOutcome = "succeeded" | "failed" | "retry";

const MIN_INTERVAL_MS = 30_000;
const DEFAULT_LEASE_MS = 120_000;
const RECONCILE_BATCH = 50;
/** Upper bound on tasks claimed per pass; the lease caps it lower (see `taskBatch`). */
const TASK_BATCH = 20;
/** A task that has run `tries` times waits `2^tries × 30 s` after its last report before it runs again. */
const BACKOFF_BASE_MS = 30_000;

const DeliverPayloadSchema = z.object({ deliveredAt: z.iso.datetime(), invoiceNumber: z.string(), products: z.array(z.string()) });
const AmountPayloadSchema = z.object({ amount: MoneySchema.optional(), items: z.array(InvoiceItemSchema).optional() });

function defaultIntervalMs(runtime: ServerRuntime): number {
  const thresholds = [...runtime.adapters.values()].map((adapter) => adapter.descriptor.timing.reconcileAfterMs);

  return Math.max(MIN_INTERVAL_MS, thresholds.length > 0 ? Math.min(...thresholds) : MIN_INTERVAL_MS);
}

function backoffElapsed(task: Pick<ClaimedTask, "tries" | "updatedAt">, now: number): boolean {
  if (task.tries <= 0) return true;

  return now >= Date.parse(task.updatedAt) + 2 ** task.tries * BACKOFF_BASE_MS;
}

type ReconcileOutcome = "recorded" | "window-missed" | "unresolved" | "adapter-missing" | "skipped";

/** How long past its verify deadline an unresolved attempt goes before every pass logs it as an error. */
const UNRESOLVED_ALERT_MS = 24 * 60 * 60 * 1000;

/** Asks the provider through `inquiry`, or `verify` when the adapter has none. Throws on failure or timeout. */
async function askProvider(runtime: ServerRuntime, adapter: PaymentAdapter, stuck: StuckAttempt): Promise<VerifyResult> {
  const credentials = await credentialsFor(runtime, adapter, stuck.sealedCredentials);
  const ask = (adapter.inquiry ?? adapter.verify).bind(adapter);

  return withDeadline(runtime.adapterTimeoutMs, (signal) =>
    ask(
      contextFor(
        runtime,
        adapter,
        {
          credentials,
          mode: stuck.mode,
          attempt: { id: stuck.attemptId, authority: stuck.authority as string, ...(stuck.providerRef ? { providerRef: stuck.providerRef } : {}) },
          amount: stuck.payable,
        },
        signal,
      ),
    ),
  );
}

/**
 * The provider gave no final answer (it threw, timed out, said pending, or reported success without
 * the amount). `retryable` changes no status and writes no verification row; it only moves the
 * attempt's `updatedAt`, so the oldest-first scan reaches newer attempts next pass.
 */
async function leaveUnresolved(runtime: ServerRuntime, adapter: PaymentAdapter, stuck: StuckAttempt, failureCode: string): Promise<ReconcileOutcome> {
  await callCms(runtime.cms.recordVerification({ attemptId: stuck.attemptId, result: { status: "retryable", failureCode } }));

  const ageMs = Date.now() - Date.parse(stuck.createdAt);

  if (ageMs > adapter.descriptor.timing.verifyDeadlineMs + UNRESOLVED_ALERT_MS) {
    runtime.log.error(
      { event: "payment.attempt.unresolved", attemptId: stuck.attemptId, provider: stuck.methodType, ageMs, outcome: "failure" },
      "Attempt still unresolved more than 24 h past its verify deadline; it needs an admin",
    );
  }

  return "unresolved";
}

/**
 * Reconciles one stuck attempt (spec 7.6). A `redirected` attempt goes through `beginVerify` first,
 * so the only verify path is `verifying → …`. A `redirected` attempt without inquiry and past the
 * provider's verify window fails with `VERIFY_WINDOW_MISSED` without a provider call: the customer
 * never came back, and the provider has reversed. Otherwise the provider is asked through
 * `inquiry` (or `verify`; a `verifying` attempt is always asked once more, since verify may already
 * have succeeded) and a final answer recorded. Anything else is recorded `retryable` and asked
 * again next pass. CMS failures propagate.
 */
async function reconcileAttempt(runtime: ServerRuntime, stuck: StuckAttempt): Promise<ReconcileOutcome> {
  const { attemptId, methodType: provider } = stuck;
  const adapter = runtime.adapters.get(provider);

  if (!adapter) {
    // Recorded `retryable`, which touches `updatedAt`, so this attempt does not keep its
    // oldest-first slot and starve newer stuck attempts while the API lacks the adapter.
    await callCms(runtime.cms.recordVerification({ attemptId, result: { status: "retryable", failureCode: "METHOD_UNAVAILABLE" } }));
    runtime.log.error(
      { event: "payment.attempt.adapter_missing", attemptId, provider, outcome: "failure" },
      "No adapter is registered for the stuck attempt's method type; it cannot be reconciled",
    );

    return "adapter-missing";
  }
  if (stuck.authority === undefined) return "skipped";

  if (stuck.status === "redirected") {
    const begun = await callCms(runtime.cms.beginVerify({ attemptId }));

    // Another request ended it meanwhile.
    if (begun.state === "final") return "skipped";

    if (!adapter.inquiry && stuck.pastVerifyDeadline) {
      await callCms(runtime.cms.recordVerification({ attemptId, result: { status: "failed", failureCode: "VERIFY_WINDOW_MISSED" } }));
      runtime.log.error(
        { event: "payment.attempt.verify_window_missed", attemptId, provider, outcome: "failure" },
        "Provider verify window passed without a verify; attempt failed, the provider has reversed the payment",
      );

      return "window-missed";
    }
  }

  const startedAt = Date.now();
  let result: VerifyResult;

  try {
    result = await askProvider(runtime, adapter, stuck);
  } catch (error) {
    // Handled: the outcome is unknown, so the attempt keeps its status for the next pass.
    runtime.log.warn(
      { event: "payment.provider.inquiry_failed", error: adapterErrorFields(error), attemptId, provider, durationMs: Date.now() - startedAt, outcome: "retry" },
      "Provider inquiry failed; attempt left for the next reconcile pass",
    );

    return leaveUnresolved(runtime, adapter, stuck, isTimeout(error) ? "GATEWAY_TIMEOUT" : "GATEWAY_ERROR");
  }

  if (lacksVerifiedAmount(result)) {
    runtime.log.error(
      { event: "payment.provider.verified_amount_missing", attemptId, provider, status: result.status, outcome: "retry" },
      "Provider reported success without the verified amount; attempt left for the next reconcile pass",
    );

    return leaveUnresolved(runtime, adapter, stuck, "VERIFIED_AMOUNT_MISSING");
  }
  if (result.status === "pending" || result.status === "retryable") return leaveUnresolved(runtime, adapter, stuck, result.failureCode ?? "PENDING");

  // Without inquiry this is `verify` asked without a callback: while the window is open, "not paid" may only mean
  // the customer is still on the provider's page, so it is not final. Past the window the answer stands.
  if (!adapter.inquiry && !stuck.pastVerifyDeadline && (result.status === "failed" || result.status === "cancelled")) {
    return leaveUnresolved(runtime, adapter, stuck, result.failureCode ?? "NOT_PAID");
  }

  await callCms(runtime.cms.recordVerification({ attemptId, result: toReport(adapter, result) }));

  return "recorded";
}

type TaskCall = { amount: Money; items?: InvoiceItem[]; run: (ctx: AdapterContext) => Promise<TaskResult> };

/**
 * Picks the adapter capability a task kind runs and reads its payload. Returns a string error code
 * when the task can never run (no capability, bad payload); the task then fails without a provider
 * call. `settle` has no adapter method: immediate settle lives inside `verify` (spec 7.2 step 8).
 */
function taskCall(adapter: PaymentAdapter, task: ClaimedTask): TaskCall | string {
  if (task.kind === "deliver") {
    const deliver = adapter.deliver?.bind(adapter);
    const parsed = DeliverPayloadSchema.safeParse(task.payload);

    if (!deliver) return "METHOD_UNAVAILABLE";
    if (!parsed.success) return "INVALID_TASK_PAYLOAD";

    const delivery = { deliveredAt: new Date(parsed.data.deliveredAt), invoiceNumber: parsed.data.invoiceNumber, products: parsed.data.products };

    return { amount: task.payable, run: (ctx) => deliver({ ...ctx, delivery }) };
  }

  const parsed = AmountPayloadSchema.safeParse(task.payload);

  if (!parsed.success) return "INVALID_TASK_PAYLOAD";

  const { amount, items } = parsed.data;

  switch (task.kind) {
    case "cancel": {
      const cancel = adapter.cancel?.bind(adapter);

      // A cancel queued by CMS itself (amount mismatch, late success) carries the amount the provider
      // verified; one without an amount cancels the whole payment.
      return cancel ? { amount: amount ?? task.payable, run: cancel } : "METHOD_UNAVAILABLE";
    }
    case "update": {
      const update = adapter.update?.bind(adapter);

      if (!update) return "METHOD_UNAVAILABLE";
      if (!amount || !items) return "INVALID_TASK_PAYLOAD";

      return { amount, items, run: update };
    }
    case "refund": {
      const refund = adapter.refund?.bind(adapter);

      if (!refund) return "METHOD_UNAVAILABLE";
      if (!amount) return "INVALID_TASK_PAYLOAD";

      return { amount: task.payable, run: (ctx) => refund({ ...ctx, refund: { amount } }) };
    }
    default:
      return "METHOD_UNAVAILABLE";
  }
}

/** The task result CMS stores; provider data is redacted by the adapter first. */
function taskReportResult(adapter: PaymentAdapter, result: TaskResult): Record<string, unknown> {
  return {
    ...(result.refNumber === undefined ? {} : { refNumber: result.refNumber }),
    ...(result.failureCode === undefined ? {} : { failureCode: result.failureCode }),
    ...(result.providerData === undefined ? {} : { providerData: adapter.redact(result.providerData) }),
  };
}

type TaskReport = { outcome: ReportOutcome; error?: string; result?: Record<string, unknown> };

/**
 * Runs one claimed task against its provider. `succeeded` and `failed` are final; `pending` and a
 * thrown or timed-out call are `retry` (CMS fails the task once it reaches its max tries).
 */
async function runTask(runtime: ServerRuntime, task: ClaimedTask): Promise<TaskReport> {
  const adapter = runtime.adapters.get(task.methodType);

  if (!adapter) return { outcome: "failed", error: "METHOD_UNAVAILABLE" };

  const call = taskCall(adapter, task);

  if (typeof call === "string") return { outcome: "failed", error: call };

  let credentials: Record<string, unknown>;

  try {
    credentials = await credentialsFor(runtime, adapter, task.sealedCredentials);
  } catch (error) {
    // Handled: reported as the task's failure. A non-payment error may quote secret material, so only a code leaves.
    return { outcome: "failed", error: isPaymentError(error) ? error.code : "INVALID_CREDENTIALS" };
  }

  const provider = task.methodType;
  const startedAt = Date.now();
  const fields = { taskId: task.taskId, kind: task.kind, attemptId: task.attemptId, provider, attempt: task.tries + 1 };

  try {
    const result = await withDeadline(runtime.adapterTimeoutMs, (signal) =>
      call.run(
        contextFor(
          runtime,
          adapter,
          {
            credentials,
            mode: task.mode,
            attempt: { id: task.attemptId, ...(task.authority ? { authority: task.authority } : {}), ...(task.providerRef ? { providerRef: task.providerRef } : {}) },
            amount: call.amount,
            items: call.items,
          },
          signal,
        ),
      ),
    );
    const durationMs = Date.now() - startedAt;
    const reported = taskReportResult(adapter, result);

    if (result.status === "succeeded") {
      runtime.log.info({ event: "payment.provider.task_succeeded", ...fields, durationMs, outcome: "success" }, "Provider task succeeded");

      return { outcome: "succeeded", result: reported };
    }
    if (result.status === "pending") return { outcome: "retry", error: "PENDING", result: reported };

    runtime.log.warn(
      { event: "payment.provider.task_refused", ...fields, failureCode: result.failureCode, durationMs, outcome: "failure" },
      "Provider refused the task",
    );

    return { outcome: "failed", error: String(result.failureCode ?? "GATEWAY_ERROR"), result: reported };
  } catch (error) {
    const code = isTimeout(error) ? "GATEWAY_TIMEOUT" : "GATEWAY_ERROR";

    // Handled: the task is queued again with backoff.
    runtime.log.warn(
      { event: "payment.provider.task_failed", error: adapterErrorFields(error), ...fields, code, durationMs: Date.now() - startedAt, outcome: "retry" },
      "Provider task failed; it will be retried",
    );

    return { outcome: "retry", error: code };
  }
}

type PassCounts = Record<string, number>;

function bump(counts: PassCounts, key: string): void {
  counts[key] = (counts[key] ?? 0) + 1;
}

/** One reconcile pass over the stuck attempts CMS lists. A failure on one attempt does not stop the rest. */
async function reconcilePass(runtime: ServerRuntime): Promise<PassCounts> {
  const { attempts } = await callCms(runtime.cms.listStuckAttempts({ limit: RECONCILE_BATCH }));
  const counts: PassCounts = { scanned: attempts.length };

  for (const stuck of attempts) {
    try {
      bump(counts, await reconcileAttempt(runtime, stuck));
    } catch (error) {
      // Handled: the attempt stays stuck and the next pass tries it again.
      bump(counts, "errored");
      runtime.log.warn(
        { event: "payment.reconcile.attempt_failed", err: error, attemptId: stuck.attemptId, provider: stuck.methodType, outcome: "retry" },
        "Could not reconcile the attempt; it is retried next pass",
      );
    }
  }

  return counts;
}

/**
 * Tasks per claim: as many as can each take a full provider timeout and still all be reported
 * inside the lease, with one call to spare, so another worker never reclaims a task this pass holds.
 */
function taskBatch(runtime: ServerRuntime, leaseMs: number): number {
  return Math.min(TASK_BATCH, Math.max(1, Math.floor(leaseMs / runtime.adapterTimeoutMs) - 1));
}

/**
 * One task pass: claims tasks under a lease, runs those past their backoff and reports each. A
 * task still backing off stays claimed until its lease runs out, then is claimed again.
 */
async function taskPass(runtime: ServerRuntime, leaseMs: number): Promise<PassCounts> {
  const { tasks } = await callCms(runtime.cms.claimTasks({ limit: taskBatch(runtime, leaseMs), leaseMs }));
  const counts: PassCounts = { claimed: tasks.length };

  for (const task of tasks) {
    if (!backoffElapsed(task, Date.now())) {
      bump(counts, "backedOff");
      continue;
    }

    const report = await runTask(runtime, task);

    try {
      await callCms(runtime.cms.reportTask({ taskId: task.taskId, claimedAt: task.claimedAt, ...report }));
      bump(counts, report.outcome);
    } catch (error) {
      // Handled: the lease runs out and the task runs again, so provider task calls must be idempotent.
      bump(counts, "unreported");
      runtime.log.warn(
        { event: "payment.task.report_failed", err: error, taskId: task.taskId, kind: task.kind, outcome: "retry" },
        "Could not report the task result; it runs again once its lease expires",
      );
    }
  }

  return counts;
}

/** Runs one pass of `run` as a job: one summary on success (debug when idle), one error on failure. */
async function job(runtime: ServerRuntime, name: "reconcile" | "tasks", run: () => Promise<PassCounts>): Promise<void> {
  const startedAt = Date.now();

  try {
    const counts = await run();
    const idle = (counts.scanned ?? counts.claimed ?? 0) === 0;

    runtime.log[idle ? "debug" : "info"](
      { event: `payment.${name}.completed`, ...counts, durationMs: Date.now() - startedAt, outcome: "success" },
      name === "reconcile" ? "Reconcile pass completed" : "Task pass completed",
    );
  } catch (error) {
    // Outermost job boundary: log once; the next pass runs on schedule.
    runtime.log.error(
      { event: `payment.${name}.failed`, err: error, durationMs: Date.now() - startedAt, outcome: "failure" },
      name === "reconcile" ? "Reconcile pass failed" : "Task pass failed",
    );
  }
}

/**
 * `startWorker` (spec 7.6): every `intervalMs` runs a reconcile pass over stuck attempts and a task
 * pass over queued provider tasks, one pass at a time. Run one worker per deployment; a second is
 * wasteful, not harmful, because claims are leased.
 */
export function createWorker(runtime: ServerRuntime): (options?: WorkerOptions) => PaymentWorker {
  return (options = {}) => {
    const intervalMs = options.intervalMs ?? defaultIntervalMs(runtime);
    const leaseMs = options.leaseMs ?? DEFAULT_LEASE_MS;
    let stopped = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let running: Promise<void> = Promise.resolve();

    const pass = async () => {
      await job(runtime, "reconcile", () => reconcilePass(runtime));
      await job(runtime, "tasks", () => taskPass(runtime, leaseMs));
    };

    const tick = (): Promise<void> => {
      if (stopped) return running;

      running = running.then(() => (stopped ? undefined : pass()));

      return running;
    };

    const schedule = () => {
      timer = setTimeout(() => {
        void tick().then(() => {
          if (!stopped) schedule();
        });
      }, intervalMs);
    };

    schedule();
    runtime.log.info({ event: "payment.worker.started", intervalMs, leaseMs }, "Payment worker started");

    return {
      tick,
      async stop() {
        if (stopped) return running;

        stopped = true;
        clearTimeout(timer);
        await running;
        runtime.log.info({ event: "payment.worker.stopped" }, "Payment worker stopped");
      },
    };
  };
}
