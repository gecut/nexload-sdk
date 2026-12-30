import { toEnglishDigits } from "@nexload-sdk/persian";

import { defineSmsAdapter } from "../../adapter/define.js";
import { KAVENEGAR_TOKEN_NAMES, kavenegarDescriptor } from "../../adapter/kavenegar-descriptor.js";
import { SmsError, type SmsErrorCode } from "../../core/errors.js";

/** Kavenegar `verify/lookup`. The API key is a path segment: never log this URL. */
const KAVENEGAR_LOOKUP_URL = (apiKey: string): string => `https://api.kavenegar.com/v1/${encodeURIComponent(apiKey)}/verify/lookup.json`;

/**
 * Statuses that reject this message for good. Every other non-200 status is transient (thrown).
 * Source: https://kavenegar.com/rest.html (verify/lookup and the general error table), checked 2026-12-14.
 */
const PERMANENT: Readonly<Record<number, SmsErrorCode>> = {
  400: "INVALID_TOKENS",
  406: "INVALID_TOKENS",
  411: "INVALID_RECEPTOR",
  413: "INVALID_TOKENS",
  // Links are not allowed in the message.
  420: "INVALID_TOKENS",
  422: "INVALID_TOKENS",
  424: "TEMPLATE_UNKNOWN",
  428: "INVALID_TOKENS",
  431: "INVALID_TOKENS",
  // The template was defined without a %token.
  432: "TEMPLATE_UNKNOWN",
  607: "INVALID_TOKENS",
};

/**
 * Statuses that point at the account (API key, IP restriction, credit, disabled service): held until an admin fixes it.
 * 429 is "IP restricted" in this API, not a rate limit; the rate limit is 451 and stays transient.
 * Source: https://kavenegar.com/rest.html (general error table), checked 2026-12-14.
 */
const ACCOUNT = new Set([401, 403, 407, 416, 418, 426, 429, 501]);

/** Longest token value Kavenegar accepts. A longer one is refused, never truncated: a cut OTP would be a wrong code. */
const MAX_TOKEN_LENGTH = 100;

const MAX_SPACES: Readonly<Record<string, number>> = { token10: 5, token20: 8 };
// Control and zero-width characters (ZWNJ, ZWJ, marks, BOM) and `_` become spaces, which `sanitizeKavenegarToken` then removes or limits.
// eslint-disable-next-line no-control-regex -- control characters are exactly what is replaced
const CONTROL_OR_ZERO_WIDTH = /[\u0000-\u001F\u007F\u200B-\u200F\uFEFF_]+/g;

/** Makes a token acceptable to Kavenegar (error 431 otherwise). */
export function sanitizeKavenegarToken(name: string, value: string): string {
  const normalized = toEnglishDigits(value).replace(CONTROL_OR_ZERO_WIDTH, " ");
  const maxSpaces = MAX_SPACES[name];

  if (maxSpaces === undefined) return normalized.replace(/\s+/g, "");

  return normalized.trim().split(/\s+/).filter(Boolean).slice(0, maxSpaces + 1).join(" ");
}

type KavenegarEntry = { messageid?: unknown; status?: unknown; statustext?: unknown; cost?: unknown };

type KavenegarBody = { return?: { status?: unknown; message?: unknown }; entries?: unknown };

/** The entries as a list. An answer about one message can hold its entry as an object instead of a list. */
function entriesOf(data: KavenegarBody): KavenegarEntry[] {
  const entries: unknown[] = Array.isArray(data.entries) ? data.entries : [data.entries];

  return entries.filter((entry): entry is KavenegarEntry => entry !== null && typeof entry === "object");
}

/** Keeps ids and statuses only: entries also hold the receptor and the message text (the OTP). */
function redactKavenegar(raw: unknown): unknown {
  if (raw === null || typeof raw !== "object") return null;

  const data = raw as KavenegarBody;

  return {
    return: { status: data.return?.status },
    entries: entriesOf(data).map((entry) => ({ messageid: entry.messageid, status: entry.status, statustext: entry.statustext, cost: entry.cost })),
  };
}

export const kavenegarAdapter = defineSmsAdapter(kavenegarDescriptor, {
  async send(ctx) {
    const body = new URLSearchParams({ receptor: ctx.receptor, template: ctx.mapping.pattern });

    for (const name of KAVENEGAR_TOKEN_NAMES) {
      const raw = ctx.tokens[name];
      const value = raw === undefined ? "" : sanitizeKavenegarToken(name, raw);

      if (value.length > MAX_TOKEN_LENGTH) throw new SmsError("INVALID_TOKENS", { provider: "kavenegar", token: name });
      if (value !== "") body.set(name, value);
    }

    const response = await ctx.fetch(KAVENEGAR_LOOKUP_URL(ctx.credentials.apiKey), {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded", Accept: "application/json" },
      body: body.toString(),
      signal: ctx.signal,
    });
    // A body that is not JSON (proxy error page) falls back to the HTTP status below.
    const data = (await response.json().catch(() => null)) as KavenegarBody | null;
    const status = typeof data?.return?.status === "number" ? data.return.status : response.status;

    // Accepted only when Kavenegar says so itself: a 200 from a proxy or an answer in another shape is not a delivery.
    if (data?.return?.status === 200) {
      const id = entriesOf(data)[0]?.messageid;

      return { status: "sent", ...(id === undefined || id === null ? {} : { messageId: String(id) }), providerData: data };
    }

    const permanent = PERMANENT[status];

    if (permanent !== undefined) return { status: "failed", failureCode: permanent, providerData: data };

    throw new SmsError(ACCOUNT.has(status) ? "PROVIDER_ACCOUNT" : "PROVIDER_ERROR", { provider: "kavenegar", status });
  },
  redact: redactKavenegar,
});
