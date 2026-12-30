import assert from "node:assert/strict";
import { cp, mkdir, rm } from "node:fs/promises";
import test, { after } from "node:test";

import { defineEntity, field, isPayloadSchemaError, PayloadSchemaError } from "../../dist/index.js";
import { payloadFields } from "../../dist/payload/index.js";
import { writeDocument } from "../fixtures/write.mjs";

// A second copy of the built package, as a package manager installs it for another version or another set of peers.
const packageRoot = new URL("../../", import.meta.url);
const copyRoot = new URL(`node_modules/.cache/second-copy-${process.pid}/`, packageRoot);

after(() => rm(copyRoot, { recursive: true, force: true }));
await mkdir(copyRoot, { recursive: true });
for (const entry of ["dist", "package.json"]) {
  await cp(new URL(entry, packageRoot), new URL(entry, copyRoot), { recursive: true });
}
const other = {
  ...await import(new URL("dist/index.js", copyRoot)),
  ...await import(new URL("dist/payload/index.js", copyRoot)),
};
const majorHint = /An object of another major version of this package is not accepted\.$/;

function articleOf(copy) {
  return copy.defineEntity({
    name: "Article",
    fields: { title: copy.field.text({ required: true, trim: true, minLength: 3 }) },
  });
}

/** The error that `run` throws. */
function thrownBy(run) {
  try {
    run();
  } catch (error) {
    return error;
  }

  return assert.fail("nothing was thrown");
}

test("the copies are two modules", () => {
  assert.notEqual(other.defineEntity, defineEntity);
  assert.notEqual(other.PayloadSchemaError, PayloadSchemaError);
});

test("payloadFields compiles an entity of another copy", async () => {
  const fields = payloadFields(articleOf(other)).all();

  assert.deepEqual(fields.map(({ name, type }) => [name, type]), [["title", "text"]]);
  assert.equal((await writeDocument({ fields, data: { title: " abc " } })).title, "abc");
  await assert.rejects(
    writeDocument({ fields, data: { title: "a" } }),
    ({ data }) => data.errors[0].path === "title",
  );
});

test("defineEntity accepts fields of another copy, also inside a container", () => {
  const entity = defineEntity({
    name: "Mixed",
    fields: {
      title: other.field.text({ required: true }),
      seo: field.group({ fields: { summary: other.field.text() } }),
    },
  });
  const compiled = payloadFields(entity).all();

  assert.deepEqual(compiled.map(({ name }) => name), ["title", "seo"]);
  assert.deepEqual(compiled[1].fields.map(({ name }) => name), ["summary"]);
  assert.equal(entity.schema(({ pick }) => pick(["title"])).safeParse({ title: "a" }).success, true);
});

test("an error of another copy is recognised", () => {
  const error = thrownBy(() => other.payloadFields({}));

  assert.equal(isPayloadSchemaError(error), true);
  assert.equal(isPayloadSchemaError(error, "INVALID_ENTITY"), true);
  assert.equal(isPayloadSchemaError(error, "UNKNOWN_FIELD"), false);
  assert.equal(error instanceof PayloadSchemaError, true);
  assert.equal(Object.getOwnPropertySymbols(error).some((key) => Object.propertyIsEnumerable.call(error, key)), false);
});

test("an error of another copy passes through unchanged", () => {
  const error = thrownBy(() => other.payloadFields({}));

  assert.equal(thrownBy(() => articleOf({ defineEntity, field }).schema(() => { throw error; })), error);
});

test("an error that only looks the same is refused", () => {
  const { code, data, message, phase } = thrownBy(() => payloadFields({}));
  const lookalike = Object.assign(new Error(message), { name: "PayloadSchemaError", code, data, phase });

  for (const value of [lookalike, { ...lookalike }, null, undefined, "INVALID_ENTITY"]) {
    assert.equal(isPayloadSchemaError(value), false);
    assert.equal(isPayloadSchemaError(value, "INVALID_ENTITY"), false);
    assert.equal(value instanceof PayloadSchemaError, false);
  }
});

test("instanceof of a subclass accepts only that subclass", () => {
  class HostError extends PayloadSchemaError {}
  const options = { phase: "internal", message: "host", data: { invariant: "host" } };
  const own = new HostError("INTERNAL_INVARIANT_VIOLATION", options);

  assert.equal(own instanceof HostError, true);
  assert.equal(own instanceof PayloadSchemaError, true);
  assert.equal(new PayloadSchemaError("INTERNAL_INVARIANT_VIOLATION", options) instanceof HostError, false);
});

test("the guard leaves the report to a validate of another copy", async () => {
  const [title, code] = payloadFields(defineEntity({
    name: "Guarded", fields: { title: field.text({ minLength: 3 }), code: field.text({ minLength: 3 }) },
  })).all();
  const [replaced] = other.payloadFields(articleOf(other)).all();

  await assert.rejects(
    writeDocument({ fields: [{ ...title, validate: replaced.validate }, code], data: { title: "a", code: "b" } }),
    ({ data }) => {
      assert.deepEqual(data.errors.map(({ path }) => path), ["title", "code"]);

      return true;
    },
  );
});

test("an object without its own brand is refused and the message names the major version", () => {
  const entity = articleOf(other);

  for (const value of [{ ...entity }, Object.create(entity), { [Symbol("payload-schema.entity-binding")]: {} }]) {
    const error = thrownBy(() => payloadFields(value));

    assert.equal(isPayloadSchemaError(error, "INVALID_ENTITY"), true);
    assert.match(error.message, majorHint);
  }
  assert.throws(() => defineEntity({ name: "Plain", fields: { title: { ...other.field.text() } } }), majorHint);
});
