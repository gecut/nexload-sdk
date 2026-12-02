import { buildConfig } from "payload";

import { afterCommitPlugin, runAfterCommit } from "../../dist/index.mjs";

export async function createAfterCommitConfig({
  db,
  logger,
  failAfterRegister = false,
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
    ],
    hooks: {
      afterChange,
    },
  };

  const config = await buildConfig({
    secret: "x".repeat(32),
    db,
    collections: [orders],
    plugins: [afterCommitPlugin({ logger })],
  });

  return { config, ran };
}
