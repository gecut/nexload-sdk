import type { Metadata } from "next";

import type { Logger } from "@nexload-sdk/logger";

import type { SeoDocument, SeoSite } from "../types.js";

import { resolveJsonLd } from "./graph.js";
import { resolveMetadata } from "./metadata.js";

/** Resolve Next.js `Metadata` and JSON-LD script payload for a document and site. */
export function resolveSeo(
  doc: SeoDocument,
  site: SeoSite,
  options?: { logger?: Logger },
): { metadata: Metadata; jsonLd: string | null } {
  return { metadata: resolveMetadata(doc, site), jsonLd: resolveJsonLd(doc, site, options) };
}
