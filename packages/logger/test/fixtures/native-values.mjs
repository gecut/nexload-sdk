/*
 * How values that are not plain objects are logged as a field. The file asserts by itself, so Node and Bun can both
 * run it: `node test/fixtures/native-values.mjs`, `bun test/fixtures/native-values.mjs`.
 */
import assert from "node:assert/strict";

import { createTestLogger } from "../../dist/testing.js";

const SECRET = "s3cret";

function entry(fields, options) {
  const { logger, entries } = createTestLogger(options);

  logger.info(fields);
  assert.equal(entries.length, 1);

  return entries[0];
}

const field = (value, options) => entry({ value }, options).value;
const line = (fields, options) => JSON.stringify(entry(fields, options));

class ShadowsGetter {
  constructor() {
    Object.defineProperty(this, "id", { value: 5, enumerable: true });
  }

  get id() {
    return 1;
  }
}

class OwnPhone {
  phone = SECRET;

  toJSON() {
    return { contact: this.phone };
  }
}

class PrivatePhone {
  #phone = SECRET;

  toJSON() {
    return { phone: this.#phone };
  }
}

class ReturnsItself {
  token = SECRET;
  id = 1;

  toJSON() {
    return this;
  }
}

const throwingToJSON = { toJSON() { throw new Error("no"); } };

// A custom path on every value must not change how these are written.
for (const options of [{}, { redact: { paths: ["*.iban"] } }, { redact: { paths: ["*.iban"], replaceDefaults: true } }]) {
  assert.equal(field(new URL("http://a.example/x"), options), "http://a.example/x");
  assert.deepEqual(field(Buffer.from("ab"), options), { type: "Buffer", data: [97, 98] });
  assert.equal(field(new Date(0), options), "1970-01-01T00:00:00.000Z");
  assert.equal(field(throwingToJSON, options), "[unable to serialize]");
  assert.equal(field(Object.assign(new Error("m"), { params: [SECRET] }), options).message, "m");
  assert.doesNotMatch(line({ error: Object.assign(new Error("m"), { params: [SECRET] }) }, options), /s3cret/);
}

assert.deepEqual(field(new ShadowsGetter()), { id: 5 });
assert.deepEqual(field(new OwnPhone()), { contact: "[REDACTED]" });
assert.deepEqual(field(new PrivatePhone()), { phone: "[REDACTED]" });
assert.deepEqual(field(new ReturnsItself()), { token: "[REDACTED]", id: 1 });
assert.doesNotMatch(line({
  headers: new Headers({ authorization: SECRET }),
  req: { headers: new Headers({ cookie: SECRET }) },
}), /s3cret/);

// On Bun a web object has a `toJSON`, and a copy of the object cannot run it.
for (const path of ["value.*", "value.authorization", "*.authorization"]) {
  const written = field(new Headers({ authorization: SECRET }), { redact: { paths: [path], replaceDefaults: true } });

  assert.deepEqual(written, typeof new Headers().toJSON === "function" ? { authorization: "[REDACTED]" } : {});
}

// Methods that a loop finds are no properties of the value.
function Order() {
  this.id = 1;
}
Order.prototype.total = () => 2;
assert.deepEqual(field(new Order(), { redact: { paths: ["value.*"] } }), { id: "[REDACTED]" });
assert.deepEqual(field(new Order(), { redact: { paths: ["value.name"] } }), { id: 1 });

// JSON reads `toJSON` once. A second one on the result must not bring a value back.
assert.doesNotMatch(line({ value: { toJSON: () => ({ id: 1, toJSON: () => ({ phone: SECRET }) }) } }), /s3cret/);

// `toJSON` of a value that a custom path censors reads the censored value.
class Customer {
  nationalCode = SECRET;
  name = "n";

  toJSON() {
    return { code: this.nationalCode, name: this.name, phone: "p" };
  }
}

for (const path of ["*.nationalCode", "value.nationalCode", "value[\"nationalCode\"]"]) {
  assert.deepEqual(
    field(new Customer(), { redact: { paths: [path] } }),
    { code: "[REDACTED]", name: "n", phone: "[REDACTED]" },
  );
}
