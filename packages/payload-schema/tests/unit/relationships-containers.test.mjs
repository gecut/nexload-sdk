import assert from "node:assert/strict";
import test from "node:test";

import { defaultIdSchema, defineEntity, field, isPayloadSchemaError } from "../../dist/index.js";
import { payloadFields } from "../../dist/payload/index.js";
import { ValidationError } from "payload";
import { z } from "zod";

import { compiled, writeDocument } from "../fixtures/write.mjs";

test("default IDs and mono/poly relationship and upload shapes are canonical", () => {
  assert.equal(defaultIdSchema.parse("id"), "id");
  assert.equal(defaultIdSchema.parse(12), 12);
  assert.throws(() => defaultIdSchema.parse(""));

  assert.equal(field.relationship({ relationTo: "users" }).schema.parse("u1"), "u1");
  assert.deepEqual(field.relationship({ relationTo: "users", hasMany: true }).schema.parse([1, "u1"]), [1, "u1"]);
  assert.deepEqual(
    field.relationship({ relationTo: ["pages", "posts"] }).schema.parse({ relationTo: "posts", value: 2 }),
    { relationTo: "posts", value: 2 },
  );
  assert.deepEqual(
    field.upload({ relationTo: ["images", "files"], hasMany: true }).schema.parse([
      { relationTo: "images", value: "asset" },
    ]),
    [{ relationTo: "images", value: "asset" }],
  );
  assert.throws(() => field.relationship({ relationTo: "users" }).schema.parse({ id: "populated" }));
  assert.throws(
    () => field.upload({ relationTo: [] }),
    (error) => isPayloadSchemaError(error, "INVALID_RELATIONSHIP_CONFIGURATION"),
  );
});

test("entity relationshipIdSchema applies unless a field overrides it", () => {
  const entity = defineEntity({
    name: "Relations",
    relationshipIdSchema: z.string().uuid(),
    fields: {
      owner: field.relationship({ relationTo: "users" }),
      legacy: field.relationship({ relationTo: "users", idSchema: z.number().int().safe() }),
    },
  });

  assert.equal(entity.fields.owner.schema.safeParse(1).success, false);
  assert.equal(entity.fields.owner.schema.safeParse("550e8400-e29b-41d4-a716-446655440000").success, true);
  assert.equal(entity.fields.legacy.schema.safeParse(1).success, true);
});

test("group and array consumer schemas are strict and exclude Payload row IDs", () => {
  const group = field.group({ fields: { title: field.text({ trim: true }) } });
  const array = field.array({ minRows: 1, fields: { alt: field.text({ trim: true }) } });

  assert.deepEqual(group.schema.parse({ title: " x " }), { title: "x" });
  assert.throws(() => group.schema.parse({ title: "x", extra: true }));
  assert.deepEqual(array.schema.parse([{ alt: " x " }]), [{ alt: "x" }]);
  assert.throws(() => array.schema.parse([{ id: "row", alt: "x" }]));
});

test("a row schema extended with id accepts stored rows, and strip drops the id", () => {
  const { schema } = field.array({ minRows: 2, nullable: true, fields: { alt: field.text({ required: true }) } });
  const rowSchema = schema.unwrap().element;
  const withId = z.array(rowSchema.extend({ id: z.string().optional() }));
  const stored = [{ id: "row", alt: "x" }];

  assert.deepEqual(z.encode(withId, stored), stored);
  assert.deepEqual(withId.parse([{ alt: "x" }]), [{ alt: "x" }]);
  assert.throws(() => withId.parse([{ id: "row", alt: "x", other: 1 }]));
  assert.throws(() => withId.parse([{ id: "row", alt: 1 }]));
  assert.deepEqual(z.encode(z.array(rowSchema.strip()), stored), [{ alt: "x" }]);
});

test("each nested array needs the extension too, and its parent is rebuilt with it", () => {
  const rowId = { id: z.string().optional() };
  const lines = field.array({ fields: { sku: field.text({ required: true }) } });
  const fields = { label: field.text({ required: true }), lines };
  const storedLines = [{ id: "line", sku: "a" }];
  const linesWithId = (parent) => z.array(parent.shape.lines.unwrap().unwrap().element.extend(rowId)).nullable().optional();

  const row = field.array({ fields }).schema.element;
  const storedRows = [{ id: "row", label: "x", lines: storedLines }];
  assert.throws(() => z.encode(z.array(row.extend(rowId)), storedRows));
  assert.throws(() => z.encode(z.array(row.strip()), storedRows));
  assert.deepEqual(z.encode(z.array(row.extend({ ...rowId, lines: linesWithId(row) })), storedRows), storedRows);

  const group = field.group({ fields }).schema;
  const storedGroup = { label: "x", lines: storedLines };
  assert.throws(() => z.encode(group, storedGroup));
  assert.deepEqual(z.encode(group.extend({ lines: linesWithId(group) }), storedGroup), storedGroup);

  const { schema: layout } = field.blocks({ blocks: { hero: { fields } } });
  const storedLayout = [{ id: "block", blockName: null, blockType: "hero", ...storedGroup }];
  const hero = group.extend({
    ...rowId, blockName: z.string().nullable().optional(), blockType: z.literal("hero"), lines: linesWithId(group),
  });
  assert.throws(() => z.encode(layout, storedLayout));
  assert.deepEqual(z.encode(z.array(z.discriminatedUnion("blockType", [hero])), storedLayout), storedLayout);
});

