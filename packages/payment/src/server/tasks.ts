import { z } from "zod";

import type { Money } from "@nexload-sdk/persian";

import { adapterErrorFields } from "@nexload-sdk/plugin-kit/api";

import type { AdapterContext, InvoiceItem, PaymentAdapter, TaskResult } from "../adapter/types.js";

import { InvoiceItemSchema, MoneySchema } from "../contract/schemas.js";
import { isPaymentError } from "../core/errors.js";
import { safeTaskResult, UnusableAnswerError } from "./report.js";
import { bump, contextFor, credentialsFor, isTimeout, type PassSummary, type ServerRuntime, withDeadline } from "./runtime.js";

type ClaimedTask = Awaited<ReturnType<ServerRuntime["cms"]["claimTasks"]>>["tasks"][number];
type ReportOutcome = "succeeded" | "failed" | "retry";

/** Upper bound on tasks claimed per pass; the lease caps it lower (see `taskBatch`). */
const TASK_BATCH = 20;

const DeliverPayloadSchema = z.object({ deliveredAt: z.iso.datetime(), invoiceNumber: z.string(), products: z.array(z.string()) });
const AmountPayloadSchema = z.object({ amount: MoneySchema.optional(), items: z.array(InvoiceItemSchema).optional() });

type TaskCall = { amount: Money; items?: InvoiceItem[]; run: (ctx: AdapterContext) => Promise<TaskResult> };

/**
 * Picks the adapter capability a task kind runs and reads its payload. Returns a string error code
 * when the task can never run (no capability, bad payload); the task then fails without a provider
 * call.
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
    default:
      return "METHOD_UNAVAILABLE";
  }
}

const asRecord = (value: unknown): Record<string, unknown> => (value !== null && typeof value === "object" ? (value as Record<string, unknown>) : {});

type TaskReport = { outcome: ReportOutcome; error?: string; result?: Record<string, unknown> };

/**
 * Runs one claimed task against its provider. `succeeded` and `failed` are final; `pending` and a
 * thrown or timed-out call are `retry` (CMS fails a task that the provider never accepted once it reaches its max
 * tries). A task that cannot be sent at all fails, but not after the provider accepted it: the work goes on there, and a
 * failed refund would free its amount for another one.
 */
async function runTask(runtime: ServerRuntime, task: ClaimedTask): Promise<TaskReport> {
  const provider = task.methodType;
  const fields = { taskId: task.taskId, kind: task.kind, attemptId: task.attemptId, provider, attempt: task.tries + 1 };
  const previous = readPrevious(task);
  const refuse = (error: string): TaskReport => {
    if (!previous) return { outcome: "failed", error };
    // Handled: the task is queued again with backoff, until the setup is right.
    runtime.log.error(
      { event: "payment.provider.task_blocked", ...fields, code: error, outcome: "retry" },
      "The provider accepted this task, but it cannot be asked about it; check the adapter and the credentials",
    );

    return { outcome: "retry", error };
  };
  const adapter = runtime.adapters.get(provider);

  if (!adapter) return refuse("METHOD_UNAVAILABLE");

  const call = taskCall(adapter, task);

  if (typeof call === "string") return refuse(call);

  let credentials: Record<string, unknown>;

  try {
    credentials = await credentialsFor(runtime, adapter, task.sealedCredentials);
  } catch (error) {
    // Handled: goes into the report of the task. A non-payment error may quote secret material, so only a code leaves.
    return refuse(isPaymentError(error) ? error.code : "INVALID_CREDENTIALS");
  }

  const startedAt = Date.now();

  const retry = (error: unknown): TaskReport => {
    const code = isTimeout(error) ? "GATEWAY_TIMEOUT" : "GATEWAY_ERROR";

    // Handled: the task is queued again with backoff.
    runtime.log.warn(
      { event: "payment.provider.task_failed", error: adapterErrorFields(error), ...fields, code, durationMs: Date.now() - startedAt, outcome: "retry" },
      "Provider task failed; it will be retried",
    );

    return { outcome: "retry", error: code };
  };
  let answer: TaskResult;

  try {
    answer = await withDeadline(runtime.adapterTimeoutMs, (signal) =>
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
            previous,
          },
          signal,
        ),
      ),
    );
  } catch (error) {
    return retry(error);
  }

  // Outside the `try`: an error while the answer is read must not look like a call that failed, which is sent again.
  const result = safeTaskResult(adapter, answer, runtime.log, fields);

  if (!result) return retry(new UnusableAnswerError());

  const durationMs = Date.now() - startedAt;
  const { status, ...reported } = result;

  if (status === "succeeded") {
    runtime.log.info({ event: "payment.provider.task_succeeded", ...fields, durationMs, outcome: "success" }, "Provider task succeeded");

    return { outcome: "succeeded", result: reported };
  }
  if (status === "pending") return { outcome: "retry", error: "PENDING", result: reported };

  runtime.log.warn(
    { event: "payment.provider.task_refused", ...fields, failureCode: result.failureCode, durationMs, outcome: "failure" },
    "Provider refused the task",
  );

  return { outcome: "failed", error: result.failureCode ?? "GATEWAY_ERROR", result: reported };
}

