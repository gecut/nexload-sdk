import process from "node:process";
import { setImmediate } from "node:timers/promises";

import { buildConfig } from "payload";

import { afterCommitPlugin, runAfterCommit } from "../../dist/index.js";

export async function createAfterCommitConfig({
  db,
  logger,
  failAfterRegister = false,
  plugins = [],
}) {
  const ran = [];

  const afterChange = [
    ({ doc, req }) => {
      runAfterCommit(req, `order:${doc.id}`, () => {
        ran.push(`${doc.id}:${doc.status}`);
      });
    },
  ];

  if (failAfterRegister) {
    afterChange.push(({ doc }) => {
      if (doc.status === "fail") {
        throw new Error("later hook failed");
      }
    });
  }

  const orders = {
    slug: "orders",
    fields: [
      { name: "title", type: "text" },
      { name: "status", type: "text" },
      { name: "code", type: "text", unique: true },
    ],
    hooks: {
      afterChange,
    },
  };

  // The schema push prints a spinner whose first characters are not ASCII. When the test runner reads them in one
  // piece with a test result, it takes them for the next result and fails the file. A plain line between them prevents
  // that. The runner sends a result before the next immediate, so the line comes after it.
  await setImmediate();
  process.stdout.write("Booting the payload-hooks fixture\n");

  const config = await buildConfig({
    secret: "x".repeat(32),
    typescript: { autoGenerate: false },
    db,
    collections: [orders],
    plugins: [afterCommitPlugin({ logger }), ...plugins],
  });

  return { config, ran };
}
