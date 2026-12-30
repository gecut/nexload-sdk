import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import process from "node:process";
import test from "node:test";
import { setImmediate } from "node:timers/promises";

import { postgresAdapter } from "@payloadcms/db-postgres";
import { sqliteAdapter } from "@payloadcms/db-sqlite";
import { buildConfig, getPayload } from "payload";

import { configureLogger } from "@nexload-sdk/logger";
import { createTestLogger } from "@nexload-sdk/logger/testing";

import {
  afterCommitPlugin,
  auditPlugin,
  logOperation,
} from "../../dist/index.js";
import { deferred } from "../fake-payload.mjs";
import { announceBoot } from "./fixture.mjs";

// Drizzle keeps the last pushed schema for the whole process and would skip the push for the next empty database.
process.env.PAYLOAD_FORCE_DRIZZLE_PUSH = "true";

const databaseURL = process.env.PAYLOAD_HOOKS_POSTGRES_URL;
const PASSWORD = "a-long-password";

const BASE_FIELDS = new Set(["level", "msg", "pid", "service", "time"]);

/** The part of an entry that the plugin gives. */
const withoutBase = (entry) =>
  Object.fromEntries(
    Object.entries(entry).filter(([key]) => !BASE_FIELDS.has(key)),
  );

async function auditConfig({ audit, auditWithoutDrafts, db, steps }) {
  await announceBoot();

  const versions = { drafts: { autosave: true } };
  const title = { name: "title", type: "text" };

  return buildConfig({
    secret: "x".repeat(32),
    typescript: { autoGenerate: false },
    db,
    collections: [
      { slug: "staff", auth: true, fields: [] },
      { slug: "services", auth: true, fields: [] },
      { slug: "docs", fields: [title], trash: true, versions },
      {
        slug: "items",
        fields: [title, { name: "code", type: "text", unique: true }],
        hooks: {
          afterChange: [
            async ({ doc, req }) => {
              await steps.afterWrite?.({ id: doc.id, req });
            },
          ],
        },
      },
      {
        slug: "notes",
        fields: [title],
        hooks: { afterChange: [logOperation("afterChange")] },
      },
      // A create without the name fails.
      {
        slug: "logs",
        fields: [{ name: "name", type: "text", required: true }],
      },
    ],
    globals: ["settings", "banner"].map((slug) => ({
      slug,
      fields: [title],
      versions,
    })),
    plugins: [
      afterCommitPlugin({ logger: createTestLogger().logger }),
      auditPlugin({
        logger: audit,
        operations: ["create", "update", "delete", "read", "auth"],
      }),
      auditPlugin({ logger: auditWithoutDrafts, skipDrafts: true }),
    ],
  });
}

