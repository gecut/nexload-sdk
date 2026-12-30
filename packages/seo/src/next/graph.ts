import type { Logger } from "@nexload-sdk/logger";
import type { Money } from "@nexload-sdk/persian/money";

import { convertMoney } from "@nexload-sdk/persian/money";

import type { SeoDocument, SeoSite } from "../types.js";

import {
  assertSiteUrl,
  canonicalUrlOf,
  isSelfCanonical,
  tryAbsoluteUrl,
  tryAssetUrl,
} from "../url.js";

type JsonLdNode = Record<string, unknown>;

function escapeJsonLd(json: string): string {
  return json
    .replace(/</g, "\\u003c")
    .replace(/>/g, "\\u003e")
    .replace(/&/g, "\\u0026")
    .replace(/\u2028/g, "\\u2028")
    .replace(/\u2029/g, "\\u2029");
}

function buildOffer(
  price: Money,
  inStock: boolean,
  canonical: string,
  documentId: string,
  logger: Logger,
): JsonLdNode | undefined {
  try {
    const converted = convertMoney(price, "IRR");

    if (converted.amount < 0) {
      logger.warn(
        { event: "seo.schema.offer_skipped", documentId },
        "Offer omitted: invalid price",
      );

      return undefined;
    }

    return {
      "@type": "Offer",
      price: String(converted.amount),
      priceCurrency: "IRR",
      availability: inStock ? "https://schema.org/InStock" : "https://schema.org/OutOfStock",
      url: canonical,
    };
  } catch {
    logger.warn(
      { event: "seo.schema.offer_skipped", documentId },
      "Offer omitted: invalid price",
    );

    return undefined;
  }
}

/** Build an escaped JSON-LD `@graph` string for indexable, self-canonical pages. */
export function buildJsonLd(doc: SeoDocument, site: SeoSite, logger: Logger): string | null {
  if (!site.indexing || doc.meta.noIndex || !isSelfCanonical(doc, site.url)) {
    return null;
  }

  const siteOrigin = assertSiteUrl(site.url);
  const canonical = canonicalUrlOf(doc, siteOrigin);
  const orgId = `${siteOrigin}/#organization`;
  const resolvedTitle = doc.meta.title || doc.title;

  const organization: JsonLdNode = {
    "@type": "Organization",
    "@id": orgId,
    name: site.organization.name || site.name,
    url: siteOrigin,
  };

  if (site.organization.logoUrl) {
    const logoUrl = tryAssetUrl(siteOrigin, site.organization.logoUrl);

    if (logoUrl !== undefined) {
      organization.logo = logoUrl;
    }
  }
  if (site.organization.sameAs.length > 0) {
    organization.sameAs = site.organization.sameAs;
  }

  const website: JsonLdNode = {
    "@type": "WebSite",
    "@id": `${siteOrigin}/#website`,
    url: siteOrigin,
    name: site.name,
    publisher: { "@id": orgId },
  };

  const graph: JsonLdNode[] = [organization, website];

  const breadcrumbItems = (doc.breadcrumbs ?? []).flatMap((item) => {
    const url = tryAbsoluteUrl(siteOrigin, item.path);

    return url === undefined ? [] : [{ name: item.name, url }];
  });

  if (breadcrumbItems.length > 0) {
    graph.push({
      "@type": "BreadcrumbList",
      "@id": `${canonical}#breadcrumb`,
      itemListElement: breadcrumbItems.map((item, index) => ({
        "@type": "ListItem",
        position: index + 1,
        name: item.name,
        item: item.url,
      })),
    });
  }

  if (doc.entity?.kind === "article") {
    const personId = `${siteOrigin}/#/person/${encodeURIComponent(doc.entity.author.id)}`;
    const modifiedDate = doc.contentUpdatedAt ?? doc.publishedAt;

    graph.push({
      "@type": "Person",
      "@id": personId,
      name: doc.entity.author.name,
    });

    const article: JsonLdNode = {
      "@type": "Article",
      "@id": `${canonical}#article`,
      headline: resolvedTitle,
      url: canonical,
      mainEntityOfPage: canonical,
      author: { "@id": personId },
      publisher: { "@id": orgId },
    };

    if (doc.publishedAt) {
      article.datePublished = doc.publishedAt;
    }
    if (modifiedDate) {
      article.dateModified = modifiedDate;
    }
    if (doc.meta.image) {
      const imageUrl = tryAssetUrl(siteOrigin, doc.meta.image.url);

      if (imageUrl !== undefined) {
        article.image = imageUrl;
      }
    }

    graph.push(article);
  } else if (doc.entity?.kind === "product") {
    const product: JsonLdNode = {
      "@type": "Product",
      "@id": `${canonical}#product`,
      name: resolvedTitle,
      sku: doc.entity.sku,
      url: canonical,
    };

    if (doc.meta.description) {
      product.description = doc.meta.description;
    }
    if (doc.entity.images.length > 0) {
      const images = doc.entity.images
        .map((imageUrl) => tryAssetUrl(siteOrigin, imageUrl))
        .filter((url): url is string => url !== undefined);

      if (images.length > 0) {
        product.image = images;
      }
    }
    if (doc.entity.price !== undefined) {
      const offer = buildOffer(
        doc.entity.price,
        doc.entity.inStock,
        canonical,
        doc.id,
        logger,
      );

      if (offer !== undefined) {
        product.offers = offer;
      }
    }

    graph.push(product);
  }

  return escapeJsonLd(
    JSON.stringify({
      "@context": "https://schema.org",
      "@graph": graph,
    }),
  );
}
