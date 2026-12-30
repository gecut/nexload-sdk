import {
  beforeChangeTraverseFields,
  beforeValidateTraverseFields,
  buildConfig,
  ValidationError,
} from "payload";

import { defineEntity } from "../../dist/index.js";
import { payloadFields } from "../../dist/payload/index.js";

const slug = "docs";

/** Compiles canonical fields to the Payload fields of one collection. */
export function compiled(fields) {
  return payloadFields(defineEntity({ name: "Written", fields })).all();
}

/**
 * Sends a write through the field pipeline of Payload, without a database.
 * Returns the data that Payload would store, or throws the `ValidationError` that it would answer with.
 */
export async function writeDocument({
  blocks = [],
  fields,
  data,
  doc = {},
  operation = "create",
  drafts,
  draft = false,
  language = "en",
  locale = null,
  localization,
  trash = false,
  unpublishAllLocales = false,
}) {
  const config = await buildConfig({
    secret: "payload-schema-write-secret-0000000000000000",
    blocks,
    collections: [{ slug, fields, trash, ...(drafts === undefined ? {} : { versions: { drafts } }) }],
    ...(localization === undefined ? {} : { localization }),
    telemetry: false,
    typescript: { autoGenerate: false },
  });
  const collection = config.collections.find((candidate) => candidate.slug === slug);
  const t = (key) => `${language}:${key}`;
  const i18n = { language, fallbackLanguage: "en", t };
  const collections = Object.fromEntries(config.collections.map((entry) => [entry.slug, { config: entry }]));
  const sharedBlocks = Object.fromEntries(config.blocks.map((block) => [block.slug, block]));
  const req = { context: {}, i18n, locale, payload: { blocks: sharedBlocks, collections, config, logger: console }, t };
  const incoming = structuredClone(data);
  const stored = structuredClone(doc);
  const skipValidation = draft && !drafts?.validate;
  // As in `updateDocument`: a write that moves a document to the trash or back, and one that unpublishes all locales,
  // validates only the fields that it sends.
  const movesInTrash = trash && (data.deletedAt || (doc.deletedAt && data._status !== "published"));
  const submittedTopLevelFieldNames = movesInTrash || unpublishAllLocales ? new Set(Object.keys(data)) : undefined;

  if (draft) incoming._status = "draft";

  const shared = {
    collection,
    context: req.context,
    doc: stored,
    fields: collection.fields,
    global: null,
    operation,
    overrideAccess: true,
    parentIndexPath: "",
    parentIsLocalized: false,
    parentPath: "",
    parentSchemaPath: "",
    req,
    siblingDoc: stored,
  };

  await beforeValidateTraverseFields({ ...shared, data: incoming, siblingData: incoming });

  const errors = [];
  const mergeLocaleActions = [];

  await beforeChangeTraverseFields({
    ...shared,
    data: incoming,
    docWithLocales: stored,
    errors,
    fieldLabelPath: "",
    mergeLocaleActions,
    siblingData: incoming,
    siblingDocWithLocales: stored,
    skipValidation,
    submittedTopLevelFieldNames,
  });

  if (errors.length > 0) throw new ValidationError({ collection: slug, errors, req }, t);
  for (const action of mergeLocaleActions) await action();

  return incoming;
}
