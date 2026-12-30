import { setImmediate } from "node:timers/promises";

import { buildConfig, getPayload, handleEndpoints } from "payload";
import { z } from "zod";

import { createOperationsClient } from "../../dist/client/index.js";
import { defineCMSOperations, operation } from "../../dist/contract/index.js";
import { createPayloadEndpoints } from "../../dist/server/index.js";

export const allowedOrigin = "https://app.example.com";

const baseURL = "http://localhost:3000/api";
const buyer = { email: "buyer@example.com", password: "secret-password-123" };

const operations = defineCMSOperations({
  orders: {
    create: operation({
      errors: {
        OUT_OF_STOCK: {
          data: z.object({
            available: z.number(),
          }),
          message: "Item is out of stock",
          status: 400,
        },
      },
      input: z.object({
        item: z.string().optional(),
        orderId: z.string(),
        quantity: z.number().int().positive().optional(),
      }),
      output: z.object({
        orderId: z.string(),
      }),
    }),
    ping: operation({ input: z.void(), output: z.void() }),
  },
});

const noteOperations = defineCMSOperations({
  orders: {
    note: operation({
      input: z.object({ text: z.string() }),
      output: z.object({ length: z.number() }),
    }),
  },
});

const hiddenOperations = defineCMSOperations({
  archive: operation({ input: z.object({}), output: z.object({ archived: z.boolean() }) }),
});

const access = { default: ({ req }) => Boolean(req.user) };

const endpoints = [
  ...createPayloadEndpoints({
    access,
    handlers: {
      orders: {
        create: async ({ errors, input, req }) => {
          if (input.quantity !== undefined && input.quantity > 10) {
            throw errors.OUT_OF_STOCK({ data: { available: 3 } });
          }

          return req.payload.create({
            collection: "orders",
            data: {
              item: input.item ?? "standard-item",
              orderId: input.orderId,
              quantity: input.quantity ?? 1,
            },
            overrideAccess: false,
            req,
          });
        },
        ping: () => undefined,
      },
    },
    operations,
  }),
  // The same base path as the first set, with a limit of its own.
  ...createPayloadEndpoints({
    access,
    handlers: { orders: { note: ({ input }) => ({ length: input.text.length }) } },
    maxBodyBytes: 64,
    operations: noteOperations,
  }),
  // The base path is also the slug of a collection, so Payload looks for these paths in the collection.
  ...createPayloadEndpoints({
    access,
    basePath: "/orders",
    handlers: { archive: () => ({ archived: true }) },
    operations: hiddenOperations,
  }),
];

/**
 * Boots Payload on the database of `db` with an auth collection, an `orders` collection and three endpoint sets.
 * `fetch` answers through Payload's own router, as a host does, and `wire` keeps each response that it gave.
 * `key` separates the instance from the others of the process. `destroy` ends Payload and drops the schema on Postgres;
 * the caller removes the file of a SQLite database.
 */
export async function createOperationsFixture ({ db, key }) {
  const config = await buildConfig({
    collections: [
      { auth: true, fields: [], slug: "users" },
      {
        access: {
          create: ({ req: { user } }) => Boolean(user),
          read: () => true,
        },
        fields: [
          { name: "orderId", required: true, type: "text" },
          { name: "item", type: "text" },
          { name: "quantity", type: "number" },
        ],
        slug: "orders",
      },
    ],
    cors: [allowedOrigin],
    db,
    endpoints,
    secret: "test-secret-must-be-at-least-32-chars-long!",
    typescript: { autoGenerate: false },
  });

  // The schema push prints a spinner whose first characters are not ASCII. When the test runner reads them in one
  // piece with a test result, it takes them for the next result and fails the file. A plain line between them prevents
  // that. The runner sends a result before the next immediate, so the line comes after it.
  await setImmediate();
  process.stdout.write("Booting the operations fixture\n");

  const payload = await getPayload({ config, key });

  const { token } = await createBuyer(payload).catch(async (error) => {
    // The caller has no `destroy` yet.
    await destroyPayload(payload);
    throw error;
  });
  const wire = [];

  const fetch = async (url, init) => {
    const response = await handleEndpoints({
      config: payload.config,
      payloadInstanceCacheKey: key,
      request: new Request(url, init),
    });

    wire.push({
      headers: response.headers,
      status: response.status,
      text: await response.clone().text(),
    });

    return response;
  };

  return {
    baseURL,
    client: createOperationsClient({ baseURL, fetch, operations }),
    destroy: () => destroyPayload(payload),
    fetch,
    payload,
    token,
    wire,
  };
}

async function createBuyer (payload) {
  await payload.create({ collection: "users", data: buyer });

  return payload.login({ collection: "users", data: buyer });
}

/** Ends Payload, then drops the schema of a Postgres boot. The pool stays usable after `payload.destroy()`. */
async function destroyPayload (payload) {
  const { pool, schemaName } = payload.db;

  await payload.destroy();

  // A transaction that a test left open blocks the drop: fail instead of waiting for it.
  if (pool) {
    await pool.query(`SET lock_timeout = '10s'; DROP SCHEMA "${schemaName}" CASCADE`);
  }
}
