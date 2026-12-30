import { spawn } from "node:child_process";
import { once } from "node:events";
import { rm } from "node:fs/promises";
import { createRequire } from "node:module";
import { setTimeout as sleep } from "node:timers/promises";
import { fileURLToPath } from "node:url";

const app = fileURLToPath(new URL("../../", import.meta.url));
const next = createRequire(import.meta.url).resolve("next/dist/bin/next");

const BUILD_LIMIT_MS = 90_000;
const START_LIMIT_MS = 20_000;
const STOP_LIMIT_MS = 10_000;

const running = new Set();

// A test that fails or is cancelled can leave a process here.
process.on("exit", () => {
  for (const child of running) killGroup(child);
});
// Without a listener a signal ends this process before the event above.
for (const signal of ["SIGINT", "SIGTERM"]) process.once(signal, () => process.exit(1));

/** Nothing of the shell reaches the app, so a site or CMS address there cannot hide a missing one. */
function baseEnv() {
  const names = ["PATH", "HOME", "TMPDIR"].filter((name) => process.env[name] !== undefined);

  return { ...Object.fromEntries(names.map((name) => [name, process.env[name]])), NEXT_TELEMETRY_DISABLED: "1" };
}

/** Next.js starts workers of its own, so each command leads a process group that ends as a whole. */
function killGroup({ pid }) {
  try {
    process.kill(-pid, "SIGKILL");
  } catch (error) {
    if (error.code !== "ESRCH") throw error;
  }
}

function runNext(args, env) {
  const child = spawn(process.execPath, [next, ...args], { cwd: app, detached: true, env: { ...baseEnv(), ...env }, stdio: ["ignore", "pipe", "pipe"] });
  let output = "";

  running.add(child);
  for (const stream of [child.stdout, child.stderr]) stream.setEncoding("utf8").on("data", (text) => { output += text; });

  const closed = once(child, "close").then(([code, signal]) => {
    running.delete(child);

    return { code, signal };
  });

  return { child, closed, output: () => output };
}

/** Runs `next build` from an empty `.next` and without any value of the environment. Resolves to its output. */
export async function buildApp() {
  await rm(new URL("../../.next", import.meta.url), { force: true, recursive: true });

  const { child, closed, output } = runNext(["build"], {});
  const limit = setTimeout(() => killGroup(child), BUILD_LIMIT_MS);
  const { code, signal } = await closed.finally(() => clearTimeout(limit));

  if (code !== 0) throw new Error(`next build ended with ${signal ?? code}\n${output()}`);

  return output();
}

/** Reads every 100 ms until the value is accepted. At the limit it rejects with the last value. */
export async function until(read, accept, limitMs = 10_000) {
  const end = performance.now() + limitMs;

  for (;;) {
    const value = await read();

    if (accept(value)) return value;
    if (performance.now() >= end) throw new Error(`not accepted within ${limitMs} ms: ${JSON.stringify(value)}`);

    await sleep(100);
  }
}

/** Starts `next start` on a free port. Not on 127.0.0.1: Next.js then sends each rewrite of proxy.ts as a request to itself. */
export async function startWeb(env = {}) {
  const { child, closed, output } = runNext(["start", "--hostname", "localhost", "--port", "0"], env);
  const isEnded = () => child.exitCode !== null || child.signalCode !== null;

  async function stop(signal = "SIGTERM") {
    if (!isEnded()) child.kill(signal);

    const limit = setTimeout(() => killGroup(child), STOP_LIMIT_MS);

    return closed.finally(() => clearTimeout(limit));
  }

  const readUrl = () => /http:\/\/localhost:\d+/u.exec(output())?.[0];

  try {
    await until(() => readUrl() && /Ready in/u.test(output()), (isReady) => isReady || isEnded(), START_LIMIT_MS);
    if (isEnded()) throw new Error("next start ended");
  } catch (error) {
    await stop("SIGKILL");
    throw new Error(`${error.message}\n${output()}`, { cause: error });
  }

  const url = readUrl();

  return {
    url,
    /** Redirects are not followed. React's marks between two texts are taken out. */
    async get(path, init) {
      const response = await fetch(new URL(path, url), { redirect: "manual", signal: AbortSignal.timeout(10_000), ...init });

      return { headers: response.headers, status: response.status, text: (await response.text()).replaceAll("<!-- -->", "") };
    },
    log: output,
    stop,
  };
}
