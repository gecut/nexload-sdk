import process from "node:process";

/** Writes one line for the test. It begins on a line of its own, because the schema push does not end its last one. */
export function say(type, fields = {}) {
  process.stdout.write(`\n${JSON.stringify({ type, ...fields })}\n`);
}

/**
 * Takes `process.exit` away, so only a process that has nothing left to do can end. When it ends, it says how often
 * somebody called the function, and what `report` gives.
 */
export function endByItself(report) {
  let exitCalls = 0;

  process.exit = () => {
    exitCalls += 1;
  };
  process.on("exit", () => say("exit", { exitCalls, ...report() }));
}

/** The lines of the log that a test reads. */
export const logged = (entries) => entries.map(({ event, level, messageIds }) => ({ event, level, messageIds }));

/** The input of the order with this number. Each one has its own phone number. */
export const orderInput = (number) => ({ code: `order-${number}`, phone: `0912${String(number).padStart(7, "0")}` });
