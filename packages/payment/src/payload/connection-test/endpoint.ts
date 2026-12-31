import { addDataAndFileToRequest, type Endpoint, type PayloadRequest } from "payload";
import { z } from "zod";

import type { Logger } from "@nexload-sdk/logger";

import { adminAction, json } from "@nexload-sdk/plugin-kit/cms";
import { createSealer } from "@nexload-sdk/seal";

import type { AdapterDescriptor } from "../../adapter/types.js";

import { ModeSchema } from "../../contract/schemas.js";
import { isPaymentError } from "../../core/errors.js";
import { PAYMENT_SEAL_PURPOSE } from "../../core/seal.js";
import { readMethodRows } from "../methods/method-rows.js";
import { runConnectionTest } from "./run-test.js";

export type ConnectionTestEndpointOptions = {
  isAdmin: (req: PayloadRequest) => boolean;
  logger: Logger;
  methodTypes: readonly AdapterDescriptor[];
  sealPublicKey: string;
  serviceToken: string;
  /** Address of API's `handleConnectionTest` route. */
  url: string;
};

const BodySchema = z.object({
  id: z.union([z.string().min(1), z.number()]).nullish(),
  type: z.string(),
  mode: ModeSchema,
  /** The token that the browser sealed from what the admin typed. Without it the stored credentials are tested. */
  credentialsInput: z.string().nullish(),
});

/** The sealed credentials that `body` names: those of the form, or those that the method holds. A string is the 400 or 404 code. */
async function sealedOf(req: PayloadRequest, body: z.output<typeof BodySchema>, isSealed: (token: string) => Promise<boolean>): Promise<{ sealed: string } | string> {
  if (body.credentialsInput) return (await isSealed(body.credentialsInput)) ? { sealed: body.credentialsInput } : "INVALID_CREDENTIALS";
  if (body.id === null || body.id === undefined) return "CREDENTIALS_MISSING";

  const row = (await readMethodRows(req, [body.id])).get(String(body.id));

  if (!row) return "METHOD_NOT_FOUND";

  // Credentials of another type say nothing about this one.
  return row.sealedCredentials !== null && row.type === body.type ? { sealed: row.sealedCredentials } : "CREDENTIALS_MISSING";
}

/**
 * `POST /payment-methods/test-connection`: tests the credentials of the open form, also before it is saved. Payment
 * admins only. Answers 200 with a `ConnectionTestResult`, whatever the provider said. The body is
 * `{ id?, type, mode, credentialsInput? }`; refusals are 400 (`INVALID_INPUT`, `TEST_NOT_SUPPORTED`,
 * `INVALID_CREDENTIALS`, `CREDENTIALS_MISSING`), 403 and 404 (`METHOD_NOT_FOUND`).
 */
export function connectionTestEndpoint(options: ConnectionTestEndpointOptions): Endpoint {
  const { logger, methodTypes } = options;
  const sealer = createSealer({ publicKey: options.sealPublicKey, purpose: PAYMENT_SEAL_PURPOSE });
  const testable = new Set(methodTypes.filter(({ capabilities }) => capabilities.testConnection === true).map(({ type }) => type));
  const action = adminAction(
    { action: "test-connection", event: "payment.connection.test", idField: "methodId", label: "Connection test" },
    { isAdmin: options.isAdmin, logger, isRefusal: isPaymentError, statuses: {}, role: "a payment admin" },
    async (req) => {
      await addDataAndFileToRequest(req);

      const body = BodySchema.safeParse(req.data);
      const found = !body.success ? "INVALID_INPUT" : testable.has(body.data.type) ? await sealedOf(req, body.data, (token) => sealer.isSealed(token)) : "TEST_NOT_SUPPORTED";

      if (!body.success || typeof found === "string") {
        const code = typeof found === "string" ? found : "INVALID_INPUT";

        logger.debug({ event: "payment.connection.test_input_rejected", code }, "Connection test refused: invalid input");

        return json(code === "METHOD_NOT_FOUND" ? 404 : 400, { code });
      }

      const { type, mode } = body.data;

      return json(200, await runConnectionTest({ type, mode, sealedCredentials: found.sealed }, options));
    },
  );

  // On the collection and not on a document: a new method can be tested before its first save.
  return { ...action, path: "/test-connection" };
}
