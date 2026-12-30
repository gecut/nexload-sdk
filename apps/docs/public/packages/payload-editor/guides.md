# Production Guides & Recipes

Selecting presets, defining organization standards, extending with native Lexical blocks, translations, and troubleshooting.

**Topic:** guides
**Package:** `@nexload-sdk/payload-editor` v2.1.0
**Canonical page:** https://gecut.github.io/nexload-sdk/packages/payload-editor/guides/
## Built-In Presets Catalog

`@nexload-sdk/payload-editor` provides five curated presets designed for distinct content creation needs:

| Preset Name | Target Use Case | Included Highlights |
|---|---|---|
| `compact` | Comments, brief bios, small callouts | Bold, italic, link, inline toolbar only. No headings, lists or uploads. |
| `standard` | General descriptions, standard rich-text | `compact` plus underline, lists, blockquotes and the fixed toolbar. |
| `structured-content` | Marketing landing pages, documentation | `standard` plus headings (H2-H4), strikethrough, horizontal rules and uploads. |
| `article` | Full blog posts, publications | `structured-content` plus H5, inline code and relationships. |
| `product-description` | E-commerce product catalogs | Headings (H2-H3), bold, italic, lists, links, uploads and both toolbars. |

```ts
import { createEditor } from "@nexload-sdk/payload-editor";

export const standardEditor = createEditor({ preset: "standard" });
export const articleEditor = createEditor({ preset: "article" });
```

***

## Defining an Organization Preset

Standardize rich-text behavior across multiple projects or collections using `defineEditorPreset`:

```ts
import { createEditor, defineEditorPreset } from "@nexload-sdk/payload-editor";

// 1. Create a reusable corporate preset
export const corporateArticlePreset = defineEditorPreset({
  features: {
    paragraph: true,
    heading: {
      sizes: ["h2", "h3"], // Forbid H1 to maintain page SEO hierarchy
    },
    bold: true,
    italic: true,
    link: {
      autoLink: true,
      maxDepth: 1,
    },
    upload: {
      allowedCollections: ["media"],
      maxDepth: 1,
    },
    blockquote: true,
  },
});

// 2. Consume across collections
export const editor = createEditor({ preset: corporateArticlePreset });
```

***

## Extending with Native Lexical Blocks

When you need custom Lexical features that aren't part of the core preset (such as Payload's native `BlocksFeature`), use `extendFeatures`:

```ts
import { BlocksFeature } from "@payloadcms/richtext-lexical";
import { createEditor } from "@nexload-sdk/payload-editor";
import { CalloutBlock, GalleryBlock } from "@/blocks";

export const richArticleEditor = createEditor({
  preset: "article",
  extendFeatures: [
    BlocksFeature({
      blocks: [CalloutBlock, GalleryBlock],
    }),
  ],
});
```

`extendFeatures` appends providers after managed features. If a native provider replaces a built-in feature, set the managed key to `false` in `features`.

In your own features, import Lexical only through `@payloadcms/richtext-lexical/lexical/*`. A separate `lexical` or `@lexical/*` package can bring a second Lexical version, whose nodes the editor does not know.

***

## Your own words in the editor

`translations` replaces words of the toolbar and the menus, by language, then `lexical`, then the key of the feature. The words that you leave out stay.

```ts
import { createEditor } from "@nexload-sdk/payload-editor";

const translations = {
  fa: { lexical: { paragraph: { label: "متن ساده" } } },
};

export const articleEditor = createEditor({ preset: "article", translations });
export const noteEditor = createEditor({ preset: "compact", translations });
```

All editors of one config share these words. Give each editor the same value: an editor without it brings the words of Payload back.

***

## Namespace and theme of Lexical

`lexical` is passed to `lexicalEditor`. It replaces the configuration of Payload, so a theme must name every class that it needs:

```ts
export const editor = createEditor({
  preset: "compact",
  lexical: { namespace: "docs", theme: { paragraph: "docs-paragraph", link: "docs-link" } },
});
```

To change a few classes only, start from the configuration of Payload:

```ts
import { defaultEditorLexicalConfig } from "@payloadcms/richtext-lexical";

export const editor = createEditor({
  preset: "compact",
  lexical: {
    ...defaultEditorLexicalConfig,
    theme: { ...defaultEditorLexicalConfig.theme, paragraph: "docs-paragraph" },
  },
});
```

***

## Limiting the collections of uploads and relationships

`allowedCollections` of `upload` and `relationship` is a server rule, not only a filter in the Admin. Payload refuses a save that holds a node of another collection, and does not populate such a node. When you narrow the list, a document that already has a node of a removed collection fails on its next save, so move or remove these nodes first. For `link` the list only limits the choice in the Admin.

***

## Troubleshooting & Common Pitfalls

### 1. Editor Renders with Default Payload Controls Instead of Preset

* Ensure you assign the returned editor provider to the `editor` property of the `richText` field or Payload's root `editor` configuration:
  ```ts
  {
    name: "content",
    type: "richText",
    editor: myConfiguredEditor, // Must be assigned here
  }
  ```

### 2. Heading Sizes In Toolbar Don't Match Override

Remember that arrays in `features` **replace** rather than concatenate:

```ts
// Toolbar will ONLY offer H2 and H3
features: {
  heading: { sizes: ["h2", "h3"] },
}
```

### 3. Missing Peer Dependency Error

`@payloadcms/richtext-lexical` must be explicitly installed in your application:

```bash
pnpm add @payloadcms/richtext-lexical
```

Use the exact version of `payload` for it (`3.95.0` or later).

### 4. `PAYLOAD_EDITOR_DEFINITION_REQUIRED` at `preset`

The options have a `preset` key without a value, usually from a wrong name in a lookup. Correct the name, or leave the key out when there is no preset:

```ts
const preset = presets[name];

createEditor(preset ? { preset, features } : { features });
```

### 5. The words of Payload are back in the toolbar

One editor of the config was created without `translations`. Give every editor the same value.

### 6. `PAYLOAD_EDITOR_UNKNOWN_PRESET` for a preset object

The object does not come from `defineEditorPreset`, is a copy of a preset such as `{ ...preset }`, or comes from another major version of this package. A preset of a second installed copy of the same major version is accepted.

`isPayloadEditorConfigError(error, code?)` recognises these errors.

***

## Migrating to 3.0

| | Before (2.x) | After (3.0) |
| --- | --- | --- |
| `createEditor({ preset: undefined })` | an editor without features | throws `PAYLOAD_EDITOR_DEFINITION_REQUIRED` |
| `createEditor({ preset: undefined, features })` | an editor with only `features` | throws `PAYLOAD_EDITOR_DEFINITION_REQUIRED` |
| Your own words | a wrapper that adds `i18n` to the resolved adapter | `translations` |
| Presets of another major version | – | refused; update every package that defines presets together |
