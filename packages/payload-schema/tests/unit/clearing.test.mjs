import assert from "node:assert/strict";
import test from "node:test";

import { field } from "../../dist/index.js";
import { compiled, writeDocument } from "../fixtures/write.mjs";

const optionalFields = [
  ["text with a pattern", (options) => field.text({ ...options, pattern: /^\d{10}$/u }), "0123456789"],
  ["text with minLength", (options) => field.text({ ...options, minLength: 3 }), "abc"],
  ["text", (options) => field.text(options), "abc"],
  ["textarea with minLength", (options) => field.textarea({ ...options, minLength: 3 }), "abc"],
  ["slug", (options) => field.slug(options), "abc"],
  ["date", (options) => field.date({ ...options, minimum: "2026-01-01T00:00:00Z" }), "2026-06-01T00:00:00.000Z"],
];

for (const [label, create, stored] of optionalFields) {
  for (const options of [{}, { nullable: true }, { required: false }]) {
    test(`an empty string clears an optional ${label} ${JSON.stringify(options)}`, async () => {
      for (const empty of ["", "   "]) {
        const saved = await writeDocument({
          fields: compiled({ code: create(options) }),
          doc: { code: stored },
          data: { code: empty },
          operation: "update",
        });

        assert.equal(saved.code, null);
      }
    });
  }
}

test("a slug that normalizes to nothing is stored as null", async () => {
  const saved = await writeDocument({ fields: compiled({ handle: field.slug() }), data: { handle: "---" } });

  assert.equal(saved.handle, null);
});

test("an empty string clears an optional child of a group and of an array", async () => {
  const child = () => ({ code: field.text({ pattern: /^\d+$/u }) });
  const saved = await writeDocument({
    fields: compiled({ meta: field.group({ fields: child() }), rows: field.array({ fields: child() }) }),
    data: { meta: { code: "" }, rows: [{ code: " " }, { code: "12" }] },
  });

  assert.equal(saved.meta.code, null);
  assert.deepEqual(saved.rows.map(({ code }) => code), [null, "12"]);
});

test("a wrong value that is not empty is still refused", async () => {
  await assert.rejects(
    writeDocument({ fields: compiled({ code: field.text({ pattern: /^\d{10}$/u }) }), data: { code: "12" } }),
    (error) => error.name === "ValidationError" && error.data.errors[0].path === "code",
  );
});

test("the derived schema of an optional field does not accept an empty string", () => {
  assert.equal(field.text({ nullable: true, pattern: /^\d{10}$/u }).schema.safeParse("").success, false);
  assert.equal(field.textarea({ nullable: true, minLength: 3 }).schema.safeParse("").success, false);
  assert.equal(field.slug({ nullable: true }).schema.safeParse("").success, false);
  assert.equal(field.date({ nullable: true }).schema.safeParse("").success, false);
});

test("a required field keeps the empty string and Payload reports it", async () => {
  for (const definition of [field.text({ required: true }), field.textarea({ required: true, trim: true })]) {
    await assert.rejects(
      writeDocument({ fields: compiled({ title: definition }), data: { title: "" } }),
      (error) => {
        assert.deepEqual(
          error.data.errors.map(({ path, message }) => [path, message]),
          [["title", "en:validation:required"]],
        );
        return true;
      },
    );
  }
});

test("a required slug and a required date without content are refused at their path", async () => {
  for (const [definition, value] of [[field.slug({ required: true }), "---"], [field.date({ required: true }), ""]]) {
    await assert.rejects(
      writeDocument({ fields: compiled({ value: definition }), data: { value } }),
      (error) => error.name === "ValidationError" && error.status === 400 && error.data.errors[0].path === "value",
    );
  }
});