async function runAuditCases(t, { db, dialect, dropDb }) {
  // `logOperation` has no logger option.
  configureLogger({
    destination: { write: () => {} },
    force: true,
    service: "test",
  });
  const { entries, logger } = createTestLogger();
  const withoutDrafts = createTestLogger();
  const steps = {};
  const payload = await getPayload({
    config: await auditConfig({
      audit: logger,
      auditWithoutDrafts: withoutDrafts.logger,
      db,
      steps,
    }),
    key: `payload-hooks-audit-${dialect}-${Date.now()}`,
  });
  assert.equal(payload.db.name, dialect);

  /** Runs `operation` and gives the entries that it wrote. */
  const audited = async (operation) => {
    await setImmediate();
    entries.length = 0;
    withoutDrafts.entries.length = 0;
    await operation();
    await setImmediate();

    return entries.map(withoutBase);
  };

  const users = {};

  try {
    for (const collection of ["staff", "services"]) {
      const created = await payload.create({
        collection,
        data: { email: `${collection}@example.com`, password: PASSWORD },
      });
      users[collection] = await payload.findByID({
        collection,
        id: created.id,
      });
    }

    await t.test(
      "login, forgotPassword and resetPassword give their events, without email or token",
      async () => {
        const { id } = users.staff;
        const email = "staff@example.com";
        const secrets = [email];
        const own = { collection: "staff", userCollection: "staff", userId: id };

        const given = await audited(async () => {
          const { token } = await payload.login({
            collection: "staff",
            data: { email, password: PASSWORD },
          });
          const resetToken = await payload.forgotPassword({
            collection: "staff",
            data: { email },
            disableEmail: true,
          });
          const reset = await payload.resetPassword({
            collection: "staff",
            data: { password: `${PASSWORD}-2`, token: resetToken },
            overrideAccess: true,
          });
          secrets.push(token, resetToken, reset.token);
        });

        assert.deepEqual(given, [
          { event: "payload.auth.logged_in", operation: "login", ...own },
          {
            collection: "staff",
            event: "payload.auth.password_reset_requested",
            operation: "forgotPassword",
          },
          // Payload saves the reset token with an update, whose entry waits for the commit.
          {
            collection: "staff",
            event: "payload.document.updated",
            id,
            operation: "update",
          },
          {
            event: "payload.auth.password_reset",
            operation: "resetPassword",
            ...own,
          },
        ]);
        for (const secret of secrets) {
          assert.ok(secret);
          assert.equal(JSON.stringify(entries).includes(secret), false);
        }
      },
    );

    await t.test(
      "two users with one ID in two auth collections are told apart",
      async () => {
        const { id } = await payload.create({
          collection: "docs",
          data: { title: "shared" },
        });
        const userId = users.staff.id;
        assert.equal(users.services.id, userId);

        const given = await audited(async () => {
          for (const collection of ["staff", "services"]) {
            const user = { ...users[collection], collection };
            await payload.update({
              collection: "docs",
              data: { title: collection },
              id,
              user,
            });
            await payload.findByID({ collection: "docs", id, user });
            await payload.updateGlobal({
              data: { title: collection },
              slug: "settings",
              user,
            });
          }
        });

        assert.deepEqual(
          given.map(({ event, userCollection, userId }) => ({
            event,
            userCollection,
            userId,
          })),
          ["staff", "services"].flatMap((userCollection) =>
            [
              "payload.document.updated",
              "payload.document.read",
              "payload.global.updated",
            ].map((event) => ({ event, userCollection, userId })),
          ),
        );
      },
    );

    await t.test(
      "a draft save, an autosave, a publish and a move to the trash each give one update with its status",
      async () => {
        const { id } = await payload.create({
          collection: "docs",
          data: { _status: "published", title: "first" },
        });

        for (const [status, options] of [
          ["draft", { data: { title: "second" }, draft: true }],
          ["draft", { autosave: true, data: { title: "third" }, draft: true }],
          ["published", { data: { _status: "published" } }],
          ["published", { data: { deletedAt: new Date().toISOString() } }],
        ]) {
          assert.deepEqual(
            await audited(() =>
              payload.update({ collection: "docs", id, ...options }),
            ),
            [
              {
                collection: "docs",
                event: "payload.document.updated",
                id,
                operation: "update",
                status,
              },
            ],
          );
        }
      },
    );

    await t.test("skipDrafts leaves out a draft over a draft only", async () => {
      let id;
      const deletedAt = new Date().toISOString();
      const saveDoc = (options) => () =>
        payload.update({ collection: "docs", id, ...options });
      const saveGlobal = (options) => () =>
        payload.updateGlobal({ slug: "settings", ...options });
      const draft = { data: { title: "draft" }, draft: true };
      const autosave = { ...draft, autosave: true };
      const publish = { data: { _status: "published" } };
      const unpublish = { data: { _status: "draft" } };
      /** Restores a draft version of the document or global, as the latest draft or in place of the saved data. */
      const restore = (entity, options) => async () => {
        const isGlobal = "slug" in entity;
        const find = isGlobal ? "findGlobalVersions" : "findVersions";
        const { docs } = await payload[find]({
          ...entity,
          where: { "version._status": { equals: "draft" } },
        });
        const run = isGlobal ? "restoreGlobalVersion" : "restoreVersion";
        await payload[run]({ ...entity, id: docs[0].id, ...options });
      };

      for (const [title, isLogged, save] of [
        [
          "a new draft",
          true,
          async () => {
            ({ id } = await payload.create({ collection: "docs", ...draft }));
          },
        ],
        ["an autosave of a new draft", false, saveDoc(autosave)],
        [
          "a move to the trash with a result without deletedAt",
          true,
          saveDoc({ data: { deletedAt }, select: { _status: true } }),
        ],
        ["a draft in the trash", false, saveDoc({ ...draft, trash: true })],
        [
          "a move out of the trash",
          true,
          saveDoc({ data: { deletedAt: null }, trash: true }),
        ],
        ["a publish", true, saveDoc(publish)],
        ["an unpublish of a published document", true, saveDoc(unpublish)],
        ["a second publish", true, saveDoc(publish)],
        ["a draft over a published document", true, saveDoc(draft)],
        ["a second draft", false, saveDoc(draft)],
        // The hooks cannot tell it from a draft save.
        ["an unpublish after drafts", false, saveDoc(unpublish)],
        ["a third draft", false, saveDoc(draft)],
        [
          "a restored version over a draft",
          true,
          restore({ collection: "docs" }, { draft: true }),
        ],
        [
          "a restored draft in place of the saved document",
          true,
          restore({ collection: "docs" }),
        ],
        // Payload reads a global that was never saved as a draft.
        ["a first draft of a global", false, saveGlobal({ ...draft, slug: "banner" })],
        ["a publish of a global", true, saveGlobal(publish)],
        ["a draft over a published global", true, saveGlobal(draft)],
        ["an autosave of a global", false, saveGlobal(autosave)],
        ["a restored version of a global", true, restore({ slug: "settings" })],
      ]) {
        assert.equal((await audited(save)).length, 1, title);
        assert.equal(withoutDrafts.entries.length, isLogged ? 1 : 0, title);
      }
    });

    const createItems = async () => {
      const ids = [];

      for (const title of ["first", "second"]) {
        const { id } = await payload.create({
          collection: "items",
          data: { title },
        });
        ids.push(id);
      }

      return ids;
    };

    const updateItems = (ids, data) =>
      payload.update({
        collection: "items",
        data,
        where: { id: { in: ids } },
      });

    const savedItems = async (ids, where) => {
      const { totalDocs } = await payload.count({
        collection: "items",
        where: { and: [{ id: { in: ids } }, where] },
      });

      return totalDocs;
    };

    await t.test(
      "a bulk update that is rolled back gives no entry",
      async () => {
        const ids = await createItems();
        const written = deferred();
        const rolledBack = deferred();
        steps.afterWrite = async ({ id, req }) => {
          if (id === ids[0]) {
            written.resolve();
            await rolledBack.promise;

            return;
          }

          await written.promise;
          await payload
            .create({ collection: "logs", data: {}, req })
            .finally(rolledBack.resolve);
        };
        let result;

        try {
          assert.deepEqual(
            await audited(async () => {
              result = await updateItems(ids, { title: "new" });
            }),
            [],
          );
        } finally {
          delete steps.afterWrite;
        }

        assert.deepEqual(
          result.errors.map(({ id }) => id),
          [ids[1]],
        );
        assert.equal(await savedItems(ids, { title: { equals: "new" } }), 0);
      },
    );

    await t.test(
      "a bulk update that breaks a unique index gives an entry for each saved document only",
      async () => {
        const ids = await createItems();

        const given = await audited(() => updateItems(ids, { code: "same" }));

        // SQLite undoes only the statement that failed. Postgres saves nothing.
        const saved = dialect === "postgres" ? 0 : 1;
        assert.equal(await savedItems(ids, { code: { equals: "same" } }), saved);
        assert.equal(given.length, saved);
      },
    );

    await t.test("updateGlobal gives one payload.global.updated", async () => {
      const save = (options) =>
        payload.updateGlobal({ slug: "settings", ...options });

      for (const [status, options] of [
        ["draft", { data: { title: "draft" }, draft: true }],
        ["published", { data: { _status: "published" } }],
      ]) {
        assert.deepEqual(await audited(() => save(options)), [
          {
            event: "payload.global.updated",
            global: "settings",
            operation: "update",
            status,
          },
        ]);
      }
    });

    await t.test(
      'payload.create keeps the ID with logOperation("afterChange")',
      async () => {
        let created;
        const given = await audited(async () => {
          created = await payload.create({
            collection: "notes",
            data: { title: "note" },
          });
        });

        assert.ok(created.id);
        assert.equal(created.title, "note");
        assert.deepEqual(
          given.map(({ event, id }) => ({ event, id })),
          [{ event: "payload.document.created", id: created.id }],
        );
      },
    );
  } finally {
    await dropDb?.(payload);
    await payload.destroy();
  }
}

test("audit entries on SQLite", async (t) => {
  const directory = await mkdtemp(path.join(tmpdir(), "payload-hooks-audit-"));
  t.after(() => rm(directory, { force: true, recursive: true }));

  await runAuditCases(t, {
    db: sqliteAdapter({
      client: { url: `file:${path.join(directory, "db.sqlite")}` },
      transactionOptions: {},
    }),
    dialect: "sqlite",
  });
});

test("audit entries on Postgres", { skip: !databaseURL }, async (t) => {
  const schemaName = `payload_hooks_audit_${Date.now()}`;

  await runAuditCases(t, {
    db: postgresAdapter({
      pool: { connectionString: databaseURL },
      schemaName,
    }),
    dialect: "postgres",
    dropDb: (payload) =>
      payload.db.pool.query(`DROP SCHEMA IF EXISTS "${schemaName}" CASCADE`),
  });
});
