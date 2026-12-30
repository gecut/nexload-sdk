import type { SmsRuntime } from "./runtime.js";

export type ImmediateRecord = Parameters<SmsRuntime["cms"]["recordImmediate"]>[0];

export type ImmediateLog = {
  /** Stores the record. Resolves when the write ended or `waitMs` passed. Never rejects. */
  record(input: ImmediateRecord): Promise<void>;
  /** Resolves when every write that `record` left behind has ended. */
  flush(): Promise<void>;
};

/** Writes that may go on after `sendNow` answered. Each one holds its record in memory. */
const MAX_LEFT_BEHIND = 100;

/** Whether `write` ends within `ms`. */
async function endsWithin(write: Promise<void>, ms: number): Promise<boolean> {
  if (ms === 0) return false;

  let timer: ReturnType<typeof setTimeout> | undefined;

  try {
    return await Promise.race([
      write.then(() => true),
      new Promise<boolean>((resolve) => {
        timer = setTimeout(() => resolve(false), ms);
      }),
    ]);
  } finally {
    clearTimeout(timer);
  }
}

/**
 * The log of immediate sends. The SMS is out when it is written, so the caller waits at most `waitMs` for the write
 * (`Infinity`: until it ends), and a write that fails is logged and fails nothing else. A longer write goes on in the
 * background. When `MAX_LEFT_BEHIND` of them do, the next caller waits for its own write, which ends at the deadline of
 * `callCms` at the latest.
 */
export function createImmediateLog(runtime: Pick<SmsRuntime, "callCms" | "cms" | "log">, waitMs: number): ImmediateLog {
  const leftBehind = new Set<Promise<void>>();

  async function store(input: ImmediateRecord): Promise<void> {
    try {
      await runtime.callCms((signal) => runtime.cms.recordImmediate(input, { signal }));
    } catch (error) {
      // The send already happened: a missing log row must not fail it.
      runtime.log.error({ event: "sms.immediate.record_failed", template: input.template, err: error, outcome: "failure" }, "Could not record the immediate SMS");
    }
  }

  return {
    async record(input) {
      const write = store(input);

      if (waitMs === Infinity) return write;
      if (await endsWithin(write, waitMs)) return;
      if (leftBehind.size >= MAX_LEFT_BEHIND) return write;

      leftBehind.add(write);
      void write.then(() => leftBehind.delete(write));
    },
    async flush() {
      await Promise.all(leftBehind);
    },
  };
}
