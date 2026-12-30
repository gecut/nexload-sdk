import { setImmediate } from "node:timers/promises";

/** Moves the mock clock of a test on, and lets the promises run after each step. */
export async function advance(t, ms, step = 10) {
  for (let left = ms; left > 0; left -= step) {
    t.mock.timers.tick(Math.min(step, left));
    await setImmediate();
  }
}
