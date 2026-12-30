import { defaultEditorLexicalConfig } from "@payloadcms/richtext-lexical";
import {
  createEditor,
  defineEditorPreset,
  type EditorFeatureConfig,
  isPayloadEditorConfigError,
  type PayloadEditorConfigErrorCode,
} from "@nexload-sdk/payload-editor";

const preset = defineEditorPreset({
  features: {
    heading: { sizes: ["h2", "h3"] },
    link: { allowedCollections: ["pages"], maxDepth: 0 },
  },
});

createEditor({ preset, features: { heading: true } });
createEditor({ features: { paragraph: true, inlineToolbar: true } });

createEditor({
  preset: "compact",
  translations: { en: { lexical: { paragraph: { label: "Body" } } } },
  lexical: { namespace: "docs", theme: { paragraph: "wide" } },
});

// The preset type of a second installed copy fits.
interface OtherCopyPreset {
  readonly "~payloadEditorPreset": true
  readonly features: Readonly<EditorFeatureConfig>
}
declare const otherCopyPreset: OtherCopyPreset;
createEditor({ preset: otherCopyPreset });

try {
  createEditor({ preset });
} catch (error) {
  if (isPayloadEditorConfigError(error, "PAYLOAD_EDITOR_UNKNOWN_FEATURE")) {
    const { code, path }: { code: PayloadEditorConfigErrorCode, path: string } = error;
    void [code, path];
  }
}

createEditor({
  preset: "compact",
  lexical: {
    ...defaultEditorLexicalConfig,
    theme: { ...defaultEditorLexicalConfig.theme, paragraph: "docs-paragraph" },
  },
});
