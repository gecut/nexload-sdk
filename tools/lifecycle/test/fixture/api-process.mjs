import process from "node:process";
import { setTimeout as sleep } from "node:timers/promises";

import { createTestLogger } from "@nexload-sdk/logger/testing";

import { startApi } from "./api.mjs";
import { endByItself, logged, orderInput, say } from "./child.mjs";
import { LIMITS } from "./shared.mjs";

const { CMS_URL: cmsUrl, SEAL_PRIVATE_KEY: privateKey, SMS_SERVICE_TOKEN: serviceToken } = process.env;
const { logger, entries } = createTestLogger({ level: "warn" });
/** The receptors that the provider accepted a message for. */
const accepted = [];
let calls = 0;
let closing;

const { health, lifetime, orders, sms, worker } = startApi({
  cmsUrl, intervalMs: 50, logger, privateKey, serviceToken,
  async send({ receptor }) {
    calls += 1;
    // Long enough for the test to stop the CMS and to send the signal while this message is on its way.
    if (calls === 3) say("ready");
    await sleep(calls === 3 ? 500 : 20);
    accepted.push(receptor);

    return { status: "sent", messageId: `mock-${calls}` };
  },
});

endByItself(() => ({ accepted, log: logged(entries) }));

process.on("SIGTERM", () => {
  closing ??= (async () => {
    health.setShutdownState(true, "SIGTERM");
    await worker.stop({ timeoutMs: LIMITS.workers });
    await sms.flush();
    health.dispose();
  })();
});

for (let number = 1; number <= 10; number += 1) await orders.place(orderInput(number), { signal: lifetime.signal });
worker.start();
