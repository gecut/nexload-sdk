import { spawn } from "node:child_process";
import { once } from "node:events";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const running = new Set();

// A test that fails or is cancelled can leave a process here.
process.on("exit", () => {
  for (const child of running) child.kill("SIGKILL");
});
// Without a listener a signal ends this process before the event above.
for (const signal of ["SIGINT", "SIGTERM"]) process.once(signal, () => process.exit(1));

/** Makes a folder for the database of one test, and removes it after the test. */
export async function temporaryDirectory(t) {
  const directory = await mkdtemp(path.join(tmpdir(), "lifecycle-"));

  t.after(() => rm(directory, { force: true, recursive: true }));

  return directory;
}

/**
 * Starts a file of this folder as a process of its own and reads the lines that it writes for the test. A process that is
 * still there after `limitMs` is killed, so its result has the signal `SIGKILL`.
 */
export function startChild(file, { args = [], command = process.execPath, commandArgs = [], env = {}, limitMs }) {
  const child = spawn(command, [...commandArgs, fileURLToPath(new URL(file, import.meta.url)), ...args], { env: { ...process.env, ...env }, stdio: ["ignore", "pipe", "pipe"] });
  const limit = setTimeout(() => child.kill("SIGKILL"), limitMs);
  const lines = [];
  const waiting = new Map();
  let output = "";
  let rest = "";
  let signalledAt;

  running.add(child);
  child.stdout.setEncoding("utf8").on("data", (text) => {
    output += text;

    const parts = (rest + text).split("\n");

    rest = parts.pop();
    for (const part of parts.filter((line) => line.startsWith('{"type":'))) {
      const line = JSON.parse(part);

      lines.push(line);
      waiting.get(line.type)?.(line);
    }
  });
  child.stderr.setEncoding("utf8").on("data", (text) => { output += text; });

  const ended = Promise.all([once(child, "exit").then((result) => [...result, performance.now()]), once(child, "close")])
    .then(([[code, signal, at]]) => ({ code, signal, msAfterSignal: at - signalledAt }))
    .finally(() => {
      clearTimeout(limit);
      running.delete(child);
    });

  return {
    /** Resolves to the exit code, the signal, and the time from the first signal of the test to the end. */
    ended,
    /** All lines of a type. */
    linesOf: (type) => lines.filter((line) => line.type === type),
    output: () => output,
    signal(name) {
      signalledAt ??= performance.now();
      child.kill(name);
    },
    /** Resolves to the first line of a type, and rejects when the process ends without it. */
    async waitFor(type) {
      const line = new Promise((resolve) => {
        waiting.set(type, resolve);
      });
      const found = lines.find((item) => item.type === type) ?? await Promise.race([line, ended]);

      if (found.type !== type) throw new Error(`The process ended with ${found.signal ?? found.code} before the line "${type}"\n${output}`);

      return found;
    },
  };
}
