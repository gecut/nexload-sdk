import type { PayloadRequest } from "payload";

import { TASKS_SLUG } from "../collections/tasks.js";

export type TaskKind = "deliver" | "cancel" | "update";

/** The failure code of a wrong amount, and `payload.reason` of the cancel that the engine queues for it. */
export const MISMATCH = "AMOUNT_MISMATCH";

/** Inserts a `queued` `payment-tasks` row on the request's transaction and returns its id. API's worker runs it. */
export async function queueTask(req: PayloadRequest, kind: TaskKind, attemptId: string | number, payload: Record<string, unknown>): Promise<string> {
  const doc = (await req.payload.create({
    collection: TASKS_SLUG as never,
    data: { kind, attempt: attemptId, status: "queued", tries: 0, payload } as never,
    req,
    overrideAccess: true,
    depth: 0,
  })) as unknown as { id: string | number };

  return String(doc.id);
}

export type TaskStatus = "queued" | "claimed" | "succeeded" | "failed";

/** A `payment-tasks` row as Payload returns it at depth 0. */
export type StoredTask = {
  id: string | number;
  kind: TaskKind;
  attempt: string | number;
  payload?: Record<string, unknown> | null;
  status: TaskStatus;
  claimedAt?: string | null;
  tries: number;
  /** Claims since the last report. Null, on a row from before the column, counts as 0. */
  claims?: number | null;
  /** Reports that the provider accepted the task and is not done. Null counts as 0. */
  polls?: number | null;
  lastError?: string | null;
  /** While the task is `queued`: the last such answer of the provider. */
  result?: unknown;
  createdAt: string;
  updatedAt: string;
};

/** The longest time that a task waits before it may be claimed again. */
export const MAX_TASK_DELAY_MS = 6 * 60 * 60_000;

/** The `error` of a report that says: the provider accepted the task, and its answer is not final. */
export const PENDING = "PENDING";

/**
 * Whether the provider accepted the task. From then on an error is an unknown outcome, so only a final answer
 * ends it. A row from before `polls` says it only in `lastError`.
 */
export const isAccepted = (task: StoredTask): boolean => (task.polls ?? 0) > 0 || task.lastError === PENDING;

/** Loads a task row by id, or undefined when there is none. */
export async function loadTask(req: PayloadRequest, taskId: string | number): Promise<StoredTask | undefined> {
  const found = await req.payload.find({
    collection: TASKS_SLUG as never,
    where: { id: { equals: taskId } },
    limit: 1,
    pagination: false,
    depth: 0,
    req,
    overrideAccess: true,
  });

  return found.docs[0] as unknown as StoredTask | undefined;
}

/** The refund a task works for, when it carries one (provider `cancel` / `update` / `refund` from an admin refund). */
export function refundIdOf(task: StoredTask): string | undefined {
  const id = task.payload?.refundId;

  return typeof id === "string" ? id : undefined;
}
