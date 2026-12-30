import { generateKeyPairSync, randomBytes } from "node:crypto";
import path from "node:path";
import process from "node:process";
import { setImmediate } from "node:timers/promises";

import { afterCommitPlugin, runAfterCommit, withTransaction } from "@nexload-sdk/payload-hooks";
import { createPayloadEndpoints } from "@nexload-sdk/payload-operations/server";
import { createRevalidator } from "@nexload-sdk/payload-revalidate";
import { mockSmsDescriptor } from "@nexload-sdk/sms";
import { enqueueSms, smsPlugin } from "@nexload-sdk/sms/payload";
import { sqliteAdapter } from "@payloadcms/db-sqlite";
import { buildConfig, getPayload, handleEndpoints } from "payload";

import { listen, orderOperations, readBody, smsTemplates } from "./shared.mjs";

// `production` pushes no schema, and with any other value Payload opens the reload socket of Next.js.
process.env.NODE_ENV = "test";
// Without this, a second CMS in one process gets no tables: Payload pushes the same schema only once.
process.env.PAYLOAD_FORCE_DRIZZLE_PUSH = "true";

/** Payload's own lines go where the lines of the packages go. */
function payloadLogger(logger) {
  return {
    options: { level: "warn" },
    destination: {
      write(line) {
        const { err, msg } = JSON.parse(line);

        logger.warn({ event: "lifecycle.payload.logged", err }, msg);
      },
    },
  };
}

/** Without an adapter Payload warns at each start. */
const noEmail = () => ({ name: "none", defaultFromAddress: "shop@lifecycle.example", defaultFromName: "Shop", sendEmail: async () => {} });

/** Creates an order and queues its message in one transaction. */
const placeOrder = ({ input, req }) => withTransaction(req, async () => {
  const order = await req.payload.create({ collection: "orders", data: { code: input.code }, req });

  await enqueueSms(req, { template: "order-placed", to: input.phone, tokens: { token: input.code } });

  return { id: String(order.id) };
});

/** The CMS half: Payload on SQLite with the plugins, behind an HTTP server. Each new order runs `callback` in the background. */
export async function startCms({ callback = async () => {}, directory, logger, webUrl }) {
  const keys = generateKeyPairSync("x25519", { publicKeyEncoding: { type: "spki", format: "pem" }, privateKeyEncoding: { type: "pkcs8", format: "pem" } });
  const serviceToken = randomBytes(32).toString("base64url");
  const counts = { callbacks: 0 };
  const revalidator = createRevalidator({ url: webUrl, secret: randomBytes(32).toString("hex"), logger });
  const orderHooks = revalidator.hooks("orders", { tags: ({ doc }) => [`order:${doc.code}`] });

  function registerCallback({ doc, operation, req }) {
    if (operation === "create") {
      runAfterCommit(req, `order:${doc.id}`, async () => {
        await callback(doc);
        counts.callbacks += 1;
      }, { background: true });
    }

    return doc;
  }

  const config = await buildConfig({
    secret: randomBytes(32).toString("hex"),
    typescript: { autoGenerate: false },
    // A test needs no network.
    telemetry: false,
    email: noEmail,
    logger: payloadLogger(logger),
    db: sqliteAdapter({ client: { url: `file:${path.join(directory, "cms.sqlite")}` }, transactionOptions: {} }),
    collections: [{
      slug: "orders",
      fields: [{ name: "code", type: "text", required: true }],
      hooks: { afterChange: [registerCallback, ...orderHooks.afterChange], afterDelete: orderHooks.afterDelete },
    }],
    endpoints: createPayloadEndpoints({ operations: orderOperations, access: { default: () => true }, handlers: { orders: { place: placeOrder } } }),
    plugins: [
      afterCommitPlugin({ logger }),
      smsPlugin({
        sealPublicKey: keys.publicKey, serviceToken, isAdmin: () => false, providerTypes: [mockSmsDescriptor], templates: smsTemplates, logger,
        // A run on a busy machine must not end a message before its next try.
        retry: { baseDelayMs: 100 },
      }),
    ],
  });

  // The schema push prints a spinner. The runner of a test that boots Payload itself could read its first characters as a
  // test result, and a plain line between the two prevents that.
  await setImmediate();
  process.stdout.write("Booting the CMS\n");

  const key = `lifecycle-${randomBytes(6).toString("hex")}`;
  const payload = await getPayload({ config, key });

  await payload.create({ collection: "sms-providers", data: { type: "mock", title: "Mock", isActive: true, credentialsInput: { apiKey: "mock-key" } } });

  const server = await listen(async (incoming, outgoing) => {
    try {
      const body = await readBody(incoming);
      const request = new Request(new URL(incoming.url, "http://127.0.0.1"), { method: incoming.method, headers: incoming.headers, ...(body.length > 0 && { body }) });
      const response = await handleEndpoints({ config: payload.config, payloadInstanceCacheKey: key, request });

      outgoing.writeHead(response.status, Object.fromEntries(response.headers)).end(Buffer.from(await response.arrayBuffer()));
    } catch (err) {
      // The last place that sees it. A client that has gone away ends here too.
      logger.error({ event: "lifecycle.request.failed", err, outcome: "failure" }, "The CMS could not answer a request");
      outgoing.destroy();
    }
  });

  return { url: server.url, payload, revalidator, privateKey: keys.privateKey, serviceToken, counts, closeServer: server.close };
}
