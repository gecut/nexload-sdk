import assert from "node:assert/strict";
import test from "node:test";

import { z } from "zod";

import { defineSmsAdapter, defineSmsAdapterDescriptor, mockSmsDescriptor } from "../../dist/index.js";

const base = { credentials: z.object({ apiKey: z.string() }), mapping: z.object({ id: z.string() }) };

test("descriptor type must be kebab-case", () => {
  assert.equal(defineSmsAdapterDescriptor({ type: "my-sms", ...base }).type, "my-sms");
  for (const type of ["", "My", "1sms", "sms_x"]) assert.throws(() => defineSmsAdapterDescriptor({ type, ...base }), /Invalid adapter type/);
});

test("descriptor needs zod credentials and mapping schemas", () => {
  assert.throws(() => defineSmsAdapterDescriptor({ type: "x", credentials: {}, mapping: base.mapping }), /credentials/);
  assert.throws(() => defineSmsAdapterDescriptor({ type: "x", credentials: base.credentials, mapping: {} }), /mapping/);
});

test("descriptor is frozen", () => {
  assert.equal(Object.isFrozen(defineSmsAdapterDescriptor({ type: "x", ...base })), true);
});

test("adapter needs send and redact", () => {
  const descriptor = defineSmsAdapterDescriptor({ type: "x", ...base });

  assert.throws(() => defineSmsAdapter(descriptor, { redact: (raw) => raw }), /send/);
  assert.throws(() => defineSmsAdapter(descriptor, { send: async () => ({ status: "sent" }) }), /redact/);

  const adapter = defineSmsAdapter(descriptor, { send: async () => ({ status: "sent" }), redact: (raw) => raw });

  assert.equal(adapter.descriptor, descriptor);
  assert.equal(Object.isFrozen(adapter), true);
});

test("mockSmsDescriptor", () => {
  assert.equal(mockSmsDescriptor.type, "mock");
  assert.equal(mockSmsDescriptor.testCredentials({ apiKey: "test" }), true);
  assert.equal(mockSmsDescriptor.mapping.safeParse({ template: "otp" }).success, true);
});
