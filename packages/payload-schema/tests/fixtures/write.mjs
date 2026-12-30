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
  fields,
  data,
  doc = {},
  operation = "create",
  drafts,
  draft = false,
  language = "en",
  locale = null,
  localization,
}) {
  const config = await buildConfig({
    secret: "payload-schema-write-secret-0000000000000000",
    collections: [{ slug, fields, ...(drafts === undefined ? {} : { versions: { drafts } }) }],
    ...(localization === undefined ? {} : { localization }),
    telemetry: false,
    typescript: { autoGenerate: false },
  });
  const collection = config.collections.find((candidate) => candidate.slug === slug);
  const t = (key) => `${language}:${key}`;
  const i18n = { language, fallbackLanguage: "en", t };
  const collections = Object.fromEntries(config.collections.map((entry) => [entry.slug, { config: entry }]));
  const req = { context: {}, i18n, locale, payload: { collections, config, logger: console }, t };
  const incoming = structuredClone(data);
  const stored = structuredClone(doc);
  const skipValidation = draft && !drafts?.validate;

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
  });

  if (errors.length > 0) throw new ValidationError({ collection: slug, errors, req }, t);
  for (const action of mergeLocaleActions) await action();

  return incoming;
}
