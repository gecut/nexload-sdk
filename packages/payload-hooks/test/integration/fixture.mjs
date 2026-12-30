import process from "node:process";
import { setImmediate } from "node:timers/promises";

import { buildConfig } from "payload";

import { afterCommitPlugin, runAfterCommit } from "../../dist/index.js";

/**
 * Prints a plain line before Payload boots.
 *
 * The schema push prints a spinner whose first characters are not ASCII. When the test runner reads them in one piece
 * with a test result, it takes them for the next result and fails the file. A plain line between them prevents that.
 * The runner sends a result before the next immediate, so the line comes after it.
 */
export async function announceBoot() {
  await setImmediate();
  process.stdout.write("Booting the payload-hooks fixture\n");
}

export async function createAfterCommitConfig({
  db,
  logger,
  failAfterRegister = false,
  plugins = [],
}) {
  const ran = [];
  // What a case does inside the hooks. A step that is not set does nothing.
  const steps = {};

  const register = (req, name, id, status) => {
    runAfterCommit(req, `${name}:${id}`, () => {
      ran.push(`${id}:${status}`);
    });
  };

  /** Hooks that run the steps and register one callback for each saved or deleted document. */
  const documentHooks = (name) => ({
    beforeChange: [
      async ({ originalDoc, req }) => {
        await steps.beforeWrite?.({ id: originalDoc?.id, req });
      },
    ],
    beforeDelete: [({ id, req }) => steps.beforeWrite?.({ id, req })],
    afterChange: [
      async ({ doc, req }) => {
        await steps.afterWrite?.({ id: doc.id, req });
        register(req, name, doc.id, doc.status);
      },
    ],
    afterDelete: [
      async ({ id, req }) => {
        await steps.afterWrite?.({ id, req });
        register(req, name, id, "deleted");
      },
    ],
  });

  const status = {
    name: "status",
    type: "text",
    hooks: {
      afterChange: [
        async ({ req }) => {
          await steps.afterFieldChange?.({ req });
        },
      ],
    },
  };
  const versions = { drafts: { autosave: true } };

  const orderHooks = documentHooks("order");

  if (failAfterRegister) {
    orderHooks.afterChange.push(({ doc }) => {
      if (doc.status === "fail") {
        throw new Error("later hook failed");
      }
    });
  }

  const orders = {
    slug: "orders",
    fields: [
      { name: "title", type: "text" },
      status,
      { name: "code", type: "text", unique: true },
    ],
    hooks: orderHooks,
  };
  const articles = {
    slug: "articles",
    fields: [{ name: "title", type: "text" }, status],
    hooks: documentHooks("article"),
    versions,
  };
  const users = {
    slug: "users",
    auth: true,
    fields: [status],
    hooks: documentHooks("user"),
  };
  // A create without the name fails.
  const logs = {
    slug: "logs",
    fields: [{ name: "name", type: "text", required: true }],
    hooks: {
      afterChange: [
        async ({ doc, req }) => {
          await steps.afterLog?.({ name: doc.name, req });
        },
      ],
    },
  };
  // Without document locks a draft save sends no write before its version.
  const pages = {
    slug: "pages",
    fields: [status],
    hooks: documentHooks("page"),
    lockDocuments: false,
    versions,
  };
  const globals = ["settings", "banner"].map((slug) => ({
    slug,
    fields: [status],
    hooks: {
      beforeChange: [({ req }) => steps.beforeWrite?.({ req })],
      afterChange: [
        async ({ doc, req }) => {
          await steps.afterWrite?.({ req });
          register(req, "global", slug, doc.status);
        },
      ],
    },
    ...(slug === "banner" && { lockDocuments: false }),
    versions,
  }));

  await announceBoot();

  const config = await buildConfig({
    secret: "x".repeat(32),
    typescript: { autoGenerate: false },
    db,
    collections: [orders, articles, pages, users, logs],
    globals,
    plugins: [afterCommitPlugin({ logger }), ...plugins],
  });

  return { config, ran, steps };
}
