import assert from "node:assert/strict";
import test from "node:test";

import { createSealer, SealError } from "../../dist/index.js";
import { createOpener } from "../../dist/open/index.js";
import { escaped, flipPart, keyPair, rewriteHeader, sealCode } from "./fixtures.mjs";

const { publicKey, privateKey } = keyPair();
const PURPOSE = "nexload:test";
const sealer = createSealer({ publicKey, purpose: PURPOSE });
const opener = createOpener({ privateKeys: [privateKey], purpose: PURPOSE });

test("round trip for objects, arrays, strings, numbers, booleans, null and Persian text", async () => {
  const values = [
    { apiKey: "k-123", nested: { list: [1, 2, 3], flag: false } },
    [1, "two", null, { three: 3 }],
    "plain string",
    42,
    -0.5,
    true,
    null,
    { merchant: "فروشگاه نمونه", note: "سلام، این یک متن فارسی است ۱۲۳" },
  ];
  for (const value of values) {
    assert.deepEqual(await opener.open(await sealer.seal(value)), value);
  }
});

test("keyIds lists the derived kid", async () => {
  assert.deepEqual(await opener.keyIds(), [await sealer.keyId()]);
});

test("wrong purpose is SEAL_PURPOSE_MISMATCH", async () => {
  const token = await createSealer({ publicKey, purpose: "nexload:other" }).seal({ a: 1 });
  await assert.rejects(opener.open(token), sealCode("SEAL_PURPOSE_MISMATCH"));
});

test("a header rewritten to the opener's purpose fails authentication", async () => {
  const token = await createSealer({ publicKey, purpose: "nexload:other" }).seal({ a: 1 });
  const forged = rewriteHeader(token, (header) => ({ ...header, purpose: PURPOSE }));
  await assert.rejects(opener.open(forged), sealCode("SEAL_INVALID"));
});

test("any other header change fails authentication", async () => {
  const token = await sealer.seal({ a: 1 });
  await assert.rejects(opener.open(rewriteHeader(token, (header) => ({ ...header, extra: 1 }))), sealCode("SEAL_INVALID"));
});

test("tampered iv, ciphertext or tag is SEAL_INVALID", async () => {
  const token = await sealer.seal({ secret: "value" });
  for (const index of [2, 3, 4]) {
    await assert.rejects(opener.open(flipPart(token, index)), sealCode("SEAL_INVALID"));
  }
});

test("truncated tokens and garbage are SEAL_INVALID", async () => {
  const token = await sealer.seal({ a: 1 });
  const cases = [token.slice(0, -4), token.split(".").slice(0, 4).join("."), "", "garbage", "a.b.c.d.e", 42, undefined, null];
  for (const bad of cases) {
    await assert.rejects(opener.open(bad), sealCode("SEAL_INVALID"), `case ${String(bad).slice(0, 20)}`);
  }
});

test("errors from the open entry are instances of the root SealError", async () => {
  await assert.rejects(opener.open("garbage"), (error) => error instanceof SealError);
});

test("\\n-escaped private PEM opens", async () => {
  const oneLine = createOpener({ privateKeys: [escaped(privateKey)], purpose: PURPOSE });
  assert.deepEqual(await oneLine.open(await sealer.seal("ok")), "ok");
});

test("config shape errors are TypeError", () => {
  assert.throws(() => createOpener({ privateKeys: [], purpose: PURPOSE }), TypeError);
  assert.throws(() => createOpener({ privateKeys: undefined, purpose: PURPOSE }), TypeError);
  assert.throws(() => createOpener({ privateKeys: [privateKey], purpose: "" }), TypeError);
  for (const cacheTtlMs of [-1, Number.NaN, Number.POSITIVE_INFINITY, "60"]) {
    assert.throws(() => createOpener({ privateKeys: [privateKey], purpose: PURPOSE, cacheTtlMs }), TypeError);
  }
});

test("concurrent opens of one token give equal values that share nothing", async () => {
  const value = { apiKey: "k-123", list: [1] };
  const token = await sealer.seal(value);
  const opened = await Promise.all(Array.from({ length: 20 }, () => opener.open(token)));
  for (const one of opened) assert.deepEqual(one, value);
  assert.equal(new Set(opened).size, 20);
  assert.equal(new Set(opened.map((one) => one.list)).size, 20);
});
