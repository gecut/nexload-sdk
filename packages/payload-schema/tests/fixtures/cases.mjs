import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

import { ValidationError } from "payload";
import { generateTypes } from "payload/node";
import * as z from "zod";

import { field } from "../../dist/index.js";
import { orderEntity } from "./config.mjs";
import { runRegressionCases } from "./regression.mjs";

const validCode = "0123456789";
const unfinishedCode = "12";

/** Expects that Payload refuses the write, and gives the sorted paths of the reported fields. */
async function refusedPaths(write) {
  let refused;

  await assert.rejects(write, (error) => {
    refused = error;
    return error instanceof ValidationError && error.status === 400;
  });

  return refused.data.errors.map(({ path }) => path).sort();
}

/** A collection document and a global behind one interface, so that both run the same draft cases. */
function draftTargets(payload) {
  return {
    notes: async (data) => {
      const collection = "notes";
      const { id } = await payload.create({ collection, data });

      return {
        read: (draft) => payload.findByID({ collection, id, draft }),
        saveDraft: (changes) => payload.update({ collection, id, data: changes, draft: true, autosave: true }),
        update: (changes, options) => payload.update({ collection, id, data: changes, ...options }),
      };
    },
    banner: async (data) => {
      const slug = "banner";

      await payload.updateGlobal({ slug, data });

      return {
        read: (draft) => payload.findGlobal({ slug, draft }),
        saveDraft: (changes) => payload.updateGlobal({ slug, data: changes, draft: true }),
        update: (changes) => payload.updateGlobal({ slug, data: changes }),
      };
    },
  };
}

