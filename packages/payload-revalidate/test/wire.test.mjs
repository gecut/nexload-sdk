import assert from "node:assert/strict";
import { createHmac } from "node:crypto";
import { createRequire } from "node:module";
import { test } from "node:test";

import {
  MAX_BODY_BYTES,
  MAX_TARGETS,
  REVALIDATE_ENDPOINT,
  SIGNATURE_HEADER,
  TIMESTAMP_HEADER,
  TIMESTAMP_WINDOW_SECONDS,
  signRevalidateRequest,
  verifyRevalidateRequest,
} from "../dist/index.js";

const require = createRequire(import.meta.url);

test("exports wire constants", () => {
  assert.equal(REVALIDATE_ENDPOINT, "/api/revalidate");
  assert.equal(MAX_TARGETS, 50);
  assert.equal(MAX_BODY_BYTES, 8192);
  assert.equal(TIMESTAMP_WINDOW_SECONDS, 60);
  assert.equal(TIMESTAMP_HEADER, "x-revalidate-timestamp");
  assert.equal(SIGNATURE_HEADER, "x-revalidate-signature");
});

test("sign then verify round-trips", () => {
  const body = JSON.stringify({ tags: ["product:fa:میز"] });
  const secret = "s3cret";
  const timestamp = 1700000000;

  const signed = signRevalidateRequest({ body, secret, timestamp });

  assert.equal(signed.timestamp, "1700000000");
  assert.match(signed.signature, /^[A-Za-z0-9_-]+$/);
  assert.equal(
    verifyRevalidateRequest({
      body,
      timestamp: signed.timestamp,
      signature: signed.signature,
      secret,
      now: 1700000000,
    }),
    true,
  );
});

test("known vector matches HMAC-SHA256 base64url", () => {
  const expected = createHmac("sha256", "k")
    .update("1.{}")
    .digest("base64url");

  const { signature, timestamp } = signRevalidateRequest({
    body: "{}",
    secret: "k",
    timestamp: 1,
  });

  assert.equal(timestamp, "1");
  assert.equal(signature, expected);
});

test("rejects tampered body", () => {
  const signed = signRevalidateRequest({
    body: '{"tags":["a"]}',
    secret: "s3cret",
    timestamp: 1700000000,
  });

  assert.equal(
    verifyRevalidateRequest({
      body: '{"tags":["b"]}',
      timestamp: signed.timestamp,
      signature: signed.signature,
      secret: "s3cret",
      now: 1700000000,
    }),
    false,
  );
});

test("rejects wrong secret", () => {
  const body = '{"tags":["a"]}';
  const signed = signRevalidateRequest({
    body,
    secret: "s3cret",
    timestamp: 1700000000,
  });

  assert.equal(
    verifyRevalidateRequest({
      body,
      timestamp: signed.timestamp,
      signature: signed.signature,
      secret: "wrong",
      now: 1700000000,
    }),
    false,
  );
});

test("accepts any key of a secret array", () => {
  const body = '{"tags":["a"]}';
  const signed = signRevalidateRequest({
    body,
    secret: "new",
    timestamp: 1700000000,
  });

  assert.equal(
    verifyRevalidateRequest({
      body,
      timestamp: signed.timestamp,
      signature: signed.signature,
      secret: ["old", "new"],
      now: 1700000000,
    }),
    true,
  );
});

test("rejects timestamp outside ±60 s", () => {
  const body = "{}";
  const secret = "s3cret";
  const ts = 1700000000;
  const signed = signRevalidateRequest({ body, secret, timestamp: ts });

  assert.equal(
    verifyRevalidateRequest({
      body,
      timestamp: signed.timestamp,
      signature: signed.signature,
      secret,
      now: ts + 61,
    }),
    false,
  );

  assert.equal(
    verifyRevalidateRequest({
      body,
      timestamp: signed.timestamp,
      signature: signed.signature,
      secret,
      now: ts - 61,
    }),
    false,
  );

  assert.equal(
    verifyRevalidateRequest({
      body,
      timestamp: signed.timestamp,
      signature: signed.signature,
      secret,
      now: ts + 60,
    }),
    true,
  );
});

test("rejects malformed input without throwing", () => {
  const body = "{}";
  const secret = "s3cret";
  const ts = 1700000000;
  const signed = signRevalidateRequest({ body, secret, timestamp: ts });

  assert.equal(
    verifyRevalidateRequest({
      body,
      timestamp: "abc",
      signature: signed.signature,
      secret,
      now: ts,
    }),
    false,
  );

  assert.equal(
    verifyRevalidateRequest({
      body,
      timestamp: "1.5",
      signature: signed.signature,
      secret,
      now: ts,
    }),
    false,
  );

  assert.equal(
    verifyRevalidateRequest({
      body,
      timestamp: null,
      signature: signed.signature,
      secret,
      now: ts,
    }),
    false,
  );

  assert.equal(
    verifyRevalidateRequest({
      body,
      timestamp: signed.timestamp,
      signature: null,
      secret,
      now: ts,
    }),
    false,
  );

  assert.equal(
    verifyRevalidateRequest({
      body,
      timestamp: signed.timestamp,
      signature: "",
      secret,
      now: ts,
    }),
    false,
  );
});

test("require() loads the package and gives signRevalidateRequest", () => {
  const required = require("../dist/index.js");
  assert.equal(required.signRevalidateRequest, signRevalidateRequest);
});
