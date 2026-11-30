# SEO v1 Verified API Notes (Payload 3.86.0)

## Step 1: `@payloadcms/plugin-seo` (3.86.0)

- Exported plugin function: `seoPlugin: (pluginConfig: SEOPluginConfig) => (config: Config) => Config` (`packages/seo/node_modules/@payloadcms/plugin-seo/dist/index.d.ts:3`).
- Option type: `SEOPluginConfig` (`packages/seo/node_modules/@payloadcms/plugin-seo/dist/types.d.ts:39-72`).
- `fields` option: function only, `FieldsOverride = (args: { defaultFields: Field[] }) => Field[]`; non-function values fall back to `defaultFields` (`packages/seo/node_modules/@payloadcms/plugin-seo/dist/types.d.ts:3-5,49`, `packages/seo/node_modules/@payloadcms/plugin-seo/dist/index.js:32-34`).
- Meta group field name: `'meta'`, `type: 'group'`, `label: 'SEO'` (`packages/seo/node_modules/@payloadcms/plugin-seo/dist/index.js:28-38`).
- `tabbedUI` behavior: when truthy on an enabled collection, wraps fields in a `{ type: 'tabs', tabs: [...] }` field appending `{ fields: seoFields, label: 'SEO' }` after existing `fields[0].tabs` or a generated `{ label: collection?.labels?.singular || 'Content' }` tab, keeping local-auth `email` outside tabs at index 0 (`packages/seo/node_modules/@payloadcms/plugin-seo/dist/index.js:46-90`).
- `tabbedUI` behavior on globals: wraps fields in `{ type: 'tabs', tabs: [...] }` appending `{ fields: seoFields, label: 'SEO' }` after existing `fields[0].tabs` or `{ label: global?.label || 'Content' }` (`packages/seo/node_modules/@payloadcms/plugin-seo/dist/index.js:185-213`).
- `fa` key `characterCount`: `'{{current}}/{{minLength}}-{{maxLength}} کلمه، '` (`packages/seo/node_modules/@payloadcms/plugin-seo/dist/translations/fa.js:7`).
- `fa` key `lengthTipDescription`: `'این باید بین {{minLength}} و {{maxLength}} کلمه باشد. برای کمک در نوشتن توضیحات متا با کیفیت، مراجعه کنید به '` (`packages/seo/node_modules/@payloadcms/plugin-seo/dist/translations/fa.js:14`).
- `fa` key `lengthTipTitle`: `'این باید بین {{minLength}} و {{maxLength}} کلمه باشد. برای کمک در نوشتن عناوین متا با کیفیت، مراجعه کنید به '` (`packages/seo/node_modules/@payloadcms/plugin-seo/dist/translations/fa.js:15`).
- `fa` key `previewDescription`: `'فهرست نتایج ممکن است بر اساس محتوا و متناسب با کلمه کلیدی جستجو شده باشند'` (`packages/seo/node_modules/@payloadcms/plugin-seo/dist/translations/fa.js:19`).
- Search preview container CSS class: none (plan Task 3.1 step 5b adds `nexload-seo-meta` to the meta group instead) — `PreviewComponent` renders the preview card using inline `style` objects only, with no `className` prop (`packages/seo/node_modules/@payloadcms/plugin-seo/dist/fields/Preview/PreviewComponent.js:62-118`).
- Note on other `plugin-seo` classes: `className: "plugin-seo__field"` is used only on the label wrapper inside `MetaTitleComponent`, `MetaDescriptionComponent`, and `MetaImageComponent` (`packages/seo/node_modules/@payloadcms/plugin-seo/dist/fields/MetaTitle/MetaTitleComponent.js:80`, `MetaDescriptionComponent.js:79`, `MetaImageComponent.js:86`).

## Step 2: `@payloadcms/plugin-redirects` (3.86.0)

