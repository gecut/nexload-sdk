import { invalidConfig } from "../core/config.js";
import { HEALTH_ERROR_CODES } from "../core/errors.js";

/** Who may read a route. A request must pass every policy that is set. */
export interface HealthRouteProtection {
  /** Expected as `Authorization: Bearer <token>`. White space around the configured token is ignored. */
  bearerToken?: string | undefined
  /**
   * What an unset or empty `bearerToken` does. `"throw"`, the default, refuses it when the route is created.
   * `"unavailable"` answers each request with `503` and runs no check, for a build without the secrets of the runtime.
   * Needs the key `bearerToken`, also when its value is `undefined`.
   */
  onMissingToken?: "throw" | "unavailable"
  basicAuth?: {
    username: string
    password: string
  }
  /** IPv4 ranges such as `10.0.0.0/8`. Needs `trustProxy`. */
  allowCidrs?: readonly string[]
  /** IPv4 addresses. Needs `trustProxy`. */
  allowIps?: readonly string[]
  trustProxy?: boolean
  proxyHeader?: "x-forwarded-for" | "x-real-ip" | string
  trustedProxyHops?: number
}

export interface RouteRefusal {
  status: number
  code: string
  message: string
  /** The value of `www-authenticate`. */
  challenge?: string | undefined
}

/** Tells why a request with these headers may not go on, or `undefined` when it may. */
export type RouteGuard = (headers: Headers) => RouteRefusal | undefined;

interface AddressRange {
  start: number
  size: number
}

const OCTET = /^(?:0|[1-9]\d{0,2})$/;
const PREFIX_LENGTH = /^\d{1,2}$/;
const encoder = new TextEncoder();

function constantTimeEquals (
  input: Uint8Array, expected: Uint8Array
): boolean {
  const length = Math.max(
    input.length, expected.length
  );
  let mismatch = input.length === expected.length ? 0 : 1;

  for (let index = 0; index < length; index += 1) {
    mismatch |= (input[index] ?? 0) ^ (expected[index] ?? 0);
  }

  return mismatch === 0;
}

function parseAddress (address: string): number | null {
  const octets = address.split(".");

  if (octets.length !== 4 || octets.some((octet) => !OCTET.test(octet) || Number(octet) > 255)) return null;

  return octets.reduce(
    (
      value, octet
    ) => (value * 256) + Number(octet), 0
  );
}

function parseRange (range: string): AddressRange | null {
  const [address = "", prefixLength = "", ...rest] = range.split("/");
  const value = parseAddress(address);

  if (value === null || rest.length > 0 || !PREFIX_LENGTH.test(prefixLength) || Number(prefixLength) > 32) return null;

  const size = 2 ** (32 - Number(prefixLength));

  return { start: value - (value % size), size, };
}

/** The credentials of an `Authorization` header, or an empty text when it has another scheme. */
function readCredentials (
  headers: Headers, scheme: "basic" | "bearer"
): string {
  const value = headers.get("authorization") ?? "";
  const separator = value.indexOf(" ");
  const name = separator === -1 ? "" : value.slice(
    0, separator
  ).toLowerCase();

  return name === scheme ? value.slice(separator + 1).trim() : "";
}

function decodeBase64 (value: string): Uint8Array {
  try {
    return Uint8Array.from(
      atob(value), (character) => character.charCodeAt(0)
    );
  } catch {
    // Not base64. No user has empty credentials, so the request is refused.
    return new Uint8Array();
  }
}

/**
 * Proxies append to the header, so entries on the left are client-supplied.
 * Count from the right to reach the address the trusted proxy observed.
 */
function readAddress (
  headers: Headers, proxyHeader = "x-forwarded-for", trustedProxyHops = 1
): string {
  const entries = (headers.get(proxyHeader) ?? "")
    .split(",")
    .map((entry) => entry.trim())
    .filter((entry) => entry !== "");

  return entries[entries.length - trustedProxyHops] ?? "";
}

