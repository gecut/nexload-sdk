import {
  createEditor,
  isPayloadEditorConfigError,
  type CreateEditorOptions,
} from "@nexload-sdk/payload-editor";

/** Every editor of one config needs the same words. */
const translations: CreateEditorOptions["translations"] = {
  fa: { lexical: { paragraph: { label: "متن ساده" } } },
};

export const editor = createEditor({
  preset: "structured-content",
  features: {
    heading: { sizes: ["h2", "h3"] },
    upload: { allowedCollections: ["media"], maxDepth: 1 },
  },
  translations,
});

export const noteEditor = createEditor({
  preset: "compact",
  lexical: { namespace: "docs", theme: { paragraph: "docs-paragraph", link: "docs-link" } },
  translations,
});

export function isUnknownPreset(error: unknown): boolean {
  return isPayloadEditorConfigError(error, "PAYLOAD_EDITOR_UNKNOWN_PRESET");
}
