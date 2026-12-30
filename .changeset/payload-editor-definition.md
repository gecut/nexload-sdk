---
"@nexload-sdk/payload-editor": major
---

Refuse an undefined definition in `createEditor`, and accept `translations` and the Lexical configuration.

| | Before | After |
| --- | --- | --- |
| `createEditor({ preset: undefined })` | an editor without features | throws `PAYLOAD_EDITOR_DEFINITION_REQUIRED` at `preset` |
| `createEditor({ preset: undefined, features })` | an editor with only `features` | throws `PAYLOAD_EDITOR_DEFINITION_REQUIRED` at `preset` |
| `createEditor({ features: undefined })` | an editor without features | throws `PAYLOAD_EDITOR_DEFINITION_REQUIRED` at `options` |
| Presets of version 2 | – | not accepted by version 3: `PAYLOAD_EDITOR_UNKNOWN_PRESET` |

Leave the key out when there is no preset:

```ts
// before
createEditor({ preset: presets[name], features }); // a wrong name gave an editor without the preset
// after
const preset = presets[name];

createEditor(preset ? { preset, features } : { features });
```

New:

- `translations` gives the editor your own words. The words that you leave out stay. All editors of one config share the words, so give each editor the same value.

  ```ts
  // before
  const provider = createEditor({ preset: "article" });
  export const editor = async (args) => ({ ...await provider(args), i18n: translations });
  // after
  export const editor = createEditor({ preset: "article", translations });
  ```

- `lexical` sets the namespace and the theme of Lexical. It replaces the configuration of Payload, so a theme must name every class that it needs, or spread `defaultEditorLexicalConfig.theme` of `@payloadcms/richtext-lexical`.
- `isPayloadEditorConfigError(error, code?)` recognises the error of this package.
- A workspace can install two copies of version 3. `createEditor()`, `isPayloadEditorConfigError()` and `instanceof PayloadEditorConfigError` accept the presets and errors of both. Update every package that defines presets together.
