import type { SeoDocument, SeoEntity, SeoSourceDoc } from "./types.js";

import { mapUpload } from "./site.js";

function isNonEmptyString(value: unknown): value is string {
  return typeof value === "string" && value.length > 0;
}

function buildMeta(raw: SeoSourceDoc["meta"]): SeoDocument["meta"] {
  const meta: SeoDocument["meta"] = {};

  if (isNonEmptyString(raw?.title)) {
    meta.title = raw.title;
  }
  if (isNonEmptyString(raw?.description)) {
    meta.description = raw.description;
  }

  const image = mapUpload(raw?.image);

  if (image !== undefined) {
    meta.image = image;
  }
  if (isNonEmptyString(raw?.canonicalUrl)) {
    meta.canonicalUrl = raw.canonicalUrl;
  }
  if (typeof raw?.noIndex === "boolean") {
    meta.noIndex = raw.noIndex;
  }
  if (typeof raw?.noFollow === "boolean") {
    meta.noFollow = raw.noFollow;
  }
  if (typeof raw?.noSnippet === "boolean") {
    meta.noSnippet = raw.noSnippet;
  }

  return meta;
}

/** Project a Payload collection document into a normalized `SeoDocument` contract. */
export function toSeoDocument(
  doc: SeoSourceDoc,
  options: {
    path: string;
    entity?: SeoEntity;
    breadcrumbs?: SeoDocument["breadcrumbs"];
  },
): SeoDocument {
  const result: SeoDocument = {
    id: String(doc.id),
    path: options.path,
    title: typeof doc.title === "string" ? doc.title : "",
    meta: buildMeta(doc.meta),
  };

  if (isNonEmptyString(doc.publishedAt)) {
    result.publishedAt = doc.publishedAt;
  }
  if (isNonEmptyString(doc.contentUpdatedAt)) {
    result.contentUpdatedAt = doc.contentUpdatedAt;
  }
  if (options.breadcrumbs !== undefined) {
    result.breadcrumbs = options.breadcrumbs;
  }
  if (options.entity !== undefined) {
    result.entity = options.entity;
  }

  return result;
}
