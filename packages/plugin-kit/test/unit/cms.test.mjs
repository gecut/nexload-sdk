import assert from "node:assert/strict";
import test from "node:test";

import { adminAction, constantTimeEqual, hasServiceToken, json, refusalStatus, sameInstant } from "../../dist/cms/index.js";
import { readClosure } from "../closure.mjs";

class OwnError extends Error {
  constructor(code) {
    super(code);
    this.code = code;
  }
}

const requestWith = (authorization) => ({ headers: new Headers(authorization === undefined ? {} : { authorization }) });

test("constantTimeEqual compares equal, different and different-length strings", async () => {
  assert.equal(await constantTimeEqual("secret", "secret"), true);
  assert.equal(await constantTimeEqual("secret", "secreT"), false);
  assert.equal(await constantTimeEqual("secret", "secret-longer"), false);
});

test("hasServiceToken needs the Bearer prefix and the exact token", async () => {
  assert.equal(await hasServiceToken(requestWith("Bearer token"), "token"), true);
  assert.equal(await hasServiceToken(requestWith("Bearer  token "), "token"), true);
  assert.equal(await hasServiceToken(requestWith("token"), "token"), false);
  assert.equal(await hasServiceToken(requestWith("Bearer other"), "token"), false);
  assert.equal(await hasServiceToken(requestWith(undefined), "token"), false);
});

test("sameInstant matches ISO strings of one instant in different formats", () => {
  assert.equal(sameInstant("2026-01-01T00:00:00.000Z", "2026-01-01T03:30:00.000+03:30"), true);
  assert.equal(sameInstant("2026-01-01T00:00:00Z", "2026-01-01T00:00:00.000Z"), true);
  assert.equal(sameInstant("2026-01-01T00:00:00.000Z", "2026-01-01T00:00:00.001Z"), false);
  assert.equal(sameInstant(null, "2026-01-01T00:00:00.000Z"), false);
  assert.equal(sameInstant(undefined, "2026-01-01T00:00:00.000Z"), false);
});

test("json answers with no-store and the status", async () => {
  const response = json(404, { code: "X" });

  assert.equal(response.status, 404);
  assert.equal(response.headers.get("cache-control"), "no-store");
  assert.deepEqual(await response.json(), { code: "X" });
});

test("refusalStatus reads the package table and falls back to 409", () => {
  assert.equal(refusalStatus("GONE", { GONE: 404 }), 404);
  assert.equal(refusalStatus("OTHER", { GONE: 404 }), 409);
});

test("refusalStatus ignores inherited keys", () => {
  for (const code of ["toString", "constructor", "__proto__"]) assert.equal(refusalStatus(code, { GONE: 404 }), 409, code);
});

function endpoint(run, isAdmin = () => true) {
  const warnings = [];
  const logger = { warn: (fields, message) => warnings.push({ fields, message }) };
  const config = {
    isAdmin,
    logger,
    isRefusal: (error) => error instanceof OwnError,
    statuses: { GONE: 404 },
    role: "an admin of demo",
  };

  return { warnings, endpoint: adminAction({ action: "retry", event: "demo.thing.retry", idField: "thingId", label: "Demo retry" }, config, run) };
}

test("adminAction answers 403 and logs for a caller that is not an admin", async () => {
  const { endpoint: built, warnings } = endpoint(async () => json(200, {}), () => false);
  const response = await built.handler({ routeParams: { id: "7" } });

  assert.equal(built.path, "/:id/retry");
  assert.equal(built.method, "post");
  assert.equal(response.status, 403);
  assert.deepEqual(warnings, [{ fields: { event: "demo.thing.retry_forbidden", action: "retry", thingId: "7" }, message: "Demo retry refused: caller is not an admin of demo" }]);
});

test("adminAction turns a package refusal into its status and code, and rethrows anything else", async () => {
  const refused = endpoint(async () => {
    throw new OwnError("GONE");
  });
  const response = await refused.endpoint.handler({ routeParams: { id: "7" } });

  assert.equal(response.status, 404);
  assert.deepEqual(await response.json(), { code: "GONE" });
  assert.deepEqual(refused.warnings[0], { fields: { event: "demo.thing.retry_refused", action: "retry", thingId: "7", code: "GONE" }, message: "Demo retry refused" });

  const other = new Error("db down");
  const crashed = endpoint(async () => {
    throw other;
  });

  await assert.rejects(crashed.endpoint.handler({ routeParams: { id: "7" } }), (error) => error === other);
});

test("the api entry imports no payload", () => {
  const built = readClosure(new URL("../../dist/api/index.js", import.meta.url));

  assert.doesNotMatch(built, /(?:from\s*|import\s*\(\s*|require\s*\(\s*)["']payload(?:\/[^"']*)?["']/);
});