- Default collection slug: `'redirects'` via `pluginConfig?.overrides?.slug || 'redirects'` (`packages/seo/node_modules/@payloadcms/plugin-redirects/dist/index.js:90`).
- `from` field: `{ name: 'from', type: 'text', index: true, required: true, unique: true }` (`packages/seo/node_modules/@payloadcms/plugin-redirects/dist/index.js:25-33`).
- `to` field shape: `{ name: 'to', type: 'group', label: false, fields: [...] }` (`packages/seo/node_modules/@payloadcms/plugin-redirects/dist/index.js:34-83`).
- `to.type`: `radio`, `defaultValue: 'reference'`, options `'reference'` and `'custom'` (`packages/seo/node_modules/@payloadcms/plugin-redirects/dist/index.js:38-59`).
- `to.reference`: `relationship`, `relationTo: pluginConfig?.collections || []`, `required: true`, `admin.condition: (_, siblingData) => siblingData?.type === 'reference'` (`packages/seo/node_modules/@payloadcms/plugin-redirects/dist/index.js:60-70`).
- `to.url`: `text`, `required: true`, `admin.condition: (_, siblingData) => siblingData?.type === 'custom'` (`packages/seo/node_modules/@payloadcms/plugin-redirects/dist/index.js:71-80`).
- Collection option for `to.reference`: `RedirectsPluginConfig` names the option `collections?: string[]` (not `redirectRelationships`), and `collections` must include target collection slugs for `to.reference` relationships to accept them (`packages/seo/node_modules/@payloadcms/plugin-redirects/dist/types.d.ts:6-7`, `packages/seo/node_modules/@payloadcms/plugin-redirects/dist/index.js:68`).

## Step 3: `payload` (3.86.0) update-by-ID with drafts and hooks

- (a) Collection `beforeChange` hook receives `{ collection, context, data, operation, originalDoc, req }` (`packages/seo/node_modules/payload/dist/collections/operations/utilities/update.js:127-134`, `packages/seo/node_modules/payload/dist/collections/config/types.d.ts:85-101`).
- (a) Collection `afterChange` hook receives `{ collection, context, data, doc, operation, overrideAccess, previousDoc, req }` (`packages/seo/node_modules/payload/dist/collections/operations/utilities/update.js:332-341`, `packages/seo/node_modules/payload/dist/collections/config/types.d.ts:102-118`).
- (b) `draft` is not passed to collection `beforeChange` or `afterChange` hooks; `updateDocument` computes `isSavingDraft = Boolean(draftArg && hasDraftsEnabled(collectionConfig)) && data._status !== 'published' && !publishAllLocales` (`packages/seo/node_modules/payload/dist/collections/operations/utilities/update.js:29`).
- (b) When `isSavingDraft` is true, `updateDocument` sets `data._status = 'draft'` before `beforeValidate`/`beforeChange`, skips `req.payload.db.updateOne`, and writes only to versions via `saveVersion` (`packages/seo/node_modules/payload/dist/collections/operations/utilities/update.js:31-33,253-281`).
- (b) `req.query.draft` is only populated on HTTP REST requests parsed by `parseParams(req.query)`, not on Local API calls (`packages/seo/node_modules/payload/dist/collections/endpoints/updateByID.js:8`).
- (c) `originalDoc` (and `previousDoc` in `afterChange`) contains the latest version (including a newer draft if one exists), because `updateByIDOperation` calls `getLatestCollectionVersion` without `published: true`, which queries `findVersions` for `latest: true` when drafts are enabled (`packages/seo/node_modules/payload/dist/collections/operations/updateByID.js:78-84`, `packages/seo/node_modules/payload/dist/versions/getLatestCollectionVersion.js:19-44,55-56`, `packages/seo/node_modules/payload/dist/collections/operations/utilities/update.js:44-56,339`).
- (d) `afterChange` runs inside the same DB transaction (`req.transactionID`) as `db.updateOne` and `saveVersion`: `updateByIDOperation` calls `initTransaction(args.req)` before `updateDocument` and `commitTransaction(req)` after `afterChange` (`packages/seo/node_modules/payload/dist/collections/operations/updateByID.js:21,114-166`, `packages/seo/node_modules/payload/dist/utilities/initTransaction.js:4-26`).

## Step 4: Payload `config.i18n.translations` merging and `fa` override path

- `sanitizeConfig` preserves `incomingConfig.i18n?.translations` on `config.i18n.translations` (`packages/seo/node_modules/payload/dist/config/sanitize.js:121-135`).
- `seoPlugin` merges its built-in translations with `deepMergeSimple(translations, config.i18n?.translations ?? {})`, so `config.i18n.translations` (second argument) overrides plugin defaults (`packages/seo/node_modules/@payloadcms/plugin-seo/dist/index.js:225-228`).
- A plugin running after `seoPlugin` can override `fa` keys via `deepMergeSimple(config.i18n?.translations ?? {}, { fa: { 'plugin-seo': { ... } } })` (`packages/seo/node_modules/@payloadcms/plugin-seo/dist/translations/index.js:52`, `packages/seo/node_modules/@payloadcms/plugin-seo/dist/translations/fa.js:3-22`).
- Exact override path for `fa` keys in `@payloadcms/plugin-seo`: `config.i18n.translations.fa['plugin-seo'][key]` (`packages/seo/node_modules/@payloadcms/plugin-seo/dist/translations/fa.js:1-23`).
