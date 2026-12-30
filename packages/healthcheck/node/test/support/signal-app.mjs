// A small app that signals.test.mjs starts as its own process: node signal-app.mjs <scenario>
import { createHealthManager } from "@nexload-sdk/healthcheck";

import { nodeRuntimeAdapter } from "../../dist/index.js";

const create = (shutdownSignals) => createHealthManager({
  service: { name: "test" },
  runtime: nodeRuntimeAdapter(),
  shutdownSignals,
});

const drainOnce = () => {
  process.once("SIGTERM", () => {
    setTimeout(() => {
      console.log("drained");
      process.exit(0);
    }, 100);
  });
};

/** Like the signal libraries that clean up and end the process only when they hold the last listener. */
const endWhenLast = () => {
  const listener = () => {
    if (process.listeners("SIGTERM").length !== 1) return;

    console.log("cleaned up");
    process.off("SIGTERM", listener);
    process.kill(process.pid, "SIGTERM");
  };
  process.on("SIGTERM", listener);
};

/** Runs the garbage collector until the condition holds. A WeakRef keeps its target until the end of the current job. */
const collect = async (condition) => {
  for (let round = 0; round < 20 && !condition(); round += 1) {
    await new Promise((resolve) => { setImmediate(resolve); });
    globalThis.gc();
  }
};

const scenarios = {
  tracked: () => create(["SIGTERM"]),
  "three-managers": () => [1, 2, 3].map(() => create(["SIGTERM", "SIGINT"])),
  "no-option": () => create(),
  "drain-before": () => {
    drainOnce();

    return create(["SIGTERM"]);
  },
  "drain-after": () => {
    const health = create(["SIGTERM"]);
    drainOnce();

    return health;
  },
  "last-listener-before": () => {
    endWhenLast();

    return create(["SIGTERM"]);
  },
  "last-listener-after": () => {
    const health = create(["SIGTERM"]);
    endWhenLast();

    return health;
  },
  "dropped-managers": async () => {
    const first = (() => {
      const managers = Array.from({ length: 50 }, () => create(["SIGTERM"]));

      return new WeakRef(managers[0]);
    })();
    await collect(() => first.deref() === undefined);
    console.log(first.deref() === undefined ? "collected" : "kept");
  },
  "gc-with-living-manager": async () => {
    const health = create(["SIGTERM"]);
    // Shows that the collector had the chance to take everything that nothing holds.
    const loose = (() => new WeakRef({}))();
    await collect(() => loose.deref() === undefined);
    console.log(loose.deref() === undefined ? "collected" : "kept");
    process.on("SIGTERM", () => {
      console.log(`shuttingDown ${health.isShuttingDown()}`);
      process.exit(0);
    });
  },
};

globalThis.kept = await scenarios[process.argv[2]]();
setInterval(() => {}, 1_000);
console.log("ready");
