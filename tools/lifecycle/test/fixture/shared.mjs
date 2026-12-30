import { createServer } from "node:http";

import { defineCMSOperations, operation } from "@nexload-sdk/payload-operations";
import { defineSmsTemplates, mockSmsDescriptor } from "@nexload-sdk/sms";
import { z } from "zod";

/** What the API and the CMS half both know. It imports no Payload code. */

/** The longest wait of each step of the shutdown, in milliseconds. */
export const LIMITS = { workers: 1_000, callbacks: 500, revalidator: 1_000 };

export const orderOperations = defineCMSOperations({
  orders: {
    place: operation({
      input: z.object({ code: z.string(), phone: z.string() }),
      output: z.object({ id: z.string() }),
    }),
  },
});

export const smsTemplates = defineSmsTemplates([mockSmsDescriptor], {
  "order-placed": { tokens: ["token"], providers: { mock: { template: "order-placed" } } },
});

/**
 * Listens on a free port of this machine. `close()` waits for the open requests and ends the connections that rest. All its
 * calls share one end.
 */
export async function listen(handler) {
  const server = createServer(handler);

  let closed;

  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));

  return {
    url: `http://127.0.0.1:${server.address().port}`,
    close: () => (closed ??= new Promise((resolve, reject) => {
      server.close((error) => (error ? reject(error) : resolve()));
    })),
  };
}

export async function readBody(request) {
  const chunks = [];

  for await (const chunk of request) chunks.push(chunk);

  return Buffer.concat(chunks);
}
