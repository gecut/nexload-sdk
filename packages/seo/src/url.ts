import type { SeoDocument } from "./types.js";

const SCHEME_RE = /^[a-z][a-z0-9+.-]*:/i;
const LONE_PERCENT_RE = /%(?![0-9A-Fa-f]{2})/g;
const UNSAFE_SEGMENT_CHARS_RE = /[^A-Za-z0-9\-._~!$&'()*+,;=%]+/g;

function escapeLonePercents(segment: string): string {
  return segment.replace(LONE_PERCENT_RE, "%25");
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
      : normalizedSegments.map(encodeSegment).join("/");

  if (queryIndex === -1 || rawQuery.length === 0) {
    return encodedPath;
  }

  const encodedQuery = rawQuery
    .split("&")
    .map((pair) => pair.split("=").map(encodeQueryPart).join("="))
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

  if (SCHEME_RE.test(pathOrUrl)) {
    const parsed = parseAbsoluteUrl(pathOrUrl);

    if (parsed === null) {
      throw new TypeError("Invalid absolute URL");
    }
    if (parsed.protocol !== "https:" && parsed.protocol !== "http:") {
      throw new TypeError("Invalid absolute URL");
    }

    return `${parsed.origin}${encodePath(parsed.pathname + parsed.search)}`;
  }

  return `${origin}${encodePath(pathOrUrl)}`;
}

/** Resolve a relative path or absolute URL against the site origin, returning undefined on TypeError. */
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

/** Compute the absolute canonical URL for a document. */
export function canonicalUrlOf(doc: SeoDocument, siteUrl: string): string {
  const override = doc.meta.canonicalUrl;
  const target =
    override && validateCanonicalInput(override, siteUrl) === true ? override : doc.path;

  return toAbsoluteUrl(siteUrl, target);
}

/** Return true when a document's canonical URL resolves to its own path. */
export function isSelfCanonical(doc: SeoDocument, siteUrl: string): boolean {
  return canonicalUrlOf(doc, siteUrl) === toAbsoluteUrl(siteUrl, doc.path);
}
