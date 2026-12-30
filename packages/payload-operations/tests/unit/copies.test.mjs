import assert from "node:assert/strict";
import { cpSync, mkdirSync, mkdtempSync, rmSync } from "node:fs";
import path from "node:path";
import { after, test } from "node:test";
import { fileURLToPath, pathToFileURL } from "node:url";

import { z } from "zod";

import { createOperationsClient } from "../../dist/client/index.js";
import { defineCMSOperations, operation } from "../../dist/contract/index.js";
import { CMSOperationError, isCMSOperationError, isDefinedError, safe } from "../../dist/errors/index.js";
import { createPayloadEndpoints } from "../../dist/server/index.js";
import { postEndpoint } from "./helpers.mjs";

// A second copy of the package, as a package manager installs it for a dependency with another
// version range. It lives inside node_modules, so that its peers resolve as they do for the first.
const packageDirectory = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const cacheDirectory = path.join(packageDirectory, "node_modules/.cache");
mkdirSync(cacheDirectory, { recursive: true });
const copyDirectory = mkdtempSync(path.join(cacheDirectory, "copy-"));
after(() => rmSync(copyDirectory, { force: true, recursive: true }));
cpSync(path.join(packageDirectory, "dist"), path.join(copyDirectory, "dist"), { recursive: true });
cpSync(path.join(packageDirectory, "package.json"), path.join(copyDirectory, "package.json"));

const importCopy = (entry) => import(pathToFileURL(path.join(copyDirectory, "dist", entry, "index.js")).href);
const copyB = {
  contract: await importCopy("contract"),
  errors: await importCopy("errors"),
};

const contractOfCopyB = copyB.contract.defineCMSOperations({
  greet: copyB.contract.operation({
    errors: { E: { message: "Refused", status: 409 } },
    input: z.object({ name: z.string() }),
    output: z.object({ message: z.string() }),
  }),
});
const createErrorOfCopyB = () => new copyB.errors.CMSOperationError({
  code: "E",
  defined: true,
  message: "Refused",
  status: 409,
});

test("the second copy is a separate module instance", () => {
  assert.notEqual(copyB.errors.CMSOperationError, CMSOperationError);
  assert.equal(createErrorOfCopyB() instanceof CMSOperationError, false);
});

test("a contract of a second copy is accepted by the contract, the client and the server", async () => {
  assert.doesNotThrow(() => defineCMSOperations({ nested: contractOfCopyB }));

  const client = createOperationsClient({
    baseURL: "https://cms.example.com/api",
    fetch: async () => Response.json({ message: "hello" }),
    operations: contractOfCopyB,
  });
  assert.deepEqual(await client.greet({ name: "a" }), { message: "hello" });

  assert.doesNotThrow(() => createPayloadEndpoints({
    access: { default: () => true },
    handlers: { greet: async () => ({ message: "hello" }) },
    operations: contractOfCopyB,
  }));
});

test("an error of a second copy is recognised", async () => {
  const errorOfCopyB = createErrorOfCopyB();

  assert.equal(isCMSOperationError(errorOfCopyB), true);
  assert.equal(isDefinedError(errorOfCopyB), true);
  assert.equal(isDefinedError(errorOfCopyB, "E"), true);
  assert.deepEqual(await safe(Promise.reject(errorOfCopyB)), [errorOfCopyB, undefined, true]);
});

test("a handler that throws a defined error of a second copy answers with that error", async () => {
  const endpoints = createPayloadEndpoints({
    access: { default: () => true },
    handlers: {
      greet: async () => {
        throw createErrorOfCopyB();
      },
    },
    operations: contractOfCopyB,
  });
  const post = postEndpoint(endpoints, "/operations/greet");
  const response = await post.handler({
    headers: new Headers({ "content-type": "application/json" }),
    payload: { config: {} },
    text: async () => JSON.stringify({ name: "a" }),
    user: null,
  });

  assert.equal(response.status, 409);
  assert.deepEqual(await response.json(), { code: "E", defined: true, message: "Refused", status: 409 });
});

test("an error of a second copy that a plugin raises while the body loads reaches the caller unchanged", async () => {
  const errorOfCopyB = createErrorOfCopyB();
  const response = new Response("{}");
  response.json = () => Promise.reject(errorOfCopyB);
  const client = createOperationsClient({
    baseURL: "https://cms.example.com/api",
    fetch: async () => response,
    operations: {
      greet: operation({ input: z.undefined(), output: z.object({}) }),
    },
  });

  await assert.rejects(client.greet(undefined), (error) => error === errorOfCopyB);
});
