# @nexload-sdk/payload-editor

**Semantic, deterministic Payload Lexical editor configuration for Payload 3.**

[Documentation](https://gecut.github.io/nexload-sdk/packages/payload-editor/) · [API reference](https://gecut.github.io/nexload-sdk/packages/payload-editor/api/) — See the canonical documentation for feature mappings, presets, extensions, errors, and migration guidance.

[![npm version](https://img.shields.io/npm/v/@nexload-sdk/payload-editor)](https://www.npmjs.com/package/@nexload-sdk/payload-editor)
![License: MIT](https://img.shields.io/badge/license-MIT-blue.svg)
![Module: ESM](https://img.shields.io/badge/module-ESM-green.svg)
![Runtime: Node | Payload 3](https://img.shields.io/badge/runtime-Node%20%7C%20Payload%203-lightgrey.svg)

## Table of contents

- [Overview](#overview)
- [Philosophy](#philosophy)
- [Install](#install)
- [Quick start](#quick-start)
- [Usage](#usage)
- [API](#api)
- [Configuration](#configuration)
- [Runtime and compatibility](#runtime-and-compatibility)
- [Caveats](#caveats)
- [Migration](#migration)
- [Related packages](#related-packages)
- [Agent skills](#agent-skills)
- [License](#license)

## Overview

`@nexload-sdk/payload-editor` wraps `@payloadcms/richtext-lexical` with declarative presets and typed feature toggles. It solves inconsistent Lexical editor toolbars, verbose manual feature imports, and accidental duplicate feature registration across collections. It is for Payload 3 developers configuring rich-text fields in server and config modules.

What it is not:

- Not a React rich-text renderer or frontend presentation layer.
- Not a custom Lexical plugin runtime, AI writing assistant, or theme stylesheet.
- Not a replacement for Payload Blocks; block code is opt-in via native `BlocksFeature`.

## Philosophy

- **No implicit default:** `createEditor` requires an explicit `preset` or `features` map so editor capabilities are always intentional. An undefined `preset`, for example from a wrong name in a lookup, throws.
- **Deterministic feature order:** Managed features are emitted in a fixed `featureOrder` regardless of object key order.
- **Fail fast on conflicts:** Duplicate native feature keys throw `PayloadEditorConfigError` synchronously at config time rather than failing silently in the Admin UI.
- **Explicit adapter defaults:** Setting a feature to `true` resets it to the adapter defaults (Payload's feature defaults), dropping preset options such as `maxDepth: 1`. `false` disables it; option objects shallow-merge with array replacement.

## Install

```bash
pnpm add @nexload-sdk/payload-editor payload @payloadcms/richtext-lexical
# or
npm install @nexload-sdk/payload-editor payload @payloadcms/richtext-lexical
# or
yarn add @nexload-sdk/payload-editor payload @payloadcms/richtext-lexical
# or
bun add @nexload-sdk/payload-editor payload @payloadcms/richtext-lexical
```

| Package | Range | Required / Optional |
| --- | --- | --- |
| `payload` | `>=3.95.0 <4.0.0` | Required |
| `@payloadcms/richtext-lexical` | `>=3.95.0 <4.0.0` | Required |

## Quick start

```ts
import { createEditor } from "@nexload-sdk/payload-editor";

export const editor = createEditor({
  preset: "structured-content",
  features: {
    heading: { sizes: ["h2", "h3"] },
    upload: { allowedCollections: ["media"], maxDepth: 1 },
  },
});
```

## Usage

### Choosing a built-in preset

Five versioned presets are available: `compact`, `standard`, `structured-content`, `article`, and `product-description`.

```ts
import { createEditor } from "@nexload-sdk/payload-editor";

export const compactEditor = createEditor({ preset: "compact" });
export const articleEditor = createEditor({ preset: "article" });
```

### Defining a reusable preset

Use `defineEditorPreset` to share a custom feature baseline across multiple collections:

```ts
import { createEditor, defineEditorPreset } from "@nexload-sdk/payload-editor";

const landingContent = defineEditorPreset({
  features: {
    paragraph: true,
    heading: { sizes: ["h2", "h3"] },
    bold: true,
    link: true,
    inlineToolbar: true,
  },
});

export const editor = createEditor({ preset: landingContent });
```

### Extending with native Lexical features

Pass native `@payloadcms/richtext-lexical` features through `extendFeatures`. Extensions append after managed features:

```ts
import { BlocksFeature } from "@payloadcms/richtext-lexical";
import { createEditor } from "@nexload-sdk/payload-editor";
import { Callout, Gallery } from "./blocks"; // Your Payload block definitions

export const editor = createEditor({
  preset: "article",
  extendFeatures: [BlocksFeature({ blocks: [Callout, Gallery] })],
});
```

Import Lexical only through `@payloadcms/richtext-lexical/lexical/*` in your own features, for example `@payloadcms/richtext-lexical/lexical/utils`. A separate `lexical` or `@lexical/*` package can bring a second Lexical version, whose nodes the editor does not know.

### Your own words in the editor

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

### Namespace and theme of Lexical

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

### Recognising a configuration error

```ts
import { createEditor, isPayloadEditorConfigError } from "@nexload-sdk/payload-editor";

try {
  createEditor({ preset });
} catch (error) {
  if (isPayloadEditorConfigError(error, "PAYLOAD_EDITOR_UNKNOWN_PRESET")) {
    // error.path is "preset"
  }
}
```

## API

### Root entry (`@nexload-sdk/payload-editor`)

| Export | Kind | Summary |
| --- | --- | --- |
| `createEditor` | `function` | Builds a Payload `lexicalEditor` from a preset, `features`, `extendFeatures`, `translations` and `lexical` |
| `defineEditorPreset` | `function` | Creates a validated, reusable `EditorPreset` |
| `PayloadEditorConfigError` | `class` | `TypeError` subclass thrown for invalid config or duplicate feature keys |
| `isPayloadEditorConfigError` | `function` | Type guard for `PayloadEditorConfigError`, with an optional code |
| `PayloadEditorConfigErrorCode` | `type` | Error code union for `PayloadEditorConfigError` |
| `CreateEditorOptions` | `type` | Options accepted by `createEditor` |
| `DefineEditorPresetOptions` | `type` | Options accepted by `defineEditorPreset` |
| `EditorFeatureConfig` | `type` | Managed Lexical feature toggle and option map |
| `EditorPreset` | `type` | Frozen preset object returned by `defineEditorPreset` |
| `EditorPresetName` | `type` | `"compact" \| "standard" \| "structured-content" \| "article" \| "product-description"` |
| `FeatureOption` | `type` | `boolean \| TOptions` helper type |
| `HeadingOptions` | `type` | `{ sizes?: readonly HeadingSize[] }` |
| `HeadingSize` | `type` | `"h1" \| "h2" \| "h3" \| "h4" \| "h5" \| "h6"` |
| `LinkOptions` | `type` | `{ allowedCollections?: ...; maxDepth?: number; autoLink?: boolean }` |
| `RelationshipOptions` | `type` | Relational options for `relationship` feature |
| `UploadOptions` | `type` | Relational options for `upload` feature |
| `NativeEditorFeature` | `type` | `FeatureProviderServer<any, any, any>` |

## Configuration

| Option | Type | Default | Description |
| --- | --- | --- | --- |
| `preset` | `EditorPresetName \| EditorPreset` | Required if `features` omitted | Built-in preset name or `defineEditorPreset()` result |
| `features` | `EditorFeatureConfig` | Required if `preset` omitted | Managed feature toggles (`true`/`false`) or option objects |
| `admin` | `LexicalEditorProps["admin"]` | `undefined` | Passed to `lexicalEditor({ admin })` |
| `extendFeatures` | `readonly NativeEditorFeature[]` | `[]` | Native Lexical features appended after managed features |
| `translations` | `LexicalRichTextAdapter["i18n"]` | `undefined` | Your own words for the editor; the same value in every editor of a config |
| `lexical` | `LexicalEditorProps["lexical"]` | `undefined` | Namespace and theme of Lexical; replaces the configuration of Payload |

## Runtime and compatibility

- **Module format:** ESM-only (`type: "module"`).
- **Node.js:** `^22.23.5 || ^24.22.3 || >=26.13.1`.
- **Runtime:** Node.js / Payload 3 server configuration only; no React, Admin UI, CSS, or browser globals.
- **Payload version:** `payload` and `@payloadcms/richtext-lexical` `>=3.95.0 <4.0.0`. Keep `payload` and all `@payloadcms/*` packages on the exact same version.

## Caveats

> [!WARNING]
> Duplicate feature keys across `features` and `extendFeatures` fail synchronously with `PayloadEditorConfigError`. Set the managed feature to `false` before supplying a native replacement.

> [!WARNING]
> `allowedCollections` of `upload` and `relationship` is a server rule, not only a filter in the Admin. Payload refuses a save that holds a node of another collection, and does not populate such a node. When you narrow the list, a document that already has a node of a removed collection fails on its next save, so move or remove these nodes first. For `link` the list only limits the choice in the Admin.

> [!WARNING]
> `translations` is one setting for all editors of a config, not for one editor. When one editor leaves it out, it can bring the words of Payload back for all of them.

> [!NOTE]
> A key `preset` with the value `undefined` throws `PAYLOAD_EDITOR_DEFINITION_REQUIRED`, also next to `features`. Leave the key out when there is no preset.

> [!NOTE]
> Presets and errors of a second installed copy of the same major version are accepted. A preset of another major version is refused, so update every package that defines presets together.

> [!NOTE]
> Relational preset features (`link`, `upload`, `relationship`) default to `maxDepth: 1`. Block-level code highlighting is not a managed feature; use `inlineCode` for inline code or add a native Payload Block via `extendFeatures`.

## Migration

### From 2.x to 3.0

- `createEditor({ preset: undefined })` and `createEditor({ features: undefined })` throw `PAYLOAD_EDITOR_DEFINITION_REQUIRED`. Before, they gave an editor without features.
- Replace a wrapper that adds `i18n` to the resolved adapter with `translations`.
- Update every package that defines presets together.

## Related packages

- [payload-schema](../payload-schema/README.md) — Canonical entity definitions supporting `field.richText()`
- [payload-fields](../payload-fields/README.md) — Semantic Payload field factories and Admin UI components

## Agent skills

This package ships agent skills that match its version. After install they are at `node_modules/@nexload-sdk/payload-editor/skills/`:

- `payload-editor-core` — `skills/payload-editor-core/SKILL.md`
- `payload-editor-extensions` — `skills/payload-editor-extensions/SKILL.md`
- `payload-editor-presets` — `skills/payload-editor-presets/SKILL.md`

Point your coding agent at them from `AGENTS.md`, or install from the repository with `npx skills add gecut/nexload-sdk --skill <name>`.

## License

MIT
