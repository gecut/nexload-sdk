import { isCMSOperationError } from "@nexload-sdk/payload-operations/errors";

import type { SmsRuntime } from "./runtime.js";

import { isSmsError } from "../core/errors.js";

export type ReportInput = Parameters<SmsRuntime["cms"]["reportMessage"]>[0];

export type PendingReports = {
  /**
   * Reports a result to CMS. Resolves to the status CMS stored, or to `gone` when the message was deleted. Any other failure
   * keeps the result, in place of an older one of the same message, and rejects. A final result is also kept when the answer
   * says that it was not applied (`isStillNeeded`).
   */
  send(input: ReportInput): Promise<{ status: string } | "gone">;
  /** The kept result of a message. */
  get(messageId: string): ReportInput | undefined;
  /**
   * Reports the kept results again. Resolves to `false` while one of them failed at least once, but fewer than
   * `BLOCKING_FAILURES` times: CMS may be down, so the caller takes no new work whose result it could not report either. Never
   * rejects.
   *
   * It ends at the first such failure, and the next call starts with another result. With `last` no call follows: it goes on
   * to the others, those that failed least first. In both cases it ends after `MAX_FAILED_REPORTS` failures.
   */
  flush(options?: { last?: boolean }): Promise<boolean>;
  /** The ids of the messages whose result is kept. */
  ids(): string[];
};

/** Results kept at most. */
const MAX_PENDING = 100;
/** Failures after which a result no longer holds up new work: then the reason is most likely this one message. */
const BLOCKING_FAILURES = 5;
/** Failed reports after which a series of them ends, because each one can take the whole deadline of a CMS call. */
export const MAX_FAILED_REPORTS = 3;

/**
 * Answers of the operations client that the provider data can cause: it does not fit the schema or JSON, it is too large, or
 * CMS failed to store it (a database refuses some text), which the client sees as an internal error.
 */
const DATA_REFUSALS: ReadonlySet<string> = new Set(["INPUT_VALIDATION_FAILED", "BAD_REQUEST", "PAYLOAD_TOO_LARGE", "INTERNAL_SERVER_ERROR"]);

/**
 * Reports a result to CMS. The provider has accepted a `sent` message, so when CMS refuses the report and the provider data can
 * be the reason (`DATA_REFUSALS`), it is reported once more without it. Any other failure goes to the caller, because the data
 * does not change it: the message is gone, CMS gave no answer (a timeout here or in the client, a lost connection), or it
 * refuses every call.
 */
async function report(runtime: Pick<SmsRuntime, "callCms" | "cms" | "log">, input: ReportInput): Promise<{ status: string }> {
  try {
    return await runtime.callCms((signal) => runtime.cms.reportMessage(input, { signal }));
  } catch (error) {
    if (input.result.outcome !== "sent" || input.result.providerData === undefined || !isCMSOperationError(error) || !DATA_REFUSALS.has(error.code)) throw error;

    runtime.log.warn({ event: "sms.message.report_retried", messageId: input.messageId, err: error, outcome: "retry" }, "CMS refused the SMS report; reporting again without the provider data");

    const { providerData: _dropped, ...result } = input.result;

    return runtime.callCms((signal) => runtime.cms.reportMessage({ ...input, result }, { signal }));
  }
}

/**
 * Whether a result is needed after CMS answered with the stored status. CMS ignores a report under an old claim, for example
 * when it renewed the claim but its answer did not arrive. The message is then handed out again, and only this result tells the
 * worker that no provider call is needed. A `failed` one is not needed for a queued message: an admin may want a new try.
 */
function isStillNeeded({ result }: ReportInput, status: string): boolean {
  if (result.outcome === "sent") return status === "claimed" || status === "queued";

  return result.outcome === "failed" && status === "claimed";
}

/**
 * The results of a worker that CMS did not store. A result that is forgotten gets its message sent again when the lease runs
 * out, so it stays in memory until CMS answers. An entry holds ids and the result, never tokens or a receptor.
 */
export function createPendingReports(runtime: Pick<SmsRuntime, "callCms" | "cms" | "log">): PendingReports {
  /** By message id. The first one waits longest for its next report. */
  const kept = new Map<string, { input: ReportInput; failures: number }>();

  /** Keeps a result behind the others, so one that always fails does not hold them up. */
  function keep(input: ReportInput, failures: number): void {
    kept.delete(input.messageId);
    kept.set(input.messageId, { input, failures });

    const [oldest] = kept.keys();

    if (kept.size <= MAX_PENDING || oldest === undefined) return;

    kept.delete(oldest);
    runtime.log.error({ event: "sms.report.dropped", messageId: oldest, limit: MAX_PENDING, outcome: "failure" }, "Too many SMS results wait for CMS; the oldest is dropped and its message may be sent again");
  }

  async function send(input: ReportInput): Promise<{ status: string } | "gone"> {
    try {
      const answer = await report(runtime, input);

      // CMS answered, so the failures before it say nothing about CMS now.
      if (isStillNeeded(input, answer.status)) keep(input, 0);
      else kept.delete(input.messageId);

      return answer;
    } catch (error) {
      if (isSmsError(error) && error.code === "MESSAGE_NOT_FOUND") {
        // An admin deleted the row: nothing to report to.
        kept.delete(input.messageId);
        runtime.log.debug({ event: "sms.message.report_gone", messageId: input.messageId }, "SMS result not reported: the message was deleted");

        return "gone";
      }

      keep(input, (kept.get(input.messageId)?.failures ?? 0) + 1);

      throw error;
    }
  }

  return {
    send,
    get: (messageId) => kept.get(messageId)?.input,
    ids: () => [...kept.keys()],
    async flush({ last = false } = {}) {
      const failed: { messageId: string; err: unknown }[] = [];
      // A copy: a report that fails moves its entry to the end of the map.
      const entries = [...kept.values()];

      // A result that failed often most likely fails again. It must not use up the failures before the others had their turn.
      if (last) entries.sort((a, b) => a.failures - b.failures);

      for (const { input } of entries) {
        try {
          await send(input);
        } catch (err) {
          failed.push({ messageId: input.messageId, err });
          if (failed.length === MAX_FAILED_REPORTS || (!last && (kept.get(input.messageId)?.failures ?? 0) < BLOCKING_FAILURES)) break;
        }
      }

      if (failed.length > 0) {
        runtime.log.warn({ event: "sms.report.repeat_failed", pending: kept.size, messageIds: failed.map(({ messageId }) => messageId), err: failed.at(-1)?.err, outcome: "retry" }, "CMS still does not take SMS results; they are reported again");
      }

      return [...kept.values()].every(({ failures }) => failures === 0 || failures >= BLOCKING_FAILURES);
    },
  };
}
