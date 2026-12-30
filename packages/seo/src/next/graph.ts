import type { Logger } from "@nexload-sdk/logger";
import type { Money } from "@nexload-sdk/persian/money";

import { logger } from "@nexload-sdk/logger";
import { convertMoney } from "@nexload-sdk/persian/money";

import type { SeoDocument, SeoProductEntity, SeoSite } from "../types.js";

import {
  assertSiteUrl,
  canonicalUrlOf,
  isSelfCanonical,
  pageUrlOf,
  tryAbsoluteUrl,
  tryAssetUrl,
} from "../url.js";

type JsonLdNode = Record<string, unknown>;

let defaultLogger: Logger | undefined;

function getDefaultLogger(): Logger {
  return (defaultLogger ??= logger.child({ module: "seo-next" }));
}

function escapeJsonLd(json: string): string {
  return json
    .replace(/</g, "\\u003c")
    .replace(/>/g, "\\u003e")
    .replace(/&/g, "\\u0026")
    .replace(/\u2028/g, "\\u2028")
    .replace(/\u2029/g, "\\u2029");
}

function isText(value: unknown): value is string {
  return typeof value === "string" && value.trim().length > 0;
}

function keepText(value: string | string[] | undefined): string | string[] | undefined {
  if (Array.isArray(value)) {
    const items = value.filter(isText);

    return items.length > 0 ? items : undefined;
  }

  return isText(value) ? value : undefined;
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

function buildAggregateRating(
  rating: NonNullable<SeoProductEntity["aggregateRating"]>,
  documentId: string,
  logger: Logger,
): JsonLdNode | undefined {
  const { value, count, best } = rating;

  // A product that nobody rated yet is not an error.
  if (count === 0) {
    return undefined;
  }

  const scaleEnd = best ?? 5;
  const isValid =
    Number.isInteger(count) &&
    count > 0 &&
    Number.isFinite(value) &&
    Number.isFinite(scaleEnd) &&
    value >= 1 &&
    value <= scaleEnd;

  if (!isValid) {
    logger.warn(
      { event: "seo.schema.rating_skipped", documentId },
      "Rating omitted: invalid value or count",
    );

    return undefined;
  }

  const node: JsonLdNode = {
    "@type": "AggregateRating",
    ratingValue: value,
    ratingCount: count,
  };

  if (best != null) {
    node.bestRating = best;
  }

  return node;
}

function buildProduct(
  doc: SeoDocument,
  entity: SeoProductEntity,
  siteOrigin: string,
  canonical: string,
  logger: Logger,
): JsonLdNode {
  const product: JsonLdNode = {
    "@type": "Product",
    "@id": `${canonical}#product`,
    // The meta title is for search results. The product keeps its own name.
    name: [doc.title, doc.meta.title].find(isText),
    sku: entity.sku,
    url: canonical,
  };

  if (doc.meta.description) {
    product.description = doc.meta.description;
  }

  const images = entity.images
    .map((imageUrl) => tryAssetUrl(siteOrigin, imageUrl))
    .filter((url): url is string => url !== undefined);

  if (images.length > 0) {
    product.image = images;
  }
  if (isText(entity.brand?.name)) {
    product.brand = { "@type": "Brand", name: entity.brand.name };
  }

  for (const key of ["gtin", "mpn", "color", "material", "size"] as const) {
    const value = keepText(entity[key]);

    if (value !== undefined) {
      product[key] = value;
    }
  }

  const properties = (entity.additionalProperty ?? []).filter(
    ({ name, value }) => isText(name) && isText(value),
  );

  if (properties.length > 0) {
    product.additionalProperty = properties.map(({ name, value }) => ({
      "@type": "PropertyValue",
      name,
      value,
    }));
  }
  if (entity.aggregateRating) {
    const rating = buildAggregateRating(entity.aggregateRating, doc.id, logger);

    if (rating !== undefined) {
      product.aggregateRating = rating;
    }
  }
  if (entity.price !== undefined) {
    const offer = buildOffer(entity.price, entity.inStock, canonical, doc.id, logger);

    if (offer !== undefined) {
      product.offers = offer;
    }
  }

  return product;
}

/** Build an escaped JSON-LD `@graph` string for indexable, self-canonical pages. */
export function resolveJsonLd(
  doc: SeoDocument,
  site: SeoSite,
  options?: { logger?: Logger },
): string | null {
  if (!site.indexing || doc.meta.noIndex || !isSelfCanonical(doc, site.url)) {
    return null;
  }

  const siteOrigin = assertSiteUrl(site.url);
  const canonical = canonicalUrlOf(doc, siteOrigin);
  const hostName = new URL(siteOrigin).hostname;
  const orgId = `${siteOrigin}/#organization`;

  const organization: JsonLdNode = {
    "@type": "Organization",
    "@id": orgId,
    name: [site.organization.name, site.name].find(isText) ?? hostName,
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
    name: [site.name, site.organization.name].find(isText) ?? hostName,
    publisher: { "@id": orgId },
  };

  // schema.org takes a language tag, such as fa-IR.
  const language = site.locale?.replaceAll("_", "-");

  if (language) {
    website.inLanguage = language;
  }

  const graph: JsonLdNode[] = [organization, website];

  const breadcrumbItems = (doc.breadcrumbs ?? []).flatMap((item) => {
    const url = tryAbsoluteUrl(siteOrigin, item.path);

    if (url === undefined) {
      return [];
    }

    // A page of this site has the spelling of its canonical. The URL of another site stays as it is.
    return [
      { name: item.name, url: new URL(url).origin === siteOrigin ? pageUrlOf(siteOrigin, url) : url },
    ];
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
      headline: doc.meta.title || doc.title,
      url: canonical,
      mainEntityOfPage: canonical,
      author: { "@id": personId },
      publisher: { "@id": orgId },
    };

    if (language) {
      article.inLanguage = language;
    }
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
    graph.push(
      buildProduct(
        doc,
        doc.entity,
        siteOrigin,
        canonical,
        options?.logger ?? getDefaultLogger(),
      ),
    );
  }

  return escapeJsonLd(
    JSON.stringify({
      "@context": "https://schema.org",
      "@graph": graph,
    }),
  );
}