test("group with required and optional children parses null and omitted optional children but rejects missing required", () => {
  const group = field.group({
    fields: {
      tag: field.text({ required: true }),
      note: field.text(),
    },
  });

  assert.deepEqual(group.schema.parse({ tag: "t", note: null }), { tag: "t", note: null });
  assert.deepEqual(group.schema.parse({ tag: "t" }), { tag: "t" });
  assert.throws(() => group.schema.parse({ note: "n" }));
});

test("array items with required and optional children parse null and omitted optional children but reject missing required", () => {
  const array = field.array({
    fields: {
      tag: field.text({ required: true }),
      note: field.text(),
    },
  });

  assert.deepEqual(array.schema.parse([{ tag: "t", note: null }]), [{ tag: "t", note: null }]);
  assert.deepEqual(array.schema.parse([{ tag: "t" }]), [{ tag: "t" }]);
  assert.throws(() => array.schema.parse([{ note: "n" }]));
});

test("schema-less descendants preserve Payload compilation and block canonical picking", () => {
  const entity = defineEntity({
    name: "Mixed",
    fields: {
      content: field.group({
        fields: {
          title: field.text(),
          raw: field.native({ payload: { type: "json" } }),
        },
      }),
    },
  });

  assert.equal(entity.fields.content.schema, undefined);
  assert.equal(payloadFields(entity).field("content").fields.length, 2);
  assert.throws(
    () => entity.schema(({ pick }) => pick(["content"])),
    (error) => isPayloadSchemaError(error, "SCHEMA_UNAVAILABLE")
      && error.data.blockingFieldPath === "content.raw",
  );
});

test("deep schema blocking paths are absolute and not duplicated", () => {
  const entity = defineEntity({
    name: "DeepMixed",
    fields: {
      content: field.group({
        fields: {
          section: field.group({
            fields: { raw: field.native({ payload: { type: "json" } }) },
          }),
        },
      }),
    },
  });

  assert.throws(
    () => entity.schema(({ pick }) => pick(["content"])),
    (error) => isPayloadSchemaError(error, "SCHEMA_UNAVAILABLE")
      && error.data.blockingFieldPath === "content.section.raw",
  );
});

const childFields = { title: field.text({ required: true }) };
const boundedContainers = {
  array: {
    create: (options) => field.array({ ...options, fields: childFields }),
    row: { title: "x" },
  },
  blocks: {
    create: (options) => field.blocks({ ...options, blocks: { hero: { fields: childFields } } }),
    row: { blockType: "hero", title: "x" },
  },
};
const rowsOf = (row, count) => Array.from({ length: count }, () => ({ ...row }));
const codesOf = (schema, value) => schema.safeParse(value).error?.issues.map(({ code }) => code) ?? [];

/** The three ways to reach the schema of a field: the definition, the entity and `pick()`. */
function schemasOf(definition) {
  const entity = defineEntity({ name: "Bounded", fields: { rows: definition } });

  return [
    definition.schema,
    entity.fields.rows.schema,
    entity.schema(({ pick }) => pick(["rows"])).shape.rows,
  ];
}

for (const [kind, { create, row }] of Object.entries(boundedContainers)) {
  test(`${kind} row bounds hold in every derived schema`, () => {
    for (const required of [false, true]) {
      for (const schema of schemasOf(create({ minRows: 2, maxRows: 3, required }))) {
        assert.deepEqual(codesOf(schema, rowsOf(row, 1)), ["too_small"]);
        assert.deepEqual(codesOf(schema, rowsOf(row, 2)), []);
        assert.deepEqual(codesOf(schema, rowsOf(row, 3)), []);
        assert.deepEqual(codesOf(schema, rowsOf(row, 4)), ["too_big"]);
        assert.deepEqual(codesOf(schema, []), required ? ["too_small"] : []);
        assert.ok(schema.element);
      }
    }
  });

  test(`a wrong ${kind} row does not hide a wrong number of rows`, () => {
    for (const schema of schemasOf(create({ minRows: 2 }))) {
      const codes = codesOf(schema, [{ ...row, title: 1 }]);

      assert.ok(codes.includes("invalid_type"));
      assert.ok(codes.includes("too_small"));
    }
  });

  test(`nullable ${kind} rows keep the bounds`, () => {
    for (const schema of schemasOf(create({ minRows: 2, nullable: true, required: true }))) {
      assert.equal(schema.parse(null), null);
      assert.deepEqual(codesOf(schema, rowsOf(row, 1)), ["too_small"]);
    }
  });

  test(`a write applies the ${kind} row bounds of the derived schema`, async () => {
    const write = (required, count) => writeDocument({
      fields: compiled({ rows: create({ minRows: 2, maxRows: 3, required }) }),
      data: { rows: rowsOf(row, count) },
    });

    for (const required of [false, true]) {
      await assert.rejects(write(required, 1), ValidationError);
      await assert.rejects(write(required, 4), ValidationError);
      assert.equal((await write(required, 2)).rows.length, 2);
    }
    assert.deepEqual((await write(false, 0)).rows, []);
    await assert.rejects(write(true, 0), ValidationError);
  });

  test(`a default outside the ${kind} row bounds is refused at definition`, () => {
    const define = (options) => defineEntity({ name: "Defaults", fields: { rows: create({ minRows: 2, ...options }) } });
    const isInvalidDefault = (error) => isPayloadSchemaError(error, "INVALID_DEFAULT_VALUE");

    assert.throws(() => define({ required: true, defaultValue: [] }), isInvalidDefault);
    assert.throws(() => define({ defaultValue: rowsOf(row, 1) }), isInvalidDefault);
    assert.doesNotThrow(() => define({ defaultValue: [] }));
  });
}

