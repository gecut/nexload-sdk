import assert from "node:assert/strict";
import test from "node:test";

import { z } from "zod";

import { defineEntity, field, isPayloadSchemaError } from "../../dist/index.js";
import { payloadFields } from "../../dist/payload/index.js";

test("runtime root exports are intentionally small", async () => {
  const root = await import("../../dist/index.js");
  assert.deepEqual(Object.keys(root).sort(), [
    "PayloadSchemaError",
    "defaultIdSchema",
    "defineEntity",
    "field",
    "isPayloadSchemaError",
  ]);
});

test("payload facade preserves ordering and returns independent plain containers", () => {
  const opaque = new Map([["x", 1]]);
  const source = { admin: { condition: () => true, custom: { nested: [1] }, opaque } };
  const entity = defineEntity({
    name: "Clone",
    fields: {
      second: field.text({ payload: source }),
      first: field.number(),
    },
  });

  assert.deepEqual(payloadFields(entity).all().map(({ name }) => name), ["second", "first"]);
  assert.deepEqual(payloadFields(entity).pick(["first", "second"]).map(({ name }) => name), ["first", "second"]);
  const a = payloadFields(entity).field("second");
  const b = payloadFields(entity).field("second");
  a.admin.custom.nested.push(2);
  assert.deepEqual(b.admin.custom.nested, [1]);
  assert.equal(a.admin.opaque, opaque);
  assert.deepEqual(source.admin.custom.nested, [1]);
});

test("compiled fields of frozen options can be changed and leave the options alone", () => {
  const payload = Object.freeze({
    index: true,
    admin: Object.freeze({ position: "sidebar", custom: Object.freeze({ tags: Object.freeze(["a"]) }) }),
    hooks: Object.freeze({ afterRead: Object.freeze([]) }),
  });
  const blockPayload = Object.freeze({ labels: Object.freeze({ singular: "Hero", plural: "Heroes" }) });
  const entity = defineEntity({
    name: "Frozen",
    fields: {
      title: field.text({ payload }),
      layout: field.blocks({ blocks: { hero: { fields: {}, payload: blockPayload } } }),
      raw: field.native({ payload: Object.freeze({ type: "json", index: true }) }),
    },
  });
  const title = payloadFields(entity).field("title");

  title.index = false;
  title.admin.position = undefined;
  title.admin.custom.tags.push("b");
  title.hooks.afterRead.push(() => undefined);
  delete title.index;
  assert.equal(Object.hasOwn(title, "index"), false);

  const [hero] = payloadFields(entity).field("layout").blocks;
  hero.labels.singular = "Header";
  hero.labels = undefined;

  const raw = payloadFields(entity).field("raw");
  raw.index = false;
  assert.equal(raw.index, false);

  const untouched = payloadFields(entity).field("title");
  assert.equal(untouched.index, true);
  assert.equal(untouched.admin.position, "sidebar");
  assert.deepEqual(untouched.admin.custom.tags, ["a"]);
  assert.equal(payload.admin.position, "sidebar");
  assert.equal(blockPayload.labels.singular, "Hero");
});

test("cloning never invokes getters", () => {
  let reads = 0;
  const admin = {};
  Object.defineProperty(admin, "description", {
    enumerable: true,
    get() {
      reads += 1;
      return "secret";
    },
  });
  const entity = defineEntity({ name: "Getter", fields: { title: field.text({ payload: { admin } }) } });
  const compiled = payloadFields(entity).field("title");

  assert.equal(reads, 0);
  assert.equal(Object.getOwnPropertyDescriptor(compiled.admin, "description").get !== undefined, true);
  assert.equal(reads, 0);
});

test("hook getters are composed lazily without running during compilation", () => {
  let reads = 0;
  const payload = {};
  Object.defineProperty(payload, "hooks", {
    configurable: true,
    enumerable: true,
    get() {
      reads += 1;
      return { beforeValidate: [] };
    },
  });
  const entity = defineEntity({ name: "HookGetter", fields: { title: field.text({ payload }) } });
  const compiled = payloadFields(entity).field("title");

  assert.equal(reads, 0);
  assert.equal(compiled.hooks.beforeValidate.length, 1);
  assert.equal(reads, 1);
});