function assertProtection (
  protection: HealthRouteProtection, token: string
): void {
  const { basicAuth, allowIps = [], allowCidrs = [], trustedProxyHops, } = protection;
  const hasBearer = "bearerToken" in protection;
  const hasAddresses = allowIps.length > 0 || allowCidrs.length > 0;

  if (!hasBearer && !basicAuth && !hasAddresses) {
    throw invalidConfig("Route protection must configure at least one access policy.");
  }

  // Without the key the token was forgotten, for example in a conditional spread. The route would ask for none.
  if (!hasBearer && protection.onMissingToken !== undefined) {
    throw invalidConfig("onMissingToken needs bearerToken. Pass the key also when the token is not set.");
  }

  if (hasBearer && token === "" && protection.onMissingToken !== "unavailable") {
    throw invalidConfig("Bearer token protection requires a non-empty token.");
  }

  if (basicAuth && (!basicAuth.username.trim() || !basicAuth.password)) {
    throw invalidConfig("Basic authentication requires a non-empty username and password.");
  }

  if (hasBearer && basicAuth) {
    throw invalidConfig("Bearer and Basic authentication cannot share one Authorization header.");
  }

  if (hasAddresses && protection.trustProxy !== true) {
    throw invalidConfig("IP and CIDR protection require trustProxy: true.");
  }

  if (trustedProxyHops !== undefined && (!Number.isInteger(trustedProxyHops) || trustedProxyHops < 1)) {
    throw invalidConfig("trustedProxyHops must be an integer >= 1.");
  }

  if (allowIps.some((address) => parseAddress(address) === null)) {
    throw invalidConfig("IP protection currently accepts valid IPv4 addresses only.");
  }
}

function parseRanges (ranges: readonly string[]): AddressRange[] {
  return ranges.map((range) => {
    const parsed = parseRange(range);

    if (!parsed) {
      throw invalidConfig(`CIDR protection currently accepts valid IPv4 CIDRs only, such as 10.0.0.0/8. Got "${range}".`);
    }

    return parsed;
  });
}

/** Checks the settings once. A route with a wrong setting is refused when it is created, not when it is read. */
export function createRouteGuard (protection?: HealthRouteProtection): RouteGuard {
  if (!protection) return () => undefined;

  const { basicAuth, allowIps = [], allowCidrs = [], proxyHeader, trustedProxyHops, } = protection;
  const token = protection.bearerToken?.trim() ?? "";

  assertProtection(
    protection, token
  );

  const addresses = allowIps.map(parseAddress);
  const ranges = parseRanges(allowCidrs);

  if ("bearerToken" in protection && token === "") {
    return () => ({
      status: 503,
      code: HEALTH_ERROR_CODES.HEALTHCHECK_TOKEN_MISSING,
      message: "Healthcheck token is not configured.",
    });
  }

  const expectedToken = encoder.encode(token);
  const expectedLogin = basicAuth && encoder.encode(`${basicAuth.username}:${basicAuth.password}`);

  function hasCredentials (headers: Headers): boolean {
    if (expectedLogin) {
      // Compared as bytes, so a login in any script matches its UTF-8 form.
      return constantTimeEquals(
        decodeBase64(readCredentials(
          headers, "basic"
        )), expectedLogin
      );
    }

    return token === "" || constantTimeEquals(
      encoder.encode(readCredentials(
        headers, "bearer"
      )), expectedToken
    );
  }

  function hasAddress (headers: Headers): boolean {
    if (addresses.length === 0 && ranges.length === 0) return true;

    const address = parseAddress(readAddress(
      headers, proxyHeader, trustedProxyHops
    ));

    return address !== null
      && (addresses.length === 0 || addresses.includes(address))
      && (ranges.length === 0 || ranges.some(({ start, size, }) => address >= start && address < start + size));
  }

  const challenge = expectedLogin
    ? 'Basic realm="health", charset="UTF-8"'
    : token === "" ? undefined : 'Bearer realm="health"';

  return (headers) => hasCredentials(headers) && hasAddress(headers)
    ? undefined
    : {
      status: 401,
      code: HEALTH_ERROR_CODES.HEALTHCHECK_ROUTE_UNAUTHORIZED,
      message: "Unauthorized.",
      challenge,
    };
}
