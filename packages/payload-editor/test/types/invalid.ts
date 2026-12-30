import { createEditor, isPayloadEditorConfigError } from "@nexload-sdk/payload-editor";

// @ts-expect-error An explicit definition is required.
createEditor();

// @ts-expect-error An undefined preset is not a definition.
createEditor({ preset: undefined });

// @ts-expect-error The first key of the translations is a language of Payload.
createEditor({ preset: "compact", translations: { lexical: { paragraph: { label: "Body" } } } });

// @ts-expect-error The Lexical configuration needs a namespace.
createEditor({ preset: "compact", lexical: { theme: {} } });

// @ts-expect-error Unknown semantic features are rejected.
createEditor({ features: { code: true } });

// @ts-expect-error Heading sizes are a closed union.
createEditor({ features: { heading: { sizes: ["title"] } } });

// @ts-expect-error null is never a feature state.
createEditor({ features: { bold: null } });

// @ts-expect-error A preset comes from defineEditorPreset().
createEditor({ preset: { features: { paragraph: true } } });

// @ts-expect-error The code is a closed union.
isPayloadEditorConfigError(undefined, "UNKNOWN");
