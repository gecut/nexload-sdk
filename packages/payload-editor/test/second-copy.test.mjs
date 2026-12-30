import assert from "node:assert/strict";
import { cp, mkdir, rm } from "node:fs/promises";
import test, { after } from "node:test";

import {
  createEditor,
  defineEditorPreset,
  isPayloadEditorConfigError,
  PayloadEditorConfigError,
} from "../dist/index.js";
import { resolveEditor } from "./helpers.mjs";

// A second copy of the built package, as a package manager installs it for another version or another set of peers.
const packageRoot = new URL("../", import.meta.url);
const copyRoot = new URL(`node_modules/.cache/second-copy-${process.pid}/`, packageRoot);

after(() => rm(copyRoot, { recursive: true, force: true }));
await mkdir(copyRoot, { recursive: true });
for (const entry of ["dist", "package.json"]) {
  await cp(new URL(entry, packageRoot), new URL(entry, copyRoot), { recursive: true });
}
const other = await import(new URL("dist/index.js", copyRoot));
const majorHint = /An object of another major version of this package is not accepted\.$/;

/** The error that `run` throws. */
function thrownBy(run) {
  try {
    run();
  } catch (error) {
    return error;
  }

  return assert.fail("nothing was thrown");
}

/** A preset as a copy with the same format version writes it. */
function brandedPreset(features) {
  return Object.defineProperty({ features }, Symbol.for("@nexload-sdk/payload-editor/preset@1"), { value: true });
}

test("createEditor accepts a preset of another copy", async () => {
  assert.notEqual(other.defineEditorPreset, defineEditorPreset);
  const features = { paragraph: true, heading: { sizes: ["h2"] } };
  const keysOf = async (preset) => [
    ...(await resolveEditor(createEditor({ preset, features: { bold: true } }))).editorConfig.resolvedFeatureMap.keys(),
  ];

  assert.deepEqual(
    await keysOf(other.defineEditorPreset({ features })),
    await keysOf(defineEditorPreset({ features })),
  );
});

test("an error of another copy is recognised", () => {
  const error = thrownBy(() => other.createEditor({ preset: "unknown" }));

  assert.equal(isPayloadEditorConfigError(error), true);
  assert.equal(isPayloadEditorConfigError(error, "PAYLOAD_EDITOR_UNKNOWN_PRESET"), true);
  assert.equal(isPayloadEditorConfigError(error, "PAYLOAD_EDITOR_UNKNOWN_FEATURE"), false);
  assert.equal(error instanceof PayloadEditorConfigError, true);
  assert.equal(error instanceof TypeError, true);
  assert.equal(Object.getOwnPropertySymbols(error).some((key) => Object.propertyIsEnumerable.call(error, key)), false);
});

test("an error that only looks the same is refused", () => {
  const { code, message, path } = thrownBy(() => createEditor({ preset: "unknown" }));
  const lookalike = Object.assign(new TypeError(message), { name: "PayloadEditorConfigError", code, path });

  for (const value of [lookalike, { ...lookalike }, null, undefined, code]) {
    assert.equal(isPayloadEditorConfigError(value), false);
    assert.equal(isPayloadEditorConfigError(value, code), false);
    assert.equal(value instanceof PayloadEditorConfigError, false);
  }
});

test("instanceof of a subclass accepts only that subclass", () => {
  class HostError extends PayloadEditorConfigError {}
  const args = ["PAYLOAD_EDITOR_UNKNOWN_PRESET", "preset", "host"];

  assert.equal(new HostError(...args) instanceof HostError, true);
  assert.equal(new HostError(...args) instanceof PayloadEditorConfigError, true);
  assert.equal(new PayloadEditorConfigError(...args) instanceof HostError, false);
});

test("an object without its own brand is refused and the message names the major version", () => {
  const preset = other.defineEditorPreset({ features: { paragraph: true } });

  for (const value of [{ ...preset }, Object.create(preset), { features: {} }, {}, null]) {
    const error = thrownBy(() => createEditor({ preset: value }));

    assert.equal(isPayloadEditorConfigError(error, "PAYLOAD_EDITOR_UNKNOWN_PRESET"), true);
    assert.equal(error.path, "preset");
    assert.match(error.message, majorHint);
  }
});

test("the features of a preset of another copy are checked", () => {
  const cases = [
    [{ paragraph: true, table: true }, "PAYLOAD_EDITOR_UNKNOWN_FEATURE", "preset.features.table"],
    [{ heading: { sizes: ["h9"] } }, "PAYLOAD_EDITOR_INVALID_HEADING_SIZES", "preset.features.heading.sizes"],
    [undefined, "PAYLOAD_EDITOR_INVALID_FEATURE_OPTIONS", "preset.features"],
  ];

  for (const [features, code, path] of cases) {
    const error = thrownBy(() => createEditor({ preset: brandedPreset(features) }));

    assert.deepEqual([error.code, error.path], [code, path]);
  }
});
