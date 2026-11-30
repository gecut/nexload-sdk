import type { SeoDocument } from "./types";

function safeDecode(segment: string): string {
  try {
    return decodeURIComponent(segment);
  } catch {
    return segment;
  }
}

function encodeSegment(segment: string): string {
  return encodeURIComponent(safeDecode(segment));
}

function isLocalhost(hostname: string): boolean {
  return hostname === "localhost" || hostname === "127.0.0.1" || hostname === "[::1]";
}

/** Validate and normalize the canonical site origin without a trailing slash. */
export function assertSiteUrl(url: string): string {
  const parsed = new URL(url);

  if (parsed.username !== "" || parsed.password !== "") {
    throw new TypeError("Site URL must not contain credentials");
  }
  const allowedProtocol =
    parsed.protocol === "https:" ||
    (parsed.protocol === "http:" && isLocalhost(parsed.hostname));

  if (!allowedProtocol) {
    throw new TypeError("Site URL must use https (or http for localhost)");
  }
  if ((parsed.pathname !== "/" && parsed.pathname !== "") || parsed.search !== "" || parsed.hash !== "") {
    throw new TypeError("Site URL must be an origin without path, query, or hash");
  }

  return parsed.origin;
}

/** Encode pathname and query segments exactly once, ensuring a leading slash and dropping fragments. */
export function encodePath(path: string): string {
  const withoutHash = path.split("#", 1)[0] ?? "";
  const queryIndex = withoutHash.indexOf("?");
  const rawPath = queryIndex === -1 ? withoutHash : withoutHash.slice(0, queryIndex);
  const rawQuery = queryIndex === -1 ? "" : withoutHash.slice(queryIndex + 1);

  const normalizedPath = rawPath === "" ? "/" : rawPath.startsWith("/") ? rawPath : `/${rawPath}`;
  const encodedPath =
    normalizedPath === "/"
      ? "/"
      : normalizedPath.split("/").map(encodeSegment).join("/");

  if (queryIndex === -1 || rawQuery.length === 0) {
    return encodedPath;
  }

  const encodedQuery = rawQuery
    .split("&")
    .map((pair) => pair.split("=").map(encodeSegment).join("="))
    .join("&");

  return `${encodedPath}?${encodedQuery}`;
}

/** Normalize a path into a canonical redirect lookup key with decoded segments and preserved separators. */
export function toRedirectKey(path: string): string {
  const withoutHash = path.split("#", 1)[0] ?? "";
  const withoutQuery = withoutHash.split("?", 1)[0] ?? "";
  const withLeadingSlash =
    withoutQuery === "" ? "/" : withoutQuery.startsWith("/") ? withoutQuery : `/${withoutQuery}`;
  const trimmed =
    withLeadingSlash.length > 1 && withLeadingSlash.endsWith("/")
      ? withLeadingSlash.slice(0, -1)
      : withLeadingSlash;

  if (trimmed === "/") {
    return "/";
  }

  return trimmed
    .split("/")
    .map((segment) => safeDecode(segment).replace(/%/g, "%25").replace(/\//g, "%2F"))
    .join("/");
}

/** Resolve a relative path or absolute URL against the site origin using single-encoding normalization. */
export function toAbsoluteUrl(siteUrl: string, pathOrUrl: string): string {
  const origin = assertSiteUrl(siteUrl);

  if (pathOrUrl.startsWith("https://") || pathOrUrl.startsWith("http://")) {
    const parsed = new URL(pathOrUrl);

    return `${parsed.origin}${encodePath(parsed.pathname + parsed.search)}`;
  }

  return `${origin}${encodePath(pathOrUrl)}`;
}

/** Validate a user-entered canonical URL or path for a given site origin. */
export function validateCanonicalInput(
  value: string | null | undefined,
  siteUrl: string,
): true | string {
  if (value == null || value === "") {
    return true;
  }
  const origin = assertSiteUrl(siteUrl);

  if (value.includes("#")) {
    return "Canonical URL must not contain a fragment (#)";
  }
  if (value.startsWith("/")) {
    if (value.startsWith("//")) {
      return `Use a path that starts with / or an https URL on ${origin}`;
    }

    return true;
  }

  let parsed: URL;

  try {
    parsed = new URL(value);
  } catch {
    return `Use a path that starts with / or an https URL on ${origin}`;
  }

  if (parsed.username !== "" || parsed.password !== "") {
    return "Canonical URL must not contain credentials";
  }
  if (parsed.origin !== origin) {
    return `Use a path that starts with / or an https URL on ${origin}`;
  }

  return true;
}

/** Compute the absolute canonical URL for a document. */
export function canonicalUrlOf(doc: SeoDocument, siteUrl: string): string {
  return toAbsoluteUrl(siteUrl, doc.meta.canonicalUrl || doc.path);
}

/** Return true when a document's canonical URL resolves to its own path. */
export function isSelfCanonical(doc: SeoDocument, siteUrl: string): boolean {
  return canonicalUrlOf(doc, siteUrl) === toAbsoluteUrl(siteUrl, doc.path);
}
