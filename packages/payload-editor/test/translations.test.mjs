import assert from "node:assert/strict";
import test from "node:test";

import { buildConfig } from "payload";

import { createEditor } from "../dist/index.js";
import { resolveEditor } from "./helpers.mjs";

const translations = { en: { lexical: { paragraph: { label: "Body" } } } };

/** The English paragraph words of a config with a root editor and one rich text field for each other editor. */
async function paragraphWords(root, ...editors) {
  const config = await buildConfig({
    secret: "payload-editor-translations-test-secret-value",
    editor: createEditor(root),
    collections: [{
      slug: "pages",
      fields: editors.map((options, index) => ({
        name: `content${index}`,
        type: "richText",
        editor: createEditor(options),
      })),
    }],
    typescript: { autoGenerate: false },
  });

  return config.i18n.translations.en.lexical.paragraph;
}

test("translations replace the words of the editor and keep the others", async () => {
  const words = await paragraphWords(
    { preset: "standard", translations },
    { preset: "article", translations },
    { preset: "compact", translations },
  );

  assert.deepEqual(words, { label: "Body", label2: "Normal Text" });
});

test("a later editor without the translations brings the words of Payload back", async () => {
  const words = await paragraphWords({ preset: "standard", translations }, { preset: "compact" });

  assert.equal(words.label, "Paragraph");
});

test("the adapter holds the translations only when they are given", async () => {
  const plain = await resolveEditor(createEditor({ preset: "compact" }));
  const translated = await resolveEditor(createEditor({ preset: "compact", translations }));

  assert.equal("i18n" in plain, false);
  assert.equal(translated.i18n, translations);
  assert.deepEqual(Object.keys(translated).sort(), [...Object.keys(plain), "i18n"].sort());
});
