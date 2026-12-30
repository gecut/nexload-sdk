# API Reference & Compatibility

Public API symbol reference, editor functions, and compatibility matrix for Payload Editor.

**Topic:** api
**Package:** `@nexload-sdk/payload-editor` v2.1.0
**Canonical page:** https://gecut.github.io/nexload-sdk/packages/payload-editor/api/
The complete public API symbol inventory is generated automatically from package source exports:

## Functions

### `createEditor`

```ts
createEditor(options: CreateEditorOptions) => ReturnType<typeof lexicalEditor>
```

**Exported from:** `@nexload-sdk/payload-editor`

Public function exported by @nexload-sdk/payload-editor.

[Source](https://github.com/gecut/nexload-sdk/blob/main/packages/payload-editor/src/create-editor.ts#L57)

### `defineEditorPreset`

```ts
defineEditorPreset(options: DefineEditorPresetOptions) => EditorPreset
```

**Exported from:** `@nexload-sdk/payload-editor`

Public function exported by @nexload-sdk/payload-editor.

[Source](https://github.com/gecut/nexload-sdk/blob/main/packages/payload-editor/src/define-editor-preset.ts#L44)

### `isPayloadEditorConfigError`

```ts
isPayloadEditorConfigError(error: unknown, code?: PayloadEditorConfigErrorCode) => error is PayloadEditorConfigError
```

**Exported from:** `@nexload-sdk/payload-editor`

Says whether `error` is a `PayloadEditorConfigError`, also of a second installed copy, and has `code` when one is given.

[Source](https://github.com/gecut/nexload-sdk/blob/main/packages/payload-editor/src/errors.ts#L51)

## Classes

### `PayloadEditorConfigError`

```ts
class PayloadEditorConfigError
```

**Exported from:** `@nexload-sdk/payload-editor`

Public classe exported by @nexload-sdk/payload-editor.

[Source](https://github.com/gecut/nexload-sdk/blob/main/packages/payload-editor/src/errors.ts#L21)

## Interfaces

### `DefineEditorPresetOptions`

```ts
interface DefineEditorPresetOptions { readonly features: Readonly<EditorFeatureConfig> }
```

**Exported from:** `@nexload-sdk/payload-editor`

Public interface exported by @nexload-sdk/payload-editor.

[Source](https://github.com/gecut/nexload-sdk/blob/main/packages/payload-editor/src/types.ts#L62)

### `EditorFeatureConfig`

```ts
interface EditorFeatureConfig {
  paragraph?: FeatureOption
  heading?: FeatureOption<HeadingOptions>
  bold?: FeatureOption
  italic?: FeatureOption
  underline?: FeatureOption
  strikethrough?: FeatureOption
  inlineCode?: FeatureOption
  link?: FeatureOption<LinkOptions>
  unorderedList?: FeatureOption
  orderedList?: FeatureOption
  blockquote?: FeatureOption
  horizontalRule?: FeatureOption
  upload?: FeatureOption<UploadOptions>
  relationship?: FeatureOption<RelationshipOptions>
  inlineToolbar?: FeatureOption
  fixedToolbar?: FeatureOption
}
```

**Exported from:** `@nexload-sdk/payload-editor`

Public interface exported by @nexload-sdk/payload-editor.

[Source](https://github.com/gecut/nexload-sdk/blob/main/packages/payload-editor/src/types.ts#L37)

### `EditorPreset`

```ts
interface EditorPreset {
  /** Exists only in the type. A string key, so that the types of two installed copies fit. */
  readonly "~payloadEditorPreset": true
  readonly features: Readonly<EditorFeatureConfig>
}
```

**Exported from:** `@nexload-sdk/payload-editor`

Public interface exported by @nexload-sdk/payload-editor.

[Source](https://github.com/gecut/nexload-sdk/blob/main/packages/payload-editor/src/types.ts#L56)

### `HeadingOptions`

```ts
interface HeadingOptions { sizes?: readonly HeadingSize[] }
```

**Exported from:** `@nexload-sdk/payload-editor`

Public interface exported by @nexload-sdk/payload-editor.

[Source](https://github.com/gecut/nexload-sdk/blob/main/packages/payload-editor/src/types.ts#L25)

### `LinkOptions`

```ts
interface LinkOptions extends RelationalOptions<CollectionSlug> { autoLink?: boolean }
```

**Exported from:** `@nexload-sdk/payload-editor`

Public interface exported by @nexload-sdk/payload-editor.

[Source](https://github.com/gecut/nexload-sdk/blob/main/packages/payload-editor/src/types.ts#L32)

## Types

### `CreateEditorOptions`

```ts
type CreateEditorOptions = CommonEditorOptions & (
  | {
    readonly preset: EditorPresetName | EditorPreset
    readonly features?: Readonly<EditorFeatureConfig>
  }
  | {
    readonly preset?: never
    readonly features: Readonly<EditorFeatureConfig>
  }
);
```

**Exported from:** `@nexload-sdk/payload-editor`

Public type exported by @nexload-sdk/payload-editor.

[Source](https://github.com/gecut/nexload-sdk/blob/main/packages/payload-editor/src/types.ts#L80)

### `EditorPresetName`

```ts
type EditorPresetName
  = | "compact"
    | "standard"
    | "structured-content"
    | "article"
    | "product-description";
```

**Exported from:** `@nexload-sdk/payload-editor`

Public type exported by @nexload-sdk/payload-editor.

[Source](https://github.com/gecut/nexload-sdk/blob/main/packages/payload-editor/src/types.ts#L12)

### `FeatureOption`

```ts
type FeatureOption<TOptions = never> = [TOptions] extends [never]
  ? boolean
  : boolean | Readonly<TOptions>;
```

**Exported from:** `@nexload-sdk/payload-editor`

Public type exported by @nexload-sdk/payload-editor.

[Source](https://github.com/gecut/nexload-sdk/blob/main/packages/payload-editor/src/types.ts#L19)

### `HeadingSize`

```ts
type HeadingSize = "h1" | "h2" | "h3" | "h4" | "h5" | "h6";
```

**Exported from:** `@nexload-sdk/payload-editor`

Public type exported by @nexload-sdk/payload-editor.

[Source](https://github.com/gecut/nexload-sdk/blob/main/packages/payload-editor/src/types.ts#L23)

### `NativeEditorFeature`

```ts
type NativeEditorFeature = FeatureProviderServer<any, any, any>;
```

**Exported from:** `@nexload-sdk/payload-editor`

Public type exported by @nexload-sdk/payload-editor.

[Source](https://github.com/gecut/nexload-sdk/blob/main/packages/payload-editor/src/types.ts#L10)

### `PayloadEditorConfigErrorCode`

```ts
type PayloadEditorConfigErrorCode
  = | "PAYLOAD_EDITOR_DEFINITION_REQUIRED"
    | "PAYLOAD_EDITOR_UNKNOWN_PRESET"
    | "PAYLOAD_EDITOR_UNKNOWN_FEATURE"
    | "PAYLOAD_EDITOR_INVALID_FEATURE_OPTIONS"
    | "PAYLOAD_EDITOR_INVALID_HEADING_SIZES"
    | "PAYLOAD_EDITOR_INVALID_COLLECTIONS"
    | "PAYLOAD_EDITOR_INVALID_MAX_DEPTH"
    | "PAYLOAD_EDITOR_INVALID_EXTENSION"
    | "PAYLOAD_EDITOR_DUPLICATE_FEATURE";
```

**Exported from:** `@nexload-sdk/payload-editor`

Public type exported by @nexload-sdk/payload-editor.

[Source](https://github.com/gecut/nexload-sdk/blob/main/packages/payload-editor/src/errors.ts#L1)

### `RelationshipOptions`

```ts
type RelationshipOptions = RelationalOptions<CollectionSlug>;
```

**Exported from:** `@nexload-sdk/payload-editor`

Public type exported by @nexload-sdk/payload-editor.

[Source](https://github.com/gecut/nexload-sdk/blob/main/packages/payload-editor/src/types.ts#L35)

### `UploadOptions`

```ts
type UploadOptions = RelationalOptions<UploadCollectionSlug>;
```

**Exported from:** `@nexload-sdk/payload-editor`

Public type exported by @nexload-sdk/payload-editor.

[Source](https://github.com/gecut/nexload-sdk/blob/main/packages/payload-editor/src/types.ts#L34)

***

## Functions Reference

| Function | Return Type | Description |
|---|---|---|
| `createEditor(options)` | `LexicalRichTextAdapterProvider` | Compiles an explicit feature definition into Payload's official Lexical editor provider. |
| `defineEditorPreset(options)` | `EditorPreset` | Defines an immutable, reusable editor preset for team-wide policy sharing. |
| `isPayloadEditorConfigError(error, code?)` | type guard | Says whether an error is a `PayloadEditorConfigError`, also of a second installed copy, and has the code when one is given. |

## Options of `createEditor`

| Option | Description |
|---|---|
| `preset` | Name of a built-in preset, or a preset from `defineEditorPreset`. Required without `features`. The value `undefined` throws. |
| `features` | Managed features. Required without `preset`. |
| `admin` | Passed to `lexicalEditor`. |
| `extendFeatures` | Native Lexical features, after the managed ones. |
| `translations` | Your own words, by language, then `lexical`, then the key of the feature. Give every editor of a config the same value. |
| `lexical` | Namespace and theme of Lexical. It replaces the configuration of Payload. |

***

## Runtime Compatibility Matrix

| Runtime / Engine | Version Requirement | Verification Status |
|---|---|---|
| **Node.js** | `^22.23.5 \|\| ^24.22.3 \|\| >=26.13.1` | Tested on Node 22 and 24 |
| **Payload CMS** (`payload`) | `>=3.95.0 <4.0.0` | Tested on 3.95.0 and 3.97.0 |
| **`@payloadcms/richtext-lexical`** | `>=3.95.0 <4.0.0` | Tested on 3.95.0 and 3.97.0 |
| **Module Format** | ESM only | Server and configuration safe |
| **Side Effects** | `false` | Fully tree-shakeable |
