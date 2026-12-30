# Semantic contract

`createEditor` requires an explicit built-in/custom preset or `features`. A `preset` key with the value `undefined` throws `PAYLOAD_EDITOR_DEFINITION_REQUIRED`, also next to `features`: it is a failed lookup. Absence of a feature inherits a preset and disables without one. `false` disables; `true` resets to adapter defaults; an object shallow-merges; arrays replace; `null` fails.

Supported option features are heading, link, upload, and relationship. Managed advanced exclusions, upload sub-fields, custom link fields, Blocks, AI, and themes are intentionally absent.

`PayloadEditorConfigError` exposes stable `code`, `path`, and optional `hint`. `isPayloadEditorConfigError(error, code?)` recognises it, also from a second installed copy. Do not warn and continue.

`translations` holds words by language, then `lexical`, then the key of the feature. The provider returns them as `i18n` of the resolved adapter, because Payload merges that after the editor wrote its own words into the config. The words belong to the whole config, so every editor needs the same value. Payload marks `i18n` of a rich text adapter as deprecated and removes it in version 4, which is outside the peer range.

`lexical` goes to `lexicalEditor` unchanged and replaces the default namespace and theme of Payload.
