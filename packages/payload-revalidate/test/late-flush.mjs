import process from "node:process";

import { createTestLogger } from "@nexload-sdk/logger/testing";

import { createRevalidator } from "../dist/index.js";
import { makeReq } from "./fake-request.mjs";

// A process of its own for `lane.test.mjs`. It never calls `process.exit`, so it ends when nothing holds it.
const [, , url, scenario] = process.argv;
// The output is for the test, so the log lines go nowhere.
const { logger } = createTestLogger();
const revalidator = createRevalidator({ url, secret: "s".repeat(32), logger });

revalidator.enqueue(makeReq(), { tags: ["first"] });

if (scenario !== "no-flush") {
  const isDelivered = await revalidator.flush({ timeoutMs: 300 });

  if (scenario === "change-after-flush") {
    revalidator.enqueue(makeReq(), { tags: ["second"] });
  }

  process.stdout.write(`flushed: ${isDelivered}\n`);
}
