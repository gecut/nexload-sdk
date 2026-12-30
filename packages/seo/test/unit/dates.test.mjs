import assert from "node:assert/strict";
import test from "node:test";
import { resolvePublicDates } from "../../dist/internal.js";

const CREATED = "2020-01-01T00:00:00.000Z";
const STORED = "2021-01-01T00:00:00.000Z";
const STORED_CONTENT = "2022-01-01T00:00:00.000Z";
const GIVEN = "2019-03-01T00:00:00.000Z";
const GIVEN_CONTENT = "2019-04-01T00:00:00.000Z";
const NOW = "2026-12-30T00:00:00.000Z";

const resolve = (input) =>
  resolvePublicDates({
    kind: "public-update",
    wasPublic: true,
    stored: { createdAt: CREATED, publishedAt: null, contentUpdatedAt: null },
    incoming: {},
    now: NOW,
    ...input,
  });

const dated = { createdAt: CREATED, publishedAt: STORED, contentUpdatedAt: STORED_CONTENT };
const undated = { createdAt: CREATED, publishedAt: null, contentUpdatedAt: null };
const given = { publishedAt: GIVEN, contentUpdatedAt: GIVEN_CONTENT };

test("publishedAt: the stored date wins for every kind of write", () => {
  for (const kind of ["draft-only", "publish", "public-update"]) {
    for (const wasPublic of [true, false]) {
      assert.equal(resolve({ kind, wasPublic, stored: dated, incoming: given }).publishedAt, STORED);
    }
  }
});

test("publishedAt: a given date comes before createdAt and the time of the write", () => {
  for (const kind of ["draft-only", "publish", "public-update"]) {
    for (const wasPublic of [true, false]) {
      assert.equal(resolve({ kind, wasPublic, stored: undated, incoming: given }).publishedAt, GIVEN);
    }
  }
  assert.equal(
    resolve({ kind: "publish", wasPublic: false, stored: null, incoming: given }).publishedAt,
    GIVEN,
  );
});

test("publishedAt: a document that was public without a date gets its createdAt", () => {
  for (const kind of ["draft-only", "publish", "public-update"]) {
    assert.equal(resolve({ kind }).publishedAt, CREATED);
  }
});

test("publishedAt: a first publish without a given date gets the time of the write", () => {
  assert.equal(resolve({ kind: "publish", wasPublic: false, stored: null }).publishedAt, NOW);
  assert.equal(resolve({ kind: "publish", wasPublic: false }).publishedAt, NOW);
});

test("publishedAt: a draft that was never public has none", () => {
  assert.equal(resolve({ kind: "draft-only", wasPublic: false, stored: null }).publishedAt, null);
  assert.equal(resolve({ kind: "draft-only", wasPublic: false }).publishedAt, null);
});

test("contentUpdatedAt on a publish: now if one is stored, else given, else publishedAt", () => {
  const publish = (input) => resolve({ kind: "publish", wasPublic: false, ...input }).contentUpdatedAt;

  assert.equal(publish({ stored: dated, incoming: given }), NOW);
  assert.equal(publish({ incoming: given }), GIVEN_CONTENT);
  assert.equal(publish({ incoming: { publishedAt: GIVEN } }), GIVEN);
  // An imported draft. A document that was public before has a stored contentUpdatedAt, see the integration cases.
  assert.equal(publish({ stored: { ...undated, publishedAt: STORED } }), STORED);
  assert.equal(publish({ stored: { ...undated, publishedAt: STORED, contentUpdatedAt: STORED } }), NOW);
  assert.equal(publish({ stored: null }), NOW);
});

test("contentUpdatedAt on every other write: stored, else given, else null", () => {
  for (const kind of ["draft-only", "public-update"]) {
    assert.equal(resolve({ kind, stored: dated, incoming: given }).contentUpdatedAt, STORED_CONTENT);
    assert.equal(resolve({ kind, incoming: given }).contentUpdatedAt, GIVEN_CONTENT);
    assert.equal(resolve({ kind }).contentUpdatedAt, null);
  }
});

test("a Date becomes its ISO string", () => {
  assert.deepEqual(
    resolve({
      kind: "publish",
      incoming: { publishedAt: new Date(GIVEN), contentUpdatedAt: new Date(GIVEN_CONTENT) },
    }),
    given,
  );
  assert.equal(resolve({ stored: { createdAt: new Date(CREATED) } }).publishedAt, CREATED);
});

test("an empty value is not a given date", () => {
  for (const empty of ["", null, undefined]) {
    assert.deepEqual(
      resolve({
        kind: "publish",
        wasPublic: false,
        incoming: { publishedAt: empty, contentUpdatedAt: empty },
      }),
      { publishedAt: NOW, contentUpdatedAt: NOW },
    );
  }
});

test("a value that is no date is returned as it is, so that Payload refuses it", () => {
  const invalidDate = new Date("no date");

  for (const invalid of ["no date", invalidDate, 1551398400000]) {
    assert.equal(resolve({ incoming: { publishedAt: invalid } }).publishedAt, invalid);
    assert.equal(resolve({ incoming: { contentUpdatedAt: invalid } }).contentUpdatedAt, invalid);
  }
});
