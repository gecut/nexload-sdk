import assert from "node:assert/strict";
import { cpSync, mkdirSync, mkdtempSync, realpathSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { after, test } from "node:test";
import { fileURLToPath } from "node:url";

import ts from "typescript";

// A package that emits declarations and has this package installed. It sees the built entries only,
// so a type that no entry exports cannot be named here. It lives outside the repository and holds a
// copy, because TypeScript reaches the types behind a link, or in a parent folder, by relative path.
const packageDirectory = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const consumerDirectory = realpathSync(mkdtempSync(path.join(tmpdir(), "payload-operations-consumer-")));
after(() => rmSync(consumerDirectory, { force: true, recursive: true }));
const installDirectory = path.join(consumerDirectory, "node_modules/@nexload-sdk/payload-operations");
mkdirSync(installDirectory, { recursive: true });
cpSync(path.join(packageDirectory, "dist"), path.join(installDirectory, "dist"), { recursive: true });
cpSync(path.join(packageDirectory, "package.json"), path.join(installDirectory, "package.json"));
symlinkSync(realpathSync(path.join(packageDirectory, "node_modules/zod")), path.join(consumerDirectory, "node_modules/zod"), "junction");
writeFileSync(path.join(consumerDirectory, "package.json"), JSON.stringify({ name: "consumer", type: "module" }));

const setup = `
import { defineCMSOperations, operation, safe, toResult } from "@nexload-sdk/payload-operations";
import { createOperationsClient } from "@nexload-sdk/payload-operations/client";
import { z } from "zod";

const client = createOperationsClient({
  baseURL: "https://cms.example.com/api",
  operations: defineCMSOperations({
    buy: operation({
      errors: { SOLD_OUT: { data: z.object({ left: z.number() }), message: "Sold out", status: 409 } },
      input: z.void(),
      output: z.object({ id: z.string() }),
    }),
    ping: operation({ input: z.void(), output: z.string() }),
  }),
});
`;

/** Compiles a module of the consumer and returns its messages and its declarations. */
function compile(code) {
  const file = path.join(consumerDirectory, "module.ts");
  writeFileSync(file, `${setup}${code}\n`);

  const program = ts.createProgram([file], {
    declaration: true,
    emitDeclarationOnly: true,
    module: ts.ModuleKind.ESNext,
    moduleResolution: ts.ModuleResolutionKind.Bundler,
    skipLibCheck: true,
    strict: true,
    target: ts.ScriptTarget.ES2022,
    types: [],
  });
  let declarations = "";
  program.emit(undefined, (name, text) => {
    declarations += text;
  });

  return {
    declarations,
    messages: ts.getPreEmitDiagnostics(program)
      .map(({ messageText }) => ts.flattenDiagnosticMessageText(messageText, "\n")),
  };
}

for (const [name, code, expected] of [
  ["toResult", "export async function cached() { \"use cache\"; return toResult(client.buy()); }", /CMSOperationResult<\{\s*id: string;\s*\}, .*"SOLD_OUT"/su],
  ["toResult of an operation without errors", "export const cached = () => toResult(client.ping());", /import\("@nexload-sdk\/payload-operations"\)\.CMSOperationResult<string, /u],
  ["toResult of a promise that does not name its errors", "export const cached = () => toResult(Promise.resolve(1));", /import\("@nexload-sdk\/payload-operations"\)\.CMSOperationResult<number, /u],
  ["a call", "export const buy = () => client.buy();", /import\("@nexload-sdk\/payload-operations"\)\.CMSOperationPromise<\{\s*id: string;\s*\}, .*"SOLD_OUT"/su],
  ["a call of an operation without errors", "export const ping = () => client.ping();", /CMSOperationPromise<string, never>/u],
  ["the client", "export const getClient = () => client;", /InferOperationsClient</u],
  ["safe", "export const tried = () => safe(client.buy());", /CMSSafeResult<\{\s*id: string;\s*\}, .*"SOLD_OUT"/su],
]) {
  test(`a package that emits declarations can export a function that returns ${name}`, () => {
    const { declarations, messages } = compile(code);

    assert.deepEqual(messages, []);
    assert.match(declarations, expected);
  });
}
