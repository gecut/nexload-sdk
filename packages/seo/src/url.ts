import type { SeoDocument } from "./types.js";

const SCHEME_RE = /^[a-z][a-z0-9+.-]*:/i;
const LONE_PERCENT_RE = /%(?![0-9A-Fa-f]{2})/g;
const UNSAFE_SEGMENT_CHARS_RE = /[^A-Za-z0-9\-._~!$&'()*+,;=%]+/g;
// RFC 3986 allows : @ , ; = + $ & in a path segment, and encodeURIComponent escapes them.
const ESCAPED_LEGAL_PATH_CHARS_RE = /%(?:3A|40|2C|3B|3D|2B|24|26)/gi;

function escapeLonePercents(value: string): string {
  return value.replace(LONE_PERCENT_RE, "%25");
}

function safeDecode(segment: string): string {
  const escaped = escapeLonePercents(segment);

  try {
    return decodeURIComponent(escaped);
  } catch {
    return escaped;
  }
}

function encodeSegment(segment: string): string {
  const escaped = escapeLonePercents(segment);

  try {
    return encodeURIComponent(decodeURIComponent(escaped));
  } catch {
    return escaped.replace(UNSAFE_SEGMENT_CHARS_RE, (ch) => encodeURIComponent(ch));
  }
}

function encodePathSegment(segment: string): string {
  return encodeSegment(segment).replace(ESCAPED_LEGAL_PATH_CHARS_RE, decodeURIComponent);
}

function encodeQueryPart(part: string): string {
  return part.split("+").map(encodeSegment).join("+");
}

function removeDotSegments(parts: string[]): string[] {
  const output: string[] = [];

  for (let i = 0; i < parts.length; i += 1) {
    const seg = parts[i] ?? "";
    const decoded = safeDecode(seg);
    const isLast = i === parts.length - 1;

    if (decoded === ".") {
      if (isLast && output.length > 0) {
        output.push("");
      }
      continue;
    }
    if (decoded === "..") {
      if (output.length > 1) {
        output.pop();
      }
      if (isLast && output.length > 0) {
        output.push("");
      }
      continue;
    }
    output.push(seg);
  }

  return output;
}

function parseAbsoluteUrl(value: string): URL | null {
  if (!SCHEME_RE.test(value)) {
    return null;
  }
  try {
    return new URL(value);
  } catch {
    return null;
  }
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

  const leadingSlashPath =
    rawPath === "" ? "/" : rawPath.startsWith("/") ? rawPath : `/${rawPath}`;
  const normalizedSegments = removeDotSegments(leadingSlashPath.split("/"));
  const encodedPath =
    normalizedSegments.length <= 1
      ? "/"
      : normalizedSegments.map(encodePathSegment).join("/");

  if (queryIndex === -1 || rawQuery.length === 0) {
    return encodedPath;
  }

  const encodedQuery = rawQuery
    .split("&")
    .map((pair) => pair.split("=").map(encodeQueryPart).join("="))
    .join("&");

  return `${encodedPath}?${encodedQuery}`;
}

function withoutTrailingSlashes(path: string): string {
  let end = path.length;

  while (path[end - 1] === "/") {
    end -= 1;
  }

  return path.slice(0, end);
}

/**
 * Normalize a path into a canonical redirect lookup key with decoded segments and preserved separators.
 * What would read as syntax stays encoded: `%`, `/`, `?`, `#` and whitespace at the end. So a key is the key of itself,
 * and a stored key can be normalized again.
 */
export function toRedirectKey(path: string): string {
  const withoutHash = path.split("#", 1)[0] ?? "";
  const withoutQuery = withoutHash.split("?", 1)[0] ?? "";
  const trimmed = withoutTrailingSlashes(withoutQuery);

  if (trimmed === "") {
    return "/";
  }

  const key = (trimmed.startsWith("/") ? trimmed : `/${trimmed}`)
    .split("/")
    .map((segment) => safeDecode(segment).replace(/[%/?#]/g, encodeURIComponent))
    .join("/");
  const visible = key.trimEnd();

  return visible + encodeURIComponent(key.slice(visible.length));
}

/**
 * The lookup key of the `from` that a person typed: a path in any spelling, or a page URL of this site. A URL of another
 * site stays as it is. So does a query or a fragment without a path, because its key would be that of the home page.
 */
export function normalizeRedirectFrom(value: string, siteUrl: string): string {
  const trimmed = value.trim();
  const url = parseAbsoluteUrl(trimmed);

  if (trimmed === "" || (url !== null && url.origin !== assertSiteUrl(siteUrl))) {
    return trimmed;
  }

  const key = toRedirectKey(url === null ? trimmed : url.pathname);

  return key === "/" && /[?#]/.test(trimmed) ? trimmed : key;
}

/**
 * Encode a path once and put it on the site origin, or return an absolute URL as the URL parser writes it, with each
 * lone percent sign escaped.
 */
export function toAbsoluteUrl(siteUrl: string, pathOrUrl: string): string {
  const origin = assertSiteUrl(siteUrl);

  if (SCHEME_RE.test(pathOrUrl)) {
    const parsed = parseAbsoluteUrl(pathOrUrl);

    if (parsed === null) {
      throw new TypeError("Invalid absolute URL");
    }
    if (parsed.protocol !== "https:" && parsed.protocol !== "http:") {
      throw new TypeError("Invalid absolute URL");
    }

    // The parser keeps a lone percent sign, which some servers refuse.
    return `${parsed.origin}${escapeLonePercents(parsed.pathname + parsed.search)}`;
  }

  return `${origin}${encodePath(pathOrUrl)}`;
}

/** Do the same as `toAbsoluteUrl`, returning undefined when the value is not a web URL. */
export function tryAbsoluteUrl(siteUrl: string, value: string): string | undefined {
  try {
    return toAbsoluteUrl(siteUrl, value);
  } catch (err) {
    if (err instanceof TypeError) {
      return undefined;
    }

    throw err;
  }
}

/**
 * Resolve the URL of an image or a logo, returning undefined when it is not a web URL.
 * A value that starts with `//` keeps its own host and gets the protocol of the site.
 */
export function tryAssetUrl(siteUrl: string, value: string): string | undefined {
  const url = value.startsWith("//") ? `${new URL(siteUrl).protocol}${value}` : value;

  return tryAbsoluteUrl(siteUrl, url);
}

/** Validate a user-entered canonical URL or path for a given site origin. */
export function validateCanonicalInput(
  value: string | null | undefined,
  siteUrl: string,
  language?: string,
): true | string {
  if (value == null || value === "") {
    return true;
  }
  const origin = assertSiteUrl(siteUrl);
  const isFa = language === "fa";
  const invalidMessage = isFa
    ? `یک مسیر که با / شروع میشود یا آدرس https روی ${origin} وارد کنید`
    : `Use a path that starts with / or an https URL on ${origin}`;

  if (value.includes("#")) {
    return isFa
      ? "آدرس کنونیکال نباید # داشته باشد"
      : "Canonical URL must not contain a fragment (#)";
  }
  if (value.startsWith("/")) {
    if (value.startsWith("//")) {
      return invalidMessage;
    }

    return true;
  }

  const parsed = parseAbsoluteUrl(value);

  if (parsed === null) {
    return invalidMessage;
  }

  if (parsed.username !== "" || parsed.password !== "") {
    return isFa
      ? "آدرس کنونیکال نباید نام کاربری یا رمز داشته باشد"
      : "Canonical URL must not contain credentials";
  }

  const siteOriginUrl = new URL(origin);
  const allowedProtocol =
    parsed.protocol === "https:" ||
    (parsed.protocol === "http:" &&
      siteOriginUrl.protocol === "http:" &&
      isLocalhost(siteOriginUrl.hostname));

  if (!allowedProtocol || parsed.origin !== origin) {
    return invalidMessage;
  }

  return true;
}

/** One spelling for each page URL, so that an override and the path of a document compare equal. */
export function pageUrlOf(siteUrl: string, pathOrUrl: string): string {
  const { origin, pathname, search } = new URL(toAbsoluteUrl(siteUrl, pathOrUrl));

  return `${origin}${encodePath(pathname + search)}`;
}

function withoutTrailingSlash(pageUrl: string): string {
  return pageUrl.replace(/^([^?]*)\/(?=\?|$)/, "$1");
}

/** Compute the absolute canonical URL for a document. */
export function canonicalUrlOf(doc: SeoDocument, siteUrl: string): string {
  const ownUrl = pageUrlOf(siteUrl, doc.path);
  const override = doc.meta.canonicalUrl;

  if (!override || validateCanonicalInput(override, siteUrl) !== true) {
    return ownUrl;
  }

  const overrideUrl = pageUrlOf(siteUrl, override);

  return withoutTrailingSlash(overrideUrl) === withoutTrailingSlash(ownUrl)
    ? ownUrl
    : overrideUrl;
}

/** Return true when a document's canonical URL resolves to its own path. */
export function isSelfCanonical(doc: SeoDocument, siteUrl: string): boolean {
  return canonicalUrlOf(doc, siteUrl) === pageUrlOf(siteUrl, doc.path);
}
