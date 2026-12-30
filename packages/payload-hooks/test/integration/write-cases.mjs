import assert from "node:assert/strict";
import { setImmediate } from "node:timers/promises";

import { createLocalReq, initTransaction, killTransaction } from "payload";

import { runAfterCommit } from "../../dist/index.js";
import { deferred } from "../fake-payload.mjs";

const DROPPED = "payload-hooks.after_commit.callback_dropped";
const UNVERIFIED = "payload-hooks.after_commit.callback_unverified";

/** A nested create that fails, so Payload rolls the transaction of `req` back. */
const failNested = (req) =>
  req.payload.create({ collection: "logs", data: {}, req });

/** The same, and the caller goes on as if nothing had happened. */
const swallowNested = (req) => assert.rejects(failNested(req), /name/i);

/**
 * The cases in which one request writes several times and a nested failure rolls some of the writes back.
 *
 * They run on every database, on the Payload instance of `runCases`.
 */
export async function runWriteCases({ entries, payload, ran, steps, t }) {
  /** Runs one case without the callbacks and entries of its setup, and takes its steps back after it. */
  const act = async (caseSteps, operation) => {
    await setImmediate();
    ran.length = 0;
    entries.length = 0;
    Object.assign(steps, caseSteps);

    try {
      return await operation();
    } finally {
      for (const step of Object.keys(steps)) delete steps[step];
      await setImmediate();
    }
  };

  const warnings = () => entries.map(({ event, key }) => ({ event, key }));

  const createThree = async (collection) => {
    const ids = [];

    for (const title of ["first", "second", "third"]) {
      const { id } = await payload.create({
        collection,
        data: { _status: "published", status: "old", title },
      });
      ids.push(id);
    }

    return ids;
  };

  const statuses = async (collection, ids) => {
    const { docs } = await payload.find({
      collection,
      sort: "id",
      where: { id: { in: ids } },
    });

    return docs.map(({ id, status }) => `${id}:${status}`);
  };

  /**
   * The steps of a bulk operation on three documents: the first one is written in the transaction, the hook of the
   * second one rolls it back, and the third one is written after that.
   */
  const bulkSteps = ([first, second, third]) => {
    const firstWritten = deferred();
    const rolledBack = deferred();

    return {
      beforeWrite: async ({ id }) => {
        if (id === third) await rolledBack.promise;
      },
      afterWrite: async ({ id, req }) => {
        if (id === first) {
          firstWritten.resolve();
          await rolledBack.promise;
        }

        if (id === second) {
          await firstWritten.promise;
          await failNested(req).finally(rolledBack.resolve);
        }
      },
    };
  };

  for (const [collection, name, title] of [
    ["orders", "order", "bulk update: only saved documents run a callback"],
    ["articles", "article", "bulk update with versions: the same"],
  ]) {
    await t.test(title, async () => {
      const ids = await createThree(collection);
      const [first, second, third] = ids;

      const { errors } = await act(bulkSteps(ids), () =>
        payload.update({
          collection,
          data: { status: "new" },
          where: { id: { in: ids } },
        }),
      );

      assert.deepEqual(
        errors.map(({ id }) => id),
        [second],
      );
      assert.deepEqual(await statuses(collection, ids), [
        `${first}:old`,
        `${second}:old`,
        `${third}:new`,
      ]);
      assert.deepEqual(ran, [`${third}:new`]);
      assert.deepEqual(warnings(), [
        { event: DROPPED, key: `${name}:${first}` },
      ]);
    });
  }

  await t.test(
    "bulk delete: a row that came back runs no callback",
    async () => {
      const ids = await createThree("orders");
      const [first, second, third] = ids;

      await act(bulkSteps(ids), () =>
        payload.delete({ collection: "orders", where: { id: { in: ids } } }),
      );

      assert.deepEqual(await statuses("orders", ids), [
        `${first}:old`,
        `${second}:old`,
      ]);
      assert.deepEqual(ran, [`${third}:deleted`]);
      assert.deepEqual(warnings(), [{ event: DROPPED, key: `order:${first}` }]);
    },
  );

  const writeLog = (req, name) =>
    payload.create({ collection: "logs", data: { name }, req });

  const updateThree = (ids) =>
    payload.update({
      collection: "orders",
      data: { status: "new" },
      where: { id: { in: ids } },
    });

  await t.test(
    "bulk update: a nested write in the next transaction does not save a lost document",
    async () => {
      const ids = await createThree("orders");
      const [first, second, third] = ids;
      const written = { [first]: deferred(), [second]: deferred() };
      const rolledBack = deferred();
      const nextOpen = deferred();
      const registered = deferred();

      await act(
        {
          afterLog: async ({ name }) => {
            if (name !== "holder") return;

            nextOpen.resolve();
            await registered.promise;
          },
          afterWrite: async ({ id, req }) => {
            if (id === third) {
              await Promise.all([
                written[first].promise,
                written[second].promise,
              ]);
              await failNested(req).finally(rolledBack.resolve);
            }

            written[id].resolve();
            await rolledBack.promise;

            if (id === second) {
              await writeLog(req, "holder");

              return;
            }

            await nextOpen.promise;
            await writeLog(req, "joined");
            // The callback of the first document is registered in this turn, while the transaction is still open.
            void setImmediate().then(registered.resolve);
          },
        },
        () => updateThree(ids),
      );

      assert.deepEqual(
        await statuses("orders", ids),
        ids.map((id) => `${id}:old`),
      );
      assert.deepEqual(ran, []);
      assert.deepEqual(warnings(), [
        { event: DROPPED, key: `order:${first}` },
        { event: DROPPED, key: `order:${second}` },
      ]);
    },
  );

  await t.test(
    "bulk update: a saved document does not wait for the transaction of another one",
    async () => {
      const ids = await createThree("orders");
      const [first, second, third] = ids;
      const { afterWrite, beforeWrite } = bulkSteps(ids);
      const saved = deferred();
      const nextOpen = deferred();
      const registered = deferred();

      await act(
        {
          afterLog: async () => {
            nextOpen.resolve();
            await registered.promise;
            throw new Error("log refused");
          },
          afterWrite: async ({ id, req }) => {
            await afterWrite({ id, req });

            if (id === first) {
              await saved.promise;
              await assert.rejects(writeLog(req, "refused"), /log refused/);
            }

            if (id === third) {
              saved.resolve();
              await nextOpen.promise;
              void setImmediate().then(registered.resolve);
            }
          },
          beforeWrite,
        },
        () => updateThree(ids),
      );

      assert.deepEqual(await statuses("orders", ids), [
        `${first}:old`,
        `${second}:old`,
        `${third}:new`,
      ]);
      assert.deepEqual(ran, [`${third}:new`]);
      assert.deepEqual(warnings(), [{ event: DROPPED, key: `order:${first}` }]);
    },
  );

  await t.test(
    "bulk update: a document written while its transaction begins is lost with it",
    async () => {
      const ids = await createThree("orders");
      const [first, , third] = ids;
      const { afterWrite, beforeWrite } = bulkSteps(ids);
      const beginning = deferred();
      const writeSent = deferred();
      const written = deferred();
      const undone = deferred();
      const { beginTransaction, updateOne } = payload.db;

      try {
        await act(
          {
            afterLog: async () => {
              await written.promise;
              throw new Error("log refused");
            },
            afterWrite: async ({ id, req }) => {
              await afterWrite({ id, req });

              if (id === first) {
                // Holds the BEGIN of the nested create until the third document has sent its write.
                payload.db.beginTransaction = async (...args) => {
                  beginning.resolve();
                  const transactionID = await beginTransaction(...args);
                  await writeSent.promise;

                  return transactionID;
                };
                await assert.rejects(writeLog(req, "refused"), /log refused/);
                undone.resolve();
              }

              if (id === third) {
                written.resolve();
                await undone.promise;
              }
            },
            beforeWrite: async ({ id, req }) => {
              await beforeWrite({ id, req });

              if (id === third) {
                await beginning.promise;
                assert.ok(req.transactionID instanceof Promise);
                payload.db.updateOne = (args) => {
                  const result = updateOne(args);
                  writeSent.resolve();

                  return result;
                };
              }
            },
          },
          () => updateThree(ids),
        );
      } finally {
        Object.assign(payload.db, { beginTransaction, updateOne });
      }

      assert.deepEqual(
        await statuses("orders", ids),
        ids.map((id) => `${id}:old`),
      );
      assert.deepEqual(ran, []);
      assert.deepEqual(
        warnings().toSorted((a, b) => a.key.localeCompare(b.key)),
        [
          { event: DROPPED, key: `order:${first}` },
          { event: DROPPED, key: `order:${third}` },
        ],
      );
    },
  );

  const articleKey = ({ id }) => `article:${id}`;
  const newArticle = (data) =>
    payload.create({
      collection: "articles",
      data: { _status: "published", status: "old", ...data },
    });
  const updateArticle = (id, options) =>
    payload.update({
      collection: "articles",
      data: { status: "new" },
      id,
      ...options,
    });

  // `setup` gives what `write` gets. The hook of `write` swallows a nested failure.
  for (const [title, setup, write, key] of [
    ["an update", newArticle, ({ id }) => updateArticle(id), articleKey],
    [
      "a draft save",
      newArticle,
      ({ id }) => updateArticle(id, { draft: true }),
      articleKey,
    ],
    [
      "a first autosave",
      newArticle,
      ({ id }) => updateArticle(id, { autosave: true, draft: true }),
      articleKey,
    ],
    [
      "a later autosave",
      async () => {
        const article = await newArticle();
        await updateArticle(article.id, { autosave: true, draft: true });

        return article;
      },
      ({ id }) => updateArticle(id, { autosave: true, draft: true }),
      articleKey,
    ],
    [
      "a restored version",
      async () => {
        const { id } = await newArticle();
        const { docs } = await payload.findVersions({
          collection: "articles",
          where: { parent: { equals: id } },
        });

        return { id, version: docs[0].id };
      },
      ({ version }) =>
        payload.restoreVersion({ collection: "articles", id: version }),
      articleKey,
    ],
    [
      "a first save of a global",
      () => {},
      () => payload.updateGlobal({ data: { status: "new" }, slug: "settings" }),
      () => "global:settings",
    ],
    [
      "an update of a global",
      () =>
        payload.updateGlobal({
          data: { _status: "published", status: "old" },
          slug: "settings",
        }),
      () => payload.updateGlobal({ data: { status: "new" }, slug: "settings" }),
      () => "global:settings",
    ],
    [
      "a draft save of a global",
      () => {},
      () =>
        payload.updateGlobal({
          data: { status: "new" },
          draft: true,
          slug: "settings",
        }),
      () => "global:settings",
    ],
    [
      "an autosave of a global",
      () =>
        payload.updateGlobal({
          autosave: true,
          data: { status: "old" },
          draft: true,
          slug: "settings",
        }),
      () =>
        payload.updateGlobal({
          autosave: true,
          data: { status: "new" },
          draft: true,
          slug: "settings",
        }),
      () => "global:settings",
    ],
  ]) {
    await t.test(
      `a swallowed nested failure drops the callback of ${title}`,
      async () => {
        const target = await setup();

        await act({ afterWrite: ({ req }) => swallowNested(req) }, () =>
          write(target),
        );

        assert.deepEqual(ran, []);
        assert.deepEqual(warnings(), [{ event: DROPPED, key: key(target) }]);
      },
    );
  }

  await t.test(
    "a swallowed nested failure drops the callback of a new document with versions",
    async () => {
      let created;

      await act(
        {
          afterWrite: async ({ id, req }) => {
            created = id;
            await swallowNested(req);
          },
        },
        () => newArticle(),
      );

      assert.deepEqual(ran, []);
      assert.deepEqual(warnings(), [
        { event: DROPPED, key: `article:${created}` },
      ]);
      assert.deepEqual(await statuses("articles", [created]), []);
    },
  );

  await t.test("a callback of a field hook is dropped too", async () => {
    await act(
      {
        afterFieldChange: async ({ req }) => {
          await swallowNested(req);
          runAfterCommit(req, "field", () => {
            ran.push("field");
          });
          // Leaves the hook of the collection out of the result.
          throw new Error("stop");
        },
      },
      () =>
        assert.rejects(
          payload.create({ collection: "orders", data: { status: "new" } }),
          /stop/,
        ),
    );

    assert.deepEqual(ran, []);
    assert.deepEqual(warnings(), [{ event: DROPPED, key: "field" }]);
  });

  await t.test(
    "a write after the owner rolled back runs its callback",
    async () => {
      const req = await createLocalReq({}, payload);
      await initTransaction(req);
      const data = { status: "new", title: "again" };
      await payload.create({ collection: "orders", data, req });

      const { id } = await act({}, async () => {
        await killTransaction(req);

        return payload.create({ collection: "orders", data, req });
      });

      assert.deepEqual(ran, [`${id}:new`]);
      assert.deepEqual(warnings(), []);
    },
  );

  await t.test(
    "a callback without a new write after a rollback runs, with a warning",
    async () => {
      const req = await createLocalReq({}, payload);
      await initTransaction(req);
      const data = { status: "new", title: "undone" };
      await payload.create({ collection: "orders", data, req });

      await act({}, async () => {
        await killTransaction(req);
        runAfterCommit(req, "report", () => {
          ran.push("report");
        });
      });

      assert.deepEqual(ran, ["report"]);
      assert.deepEqual(warnings(), [{ event: UNVERIFIED, key: "report" }]);
    },
  );

  await t.test(
    "a user that the hook of a rolled-back document creates runs its callback",
    async () => {
      const order = await payload.create({
        collection: "orders",
        data: { status: "old" },
      });
      let created;

      await act(
        {
          afterWrite: async ({ id, req }) => {
            if (created || id !== order.id) return;

            await swallowNested(req);
            created = await payload.create({
              collection: "users",
              data: {
                email: "nested@example.com",
                password: "a-long-password",
                status: "nested",
              },
              req,
            });
          },
        },
        () =>
          payload.update({
            collection: "orders",
            data: { status: "new" },
            id: order.id,
          }),
      );

      assert.deepEqual(await statuses("users", [created.id]), [
        `${created.id}:nested`,
      ]);
      assert.deepEqual(ran, [`${created.id}:nested`]);
      assert.deepEqual(warnings(), [
        { event: DROPPED, key: `order:${order.id}` },
      ]);
    },
  );

  await t.test(
    "a swallowed nested failure drops the callback of a new user",
    async () => {
      let created;

      await act(
        {
          afterWrite: async ({ id, req }) => {
            created = id;
            await swallowNested(req);
          },
        },
        () =>
          payload.create({
            collection: "users",
            data: {
              email: "user@example.com",
              password: "a-long-password",
              status: "new",
            },
          }),
      );

      assert.deepEqual(await statuses("users", [created]), []);
      assert.deepEqual(ran, []);
      assert.deepEqual(warnings(), [{ event: DROPPED, key: `user:${created}` }]);
    },
  );

  const savePage = (id, options) =>
    payload.update({ collection: "pages", id, ...options });
  const saveBanner = (_, options) =>
    payload.updateGlobal({ slug: "banner", ...options });

  for (const [kind, save] of [
    ["page", savePage],
    ["global", saveBanner],
  ]) {
    for (const [title, options] of [
      ["an update", {}],
      ["a draft save", { draft: true }],
    ]) {
      const setup = async () => {
        const data = { _status: "published", status: "old" };

        if (kind === "global") {
          await saveBanner("banner", { data });

          return "banner";
        }

        return (await payload.create({ collection: "pages", data })).id;
      };

      /** Saves a draft of the same document in the transaction that a nested create began and still holds. */
      const saveDraftInHeld = async (id, req, endHeld) => {
        const open = deferred();
        const registered = deferred();
        steps.afterLog = async () => {
          open.resolve();
          await registered.promise;
          endHeld?.();
        };
        const held = writeLog(req, "held");
        await open.promise;
        await save(id, { data: { status: "draft" }, draft: true, req });
        registered.resolve();
        await held;
      };

      await t.test(
        `a draft that a hook saves after ${title} of a ${kind} that was lost runs its callback`,
        async () => {
          const id = await setup();
          let isNested = false;

          await act(
            {
              afterWrite: async ({ req }) => {
                if (isNested) return;

                isNested = true;
                await swallowNested(req);
                await saveDraftInHeld(id, req);
              },
            },
            () => save(id, { data: { status: "new" }, ...options }),
          );

          assert.deepEqual(ran, [`${id}:draft`]);
          assert.deepEqual(warnings(), [
            { event: DROPPED, key: `${kind}:${id}` },
          ]);
        },
      );

      await t.test(
        `a draft that a hook saves after ${title} of a ${kind} and that is lost runs no callback`,
        async () => {
          const id = await setup();
          let isNested = false;

          await act(
            {
              // The save itself then runs outside any transaction.
              beforeWrite: async ({ req }) => {
                if (!isNested) await swallowNested(req);
              },
              afterWrite: async ({ req }) => {
                if (isNested) return;

                isNested = true;
                await assert.rejects(
                  saveDraftInHeld(id, req, () => {
                    throw new Error("log refused");
                  }),
                  /log refused/,
                );
              },
            },
            () => save(id, { data: { status: "new" }, ...options }),
          );

          assert.deepEqual(ran, [`${id}:new`]);
          assert.deepEqual(warnings(), []);
        },
      );
    }
  }
}
