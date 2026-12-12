import type { PayloadRequest } from "payload";

import { TASKS_SLUG } from "../collections/tasks.js";

export type TaskKind = "settle" | "deliver" | "cancel" | "update" | "refund";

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
  lastError?: string | null;
  updatedAt: string;
};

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