/** Every case of the package that needs a database. SQLite and Postgres run the same list. */
export async function runSchemaCases({ t, config, payload, generatedTypesPath, idType }) {
  /** Creates a record, then writes values past the hooks and rules, as rows from before a rule was tightened. */
  const createStoredRecord = async (stored) => {
    const { id } = await payload.create({ collection: "records", data: { title: "Stored" } });

    await payload.db.updateOne({ collection: "records", id, data: stored });

    return {
      id,
      read: (options) => payload.findByID({ collection: "records", id, ...options }),
      update: (data) => payload.update({ collection: "records", id, data }),
    };
  };

  await t.test("the generated types hold the entities and their relation", async () => {
    await generateTypes(config, { log: false });
    const types = await readFile(generatedTypesPath, "utf8");

    assert.match(types, /export interface Product/u);
    assert.ok(types.includes(`category?: (${idType} | null) | Category`), "expected the ID or the category document");
  });

  await t.test("a create stores normalized values, relations and an upload", async () => {
    const category = await payload.create({ collection: "categories", data: { title: "  Hardware  " } });
    const media = await payload.create({
      collection: "media",
      data: { alt: "Cover" },
      file: { data: Buffer.from("payload-schema"), mimetype: "text/plain", name: "cover.txt", size: 14 },
    });
    const { id } = await payload.create({
      collection: "products",
      data: {
        title: "  Drill  ",
        slug: "  Cordless__Drill  ",
        category: category.id,
        cover: media.id,
        gallery: [{ alt: "  Main image  " }],
      },
    });
    const product = await payload.findByID({ collection: "products", id, depth: 0 });

    for (const value of [category.id, media.id, product.id]) assert.equal(typeof value, idType);
    assert.equal(category.title, "Hardware");
    assert.equal(product.title, "Drill");
    assert.equal(product.slug, "cordless-drill");
    assert.equal(product.inventory, 0);
    assert.equal(product.category, category.id);
    assert.equal(product.cover, media.id);
    assert.equal(product.gallery[0].alt, "Main image");
    assert.ok(product.gallery[0].id);

    assert.deepEqual(
      await refusedPaths(payload.update({ collection: "products", id, data: { gallery: [{ alt: "x" }] } })),
      ["gallery.0.alt"],
    );
  });

  await t.test("optional values, rows, groups, blocks and dates", () => runRegressionCases(payload));

  await t.test("one error reports all wrong fields", async () => {
    assert.deepEqual(
      await refusedPaths(payload.create({
        collection: "notes",
        data: { title: null, code: "1", at: "tomorrow", rows: [{ label: "A" }], meta: { note: "B" } },
      })),
      ["at", "code", "meta.note", "rows.0.label", "title"],
    );
  });

  for (const [name, create] of Object.entries(draftTargets(payload))) {
    await t.test(`${name}: an unfinished draft is saved and published only when it is complete`, async () => {
      const target = await create({ title: "Published", _status: "published" });

      await target.saveDraft({ title: "Draft", code: unfinishedCode });
      assert.equal((await target.read(true)).code, unfinishedCode);
      assert.equal((await target.read(false)).code ?? null, null);

      assert.deepEqual(await refusedPaths(target.update({ _status: "published" })), ["code"]);
      const unchanged = await target.read(false);

      assert.equal(unchanged._status, "published");
      assert.equal(unchanged.title, "Published");
      assert.equal(unchanged.code ?? null, null);

      await target.update({ _status: "published", code: validCode });
      const published = await target.read(false);

      assert.equal(published._status, "published");
      assert.equal(published.title, "Draft");
      assert.equal(published.code, validCode);
    });
  }

  await t.test("a new draft may be unfinished", async () => {
    const { id } = await payload.create({ collection: "notes", data: { code: unfinishedCode }, draft: true });
    const draft = await payload.findByID({ collection: "notes", id, draft: true });

    assert.equal(draft._status, "draft");
    assert.equal(draft.code, unfinishedCode);
  });

  await t.test("drafts.validate checks a draft too", async () => {
    const collection = "strict-notes";
    const { id } = await payload.create({ collection, data: { title: "Published", _status: "published" } });

    assert.deepEqual(
      await refusedPaths(payload.update({ collection, id, data: { code: unfinishedCode }, draft: true })),
      ["code"],
    );
    assert.equal((await payload.findByID({ collection, id, draft: true })).code ?? null, null);
  });

  await t.test("a stored value that breaks a newer rule stops an unrelated update, as with a native field", async () => {
    for (const [stored, path] of [
      [{ code: "1" }, "code"],
      [{ nickname: "too long" }, "nickname"],
      [{ rows: [{ id: "row", label: "A" }] }, "rows.0.label"],
      [{ meta: { note: "B" } }, "meta.note"],
    ]) {
      const record = await createStoredRecord(stored);

      assert.deepEqual(await refusedPaths(record.update({ title: "Changed" })), [path]);
      assert.equal((await record.read()).title, "Stored");
    }
  });

  await t.test("a document with a value that breaks a newer rule goes to the trash and back", async () => {
    const record = await createStoredRecord({ code: "2" });

    await record.update({ deletedAt: new Date().toISOString() });
    await assert.rejects(record.read(), { status: 404 });
    assert.equal((await record.read({ trash: true })).code, "2");

    await payload.update({ collection: "records", id: record.id, data: { deletedAt: null }, trash: true });
    assert.equal((await record.read()).code, "2");
  });

  await t.test("a published note with an unfinished draft goes to the trash and back, and is not published there", async () => {
    const note = await draftTargets(payload).notes({ title: "Published", _status: "published" });
    const restore = (changes) => note.update({ deletedAt: null, ...changes }, { trash: true });

    await note.saveDraft({ code: unfinishedCode });
    await note.update({ deletedAt: new Date().toISOString() });
    await assert.rejects(note.read(true), { status: 404 });

    assert.deepEqual(await refusedPaths(restore({ _status: "published" })), ["code"]);
    await assert.rejects(note.read(true), { status: 404 });

    await restore();
    assert.equal((await note.read(true)).code, unfinishedCode);
    assert.deepEqual(await refusedPaths(note.update({ _status: "published" })), ["code"]);
  });

  await t.test("a transform with a stable result keeps a stored value in unrelated updates", async () => {
    const { id } = await payload.create({ collection: "records", data: { title: "One", stamp: "a" } });

    for (const title of ["Two", "Three"]) {
      await payload.update({ collection: "records", id, data: { title } });
      assert.equal((await payload.findByID({ collection: "records", id })).stamp, "h:a");
    }
  });

  await t.test("a stored array row has an id, which the row schema takes only after an extension", async () => {
    const { id } = await payload.create({ collection: "records", data: { title: "Rows", rows: [{ label: "a" }] } });
    const { rows } = await payload.findByID({ collection: "records", id });
    const { schema } = field.array({ fields: { label: field.text() } });

    assert.equal(typeof rows[0].id, "string");
    assert.deepEqual(z.safeEncode(schema, rows).error.issues.map(({ code, path }) => [code, path]), [["unrecognized_keys", [0]]]);
    assert.deepEqual(z.encode(z.array(schema.element.extend({ id: z.string().optional() })), rows), rows);
    assert.deepEqual(z.encode(z.array(schema.element.strip()), rows), [{ label: "a" }]);
  });

  await t.test("the rows of a nested array have an id too, and need the same extension", async () => {
    const lines = [{ sku: "a" }];
    const { id } = await payload.create({
      collection: "orders",
      data: { rows: [{ label: "x", lines }], meta: { lines }, layout: [{ blockType: "hero", lines }] },
    });
    const { rows, meta, layout } = await payload.findByID({ collection: "orders", id });
    const rowId = { id: z.string().optional() };
    const row = orderEntity.fields.rows.schema.element;
    const group = orderEntity.fields.meta.schema;
    const storedLines = z.array(row.shape.lines.unwrap().unwrap().element.extend(rowId)).nullable().optional();
    const refused = (schema, value) => z.safeEncode(schema, value).error.issues.map(({ code, path }) => [code, path.join(".")]);

    assert.deepEqual(refused(z.array(row.extend(rowId)), rows), [["unrecognized_keys", "0.lines.0"]]);
    assert.deepEqual(refused(group, meta), [["unrecognized_keys", "lines.0"]]);
    assert.deepEqual(refused(orderEntity.fields.layout.schema, layout), [["unrecognized_keys", "0.lines.0"]]);
    assert.deepEqual(z.encode(z.array(row.extend({ ...rowId, lines: storedLines })), rows), rows);
    assert.deepEqual(z.encode(group.extend({ lines: storedLines }), meta), meta);
  });

  await t.test("a dynamic default is normalized and checked", async () => {
    const event = await payload.create({ collection: "events", data: { endsAt: "2026-01-01T10:00:00+03:30" } });
    const stored = await payload.findByID({ collection: "events", id: event.id });

    assert.equal(stored.startsAt, "1970-01-01T00:00:00.000Z");
    assert.equal(stored.endsAt, "2026-01-01T06:30:00.000Z");
    assert.deepEqual(await refusedPaths(payload.create({ collection: "events", data: {} })), ["endsAt"]);
  });

  await t.test("an emptied unique text is null in every row", async () => {
    for (const code of ["1111111111", "2222222222"]) {
      const { id } = await payload.create({ collection: "records", data: { title: "Unique", code } });

      await payload.update({ collection: "records", id, data: { code: "" } });
      assert.equal((await payload.findByID({ collection: "records", id })).code, null);
    }
  });
}
