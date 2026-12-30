import assert from "node:assert/strict";
import test from "node:test";

import { createServerFeature } from "@payloadcms/richtext-lexical";

import {
  PayloadEditorConfigError,
  createEditor,
} from "../dist/index.js";
import { resolveEditor } from "./helpers.mjs";

const CustomFeature = createServerFeature({ key: "custom", feature: {} });

test("appends native extensions and passes admin configuration", async () => {
  const admin = { hideGutter: true };
  const adapter = await resolveEditor(createEditor({
    admin,
    features: { paragraph: true },
    extendFeatures: [CustomFeature()],
  }));

  assert.equal(adapter.features.some((feature) => feature.key === "custom"), true);
  assert.deepEqual(adapter.FieldComponent.serverProps.admin, admin);
});

test("passes the Lexical configuration and keeps the features of the definition", async () => {
  const lexical = { namespace: "docs", theme: { paragraph: "wide" } };
  const plain = await resolveEditor(createEditor({ preset: "compact" }));
  const adapter = await resolveEditor(createEditor({ preset: "compact", lexical }));

  assert.deepEqual(adapter.editorConfig.lexical, lexical);
  assert.deepEqual(
    adapter.features.map((feature) => feature.key),
    plain.features.map((feature) => feature.key),
  );
  assert.equal(plain.editorConfig.lexical, undefined);
});

test("rejects managed and native duplicate feature keys before Payload", () => {
  assert.throws(
    () => createEditor({
      features: { paragraph: true },
      extendFeatures: [CustomFeature(), CustomFeature()],
    }),
    (error) => error instanceof PayloadEditorConfigError
      && error.code === "PAYLOAD_EDITOR_DUPLICATE_FEATURE"
      && error.path === "extendFeatures[1]",
  );

  const ParagraphReplacement = createServerFeature({ key: "paragraph", feature: {} });
  assert.throws(
    () => createEditor({
      features: { paragraph: true },
      extendFeatures: [ParagraphReplacement()],
    }),
    (error) => error instanceof PayloadEditorConfigError
      && error.code === "PAYLOAD_EDITOR_DUPLICATE_FEATURE",
  );
});
