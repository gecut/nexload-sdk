import assert from "node:assert/strict";
import test from "node:test";
import { defineAdapter, defineAdapterDescriptor, mockDescriptor } from "../../dist/index.js";

const request = async () => ({ authority: "a", redirect: { method: "GET", url: "https://x" } });
const verify = async () => ({ status: "pending" });
const parseCallback = async () => ({ outcomeHint: "unknown" });
const redact = (raw) => raw;

test("defineAdapter rejects capability without function", () => {
  const d = defineAdapterDescriptor({ ...mockDescriptor, type: "x", capabilities: { cancel: true } });
  assert.throws(() => defineAdapter(d, { request, verify, parseCallback, redact }), /cancel/);
});

test("defineAdapter rejects function without capability", () => {
  const d = defineAdapterDescriptor({ ...mockDescriptor, type: "x", capabilities: {} });
  assert.throws(() => defineAdapter(d, { request, verify, parseCallback, redact, inquiry: verify }), /inquiry/);
});

test("defineAdapter accepts matching capabilities", () => {
  const d = defineAdapterDescriptor({ ...mockDescriptor, type: "x", capabilities: { inquiry: true } });
  const adapter = defineAdapter(d, { request, verify, parseCallback, redact, inquiry: verify });
  assert.equal(adapter.descriptor.type, "x");
});

test("descriptor rejects reserved type", () => {
  assert.throws(() => defineAdapterDescriptor({ ...mockDescriptor, type: "card-to-card" }));
});

test("descriptor rejects malformed type", () => {
  for (const type of ["", "Zibal", "1x", "a_b", "a b"]) {
    assert.throws(() => defineAdapterDescriptor({ ...mockDescriptor, type }), undefined, type);
  }
});

test("descriptor rejects non-positive timing", () => {
  assert.throws(() => defineAdapterDescriptor({ ...mockDescriptor, type: "x", timing: { verifyDeadlineMs: 0, reconcileAfterMs: 1 } }));
  assert.throws(() => defineAdapterDescriptor({ ...mockDescriptor, type: "x", timing: { verifyDeadlineMs: 1, reconcileAfterMs: -1 } }));
});

test("descriptor rejects timing that no date can hold", () => {
  for (const value of [Number.POSITIVE_INFINITY, Number.NaN]) {
    assert.throws(() => defineAdapterDescriptor({ ...mockDescriptor, type: "x", timing: { verifyDeadlineMs: value, reconcileAfterMs: 1 } }), /Adapter timing values must be positive/);
    assert.throws(() => defineAdapterDescriptor({ ...mockDescriptor, type: "x", timing: { verifyDeadlineMs: 1, reconcileAfterMs: value } }), /Adapter timing values must be positive/);
  }
});

test("descriptor is frozen", () => {
  assert.ok(Object.isFrozen(mockDescriptor));
});