test("schema derivation accepts arbitrary Zod schemas and picker order/options are explicit", () => {
  const entity = defineEntity({
    name: "Schemas",
    fields: { title: field.text(), count: field.number(), raw: field.native({ payload: { type: "json" } }) },
  });
  const primitive = entity.schema(({ fields }) => fields.title.transform((value) => value.length));
  const picked = entity.schema(({ pick }) => pick(["count", "title"], { optional: "all", required: ["title"] }));

  assert.equal(primitive.parse("abc"), 3);
  assert.deepEqual(Object.keys(picked.shape), ["count", "title"]);
  assert.deepEqual(picked.parse({ title: "x" }), { title: "x" });
  assert.throws(() => picked.parse({ title: "x", extra: true }));
  assert.throws(
    () => payloadFields(entity).field("missing"),
    (error) => isPayloadSchemaError(error, "UNKNOWN_FIELD"),
  );
});

test("inspection is deterministic and contains no raw schema, config, function, or values", () => {
  const entity = defineEntity({
    name: "Inspect",
    fields: {
      owner: field.relationship({ relationTo: ["users", "teams"], hasMany: true }),
      nested: field.group({ fields: { raw: field.native({ payload: { type: "json" } }) } }),
    },
  });
  const json = JSON.stringify(entity.inspect());

  assert.deepEqual(JSON.parse(json), entity.inspect());
  assert.equal(json.includes("safeParse"), false);
  assert.equal(json.includes("hooks"), false);
  assert.equal(json.includes("defaultValue"), false);
});

test("inspection lists the fields of each block", () => {
  const entity = defineEntity({
    name: "InspectBlocks",
    fields: {
      layout: field.blocks({
        blocks: {
          hero: { fields: { title: field.text({ required: true }) } },
          gallery: {
            fields: {
              rows: field.array({ fields: { raw: field.native({ payload: { type: "json" } }) } }),
            },
          },
        },
      }),
    },
  });
  const inspection = entity.inspect();
  const { layout } = inspection.fields;

  assert.deepEqual(Object.keys(layout.blocks), ["hero", "gallery"]);
  assert.deepEqual(layout.blocks.hero.title, {
    kind: "text",
    payloadType: "text",
    requiredInPayload: true,
    nullableInSchema: false,
    hasSchema: true,
  });
  assert.equal(layout.blockingFieldPath, "layout.gallery.rows.raw");
  assert.equal(layout.blocks.gallery.rows.blockingFieldPath, "layout.gallery.rows.raw");
  assert.equal(layout.blocks.gallery.rows.nested.raw.hasSchema, false);
  assert.deepEqual(inspection, JSON.parse(JSON.stringify(inspection)));
});

test("reserved and invalid entity field names fail fast", () => {
  assert.throws(
    () => defineEntity({ name: "Reserved", fields: { hash: field.text() } }),
    (error) => isPayloadSchemaError(error, "RESERVED_FIELD_NAME"),
  );
  assert.throws(
    () => defineEntity({ name: "Invalid", fields: { "not.valid": field.text() } }),
    (error) => isPayloadSchemaError(error, "INVALID_FIELD_NAME"),
  );
});

test("a getter of one hook list keeps its hooks before the canonical one", () => {
  const own = ({ value }) => value;
  let reads = 0;
  const hooks = {
    get beforeValidate() {
      reads += 1;
      return [own];
    },
    get beforeChange() {
      reads += 1;
      return undefined;
    },
  };
  const entity = defineEntity({ name: "HookLists", fields: { title: field.text({ payload: { hooks } }) } });
  const compiled = payloadFields(entity).field("title").hooks;

  assert.equal(reads, 0);
  const { beforeChange, beforeValidate } = compiled;

  assert.equal(reads, 2);
  assert.equal(beforeValidate.length, 2);
  assert.equal(beforeValidate[0], own);
  assert.equal(beforeChange.length, 1);
});