const relationshipHolders = {
  owner: (owner) => owner,
  group: (owner) => field.group({ fields: { owner } }),
  array: (owner) => field.array({ fields: { owner } }),
  layout: (owner) => field.blocks({ blocks: { hero: { fields: { owner } } } }),
};
const relationshipValues = {
  owner: (id) => id,
  group: (owner) => ({ owner }),
  array: (owner) => [{ owner }],
  layout: (owner) => [{ blockType: "hero", owner }],
};
const holdersOf = (create) => Object.fromEntries(
  Object.entries(relationshipHolders).map(([name, hold]) => [name, hold(create())]),
);

test("an entity without its own relationship ID schema keeps the schemas of its fields", () => {
  const definitions = holdersOf(() => field.relationship({ relationTo: "users" }));
  const entity = defineEntity({ name: "Reused", fields: definitions });

  for (const [name, definition] of Object.entries(definitions)) {
    assert.equal(entity.fields[name].schema, definition.schema, name);
  }
});

test("relationshipIdSchema rebuilds only the schemas that hold a relationship it applies to", () => {
  const definitions = {
    ...holdersOf(() => field.relationship({ relationTo: "users", idSchema: z.number().int() })),
    plain: field.array({ minRows: 1, fields: { title: field.text() } }),
  };
  const entity = defineEntity({ name: "Rebuilt", relationshipIdSchema: z.uuid(), fields: definitions });

  for (const [name, definition] of Object.entries(definitions)) {
    assert.equal(entity.fields[name].schema, definition.schema, name);
  }
});

test("relationshipIdSchema reaches relationships in groups, arrays and blocks", async () => {
  const id = "550e8400-e29b-41d4-a716-446655440000";
  const definitions = holdersOf(() => field.relationship({ relationTo: "users" }));
  const entity = defineEntity({ name: "Nested", relationshipIdSchema: z.uuid(), fields: definitions });

  for (const [name, valueOf] of Object.entries(relationshipValues)) {
    assert.equal(entity.fields[name].schema.safeParse(valueOf(1)).success, false, name);
    assert.equal(entity.fields[name].schema.safeParse(valueOf(id)).success, true, name);
    assert.equal(definitions[name].schema.safeParse(valueOf(1)).success, true, name);
  }

  const hookOf = (compiledField) => compiledField.hooks.beforeValidate.at(-1);
  const payload = payloadFields(entity);
  const nested = [
    payload.field("owner"),
    payload.field("group").fields[0],
    payload.field("array").fields[0],
    payload.field("layout").blocks[0].fields[0],
  ];

  for (const compiledField of nested) {
    assert.equal(await hookOf(compiledField)({ value: id, path: ["owner"], req: {} }), id);
  }

  await assert.rejects(
    writeDocument({
      fields: payload.all(),
      data: Object.fromEntries(Object.entries(relationshipValues).map(([name, valueOf]) => [name, valueOf("one")])),
    }),
    (error) => {
      assert.ok(error instanceof ValidationError);
      assert.deepEqual(
        error.data.errors.map(({ message, path }) => [path, message]).sort(),
        ["array.0.owner", "group.owner", "layout.0.owner", "owner"].map((path) => [path, "Invalid UUID"]),
      );
      return true;
    },
  );
});

test("the fields of an entity take the ID schema of the next entity that has one", () => {
  const id = "550e8400-e29b-41d4-a716-446655440000";
  const definitions = holdersOf(() => field.relationship({ relationTo: "users" }));
  const { fields } = defineEntity({ name: "First", relationshipIdSchema: z.uuid(), fields: definitions });
  const inheriting = defineEntity({ name: "Inheriting", fields });
  const replacing = defineEntity({ name: "Replacing", relationshipIdSchema: z.number(), fields });

  for (const [name, valueOf] of Object.entries(relationshipValues)) {
    assert.equal(inheriting.fields[name].schema.safeParse(valueOf(id)).success, true, name);
    assert.equal(inheriting.fields[name].schema.safeParse(valueOf(1)).success, false, name);
    assert.equal(replacing.fields[name].schema.safeParse(valueOf(id)).success, false, name);
    assert.equal(replacing.fields[name].schema.safeParse(valueOf(1)).success, true, name);
  }
});
