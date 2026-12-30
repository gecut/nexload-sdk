# Overview & Quick Start

Deterministic semantic configuration, presets, and feature sets for Payload CMS's Lexical editor.

**Topic:** overview
**Package:** `@nexload-sdk/payload-editor` v2.1.0
**Canonical page:** https://gecut.github.io/nexload-sdk/packages/payload-editor/
**Package:** `@nexload-sdk/payload-editor`

**Workspace version:** `2.1.0`

Semantic, deterministic Payload Lexical editor configuration.

[npm](https://www.npmjs.com/package/@nexload-sdk/payload-editor) · [Source](https://github.com/gecut/nexload-sdk/tree/main/packages/payload-editor)

`@nexload-sdk/payload-editor` transforms an explicit semantic feature definition into the official Payload CMS Lexical editor provider. It provides teams with named presets, deterministic feature merge rules, and safe extension seams without cluttering collection configurations with verbose Lexical boilerplate.

***

## 10-Second Code Snippet

```ts
import { createEditor } from "@nexload-sdk/payload-editor";
import type { CollectionConfig } from "payload";

// 1. Define explicit editor policy from preset
const blogEditor = createEditor({
  preset: "article",
  features: {
    heading: { sizes: ["h2", "h3"] }, // Restrict heading sizes
    upload: { allowedCollections: ["media"], maxDepth: 1 },
  },
});

// 2. Attach directly to Payload RichText field
export const Posts: CollectionConfig = {
  slug: "posts",
  fields: [
    { name: "content", type: "richText", editor: blogEditor },
  ],
};
```

***

## What You Get

* **Ready-to-Use Presets**: Built-in presets for common editorial workflows: `compact`, `standard`, `structured-content`, `article`, and `product-description`.
* **Deterministic Feature Merging**: Clear override semantics: `false` disables, `true` enables with defaults, objects shallow-merge, and array options replace.
* **Custom Organization Presets**: Define reusable corporate editor standards using `defineEditorPreset()`.
* **Your Own Words**: Replace the words of the toolbar with `translations`.
* **Native Extension Seam**: Seamlessly attach native Lexical features like `BlocksFeature` or custom AST nodes via `extendFeatures`.
* **Zero UI Bloat**: The package runs in server/config code, has no client React runtime, and declares no side effects.

***

## Installation & Requirements

```bash
pnpm add @nexload-sdk/payload-editor @payloadcms/richtext-lexical payload
```

With alternative package managers:

```bash
# npm
npm install @nexload-sdk/payload-editor @payloadcms/richtext-lexical payload

# bun
bun add @nexload-sdk/payload-editor @payloadcms/richtext-lexical payload
```

### Compatibility Requirements

| Package / Runtime | Supported Range | Notes |
|---|---|---|
| **Node.js** | `^22.23.5 \|\| ^24.22.3 \|\| >=26.13.1` | Server/config safe |
| **Payload CMS** | `>=3.95.0 <4.0.0` | Core headless CMS |
| **`@payloadcms/richtext-lexical`** | `>=3.95.0 <4.0.0` | Native Lexical editor provider |
| **Module Format** | ESM only | Declarative config safe |

***

## Feature State Semantics

`createEditor` needs a `preset` or `features`. A `preset` key with the value `undefined` throws.

In `createEditor({ features: { ... } })`:

* **Omitted key**: Inherits configuration from the active preset (or disabled if no preset is used).
* **`false`**: Completely disables and removes the feature from the editor toolbar.
* **`true`**: Enables the feature with the defaults of Payload. It drops the options of the preset, such as `maxDepth: 1`.
* **`{ ...options }`**: Enables the feature and shallow-merges your specific options. Any provided arrays replace preset arrays rather than appending.

***

## Next Steps

* Explore [Production Guides & Presets](./guides/) for custom organization presets, blocks features, translations, and troubleshooting.
* Check the [API Reference & Signatures](./api/) for all supported features and options.

## Next steps

[Optimization](./optimization/)

[Agent usage](./agents/)