/** The stored answer of the provider as an adapter gets it, or undefined when the provider has not accepted the task. */
function readPrevious(task: ClaimedTask): NonNullable<AdapterContext["previous"]> | undefined {
  if (task.previousResult === undefined) return undefined;

  const { refNumber, failureCode, providerData } = asRecord(task.previousResult);

  return {
    ...(typeof refNumber === "string" ? { refNumber } : {}),
    ...(typeof failureCode === "string" ? { failureCode } : {}),
    ...(providerData === undefined ? {} : { providerData }),
  };
}

/** The longest time from the start of a task to the end of its report. */
export function taskCallMs(runtime: ServerRuntime): number {
  return runtime.adapterTimeoutMs + runtime.cmsTimeoutMs;
}

/**
 * Tasks per claim: as many as can each take the longest time and still all be reported inside the lease, with one to
 * spare for the claim itself.
 */
function taskBatch(runtime: ServerRuntime, leaseMs: number): number {
  return Math.min(TASK_BATCH, Math.max(1, Math.floor(leaseMs / taskCallMs(runtime)) - 1));
}

/**
 * One task pass: claims the due tasks under a lease (CMS keeps retrying ones out until their
 * backoff has run) and runs and reports each. A task whose report could arrive after the lease is not
 * started, because another worker may run it by then. Nor is the delivery of a payment that a task before it cancelled.
 * Those, and the ones left once `shouldStop` says so, stay claimed until their lease runs out; then CMS gives them out
 * again or ends them.
 */
export async function taskPass(runtime: ServerRuntime, leaseMs: number, shouldStop: () => boolean): Promise<PassSummary> {
  // Taken before the claim and from this machine, so the lease never seems longer than it is.
  const claimedAt = performance.now();
  const limit = taskBatch(runtime, leaseMs);
  const { tasks } = await runtime.callCms((signal) => runtime.cms.claimTasks({ limit, leaseMs }, { signal }));
  const counts: PassSummary["counts"] = { claimed: tasks.length };
  const cancelledAttempts = new Set<string>();
  let stored = 0;

  for (const task of tasks) {
    if (shouldStop()) {
      bump(counts, "abandoned");
      continue;
    }
    if (
      performance.now() - claimedAt + taskCallMs(runtime) > leaseMs ||
      (task.kind === "deliver" && cancelledAttempts.has(task.attemptId))
    ) {
      bump(counts, "skipped");
      continue;
    }

    const report = await runTask(runtime, task);

    if (task.kind === "cancel" && report.outcome === "succeeded") cancelledAttempts.add(task.attemptId);

    try {
      await runtime.callCms((signal) => runtime.cms.reportTask({ taskId: task.taskId, claimedAt: task.claimedAt, ...report }, { signal }));
      bump(counts, report.outcome);
      if (report.outcome !== "retry") stored += 1;
    } catch (error) {
      // Handled: the lease runs out and the task runs again, so provider task calls must be idempotent.
      bump(counts, "unreported");
      runtime.log.warn(
        { event: "payment.task.report_failed", err: error, taskId: task.taskId, kind: task.kind, outcome: "retry" },
        "Could not report the task result; it runs again once its lease expires",
      );
    }
  }

  return { counts, full: tasks.length >= limit, stored };
}
