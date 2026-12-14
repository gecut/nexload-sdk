import { stripInvisible, toEnglishDigits } from "@nexload-sdk/persian";

import { defineSmsAdapter } from "../../adapter/define.js";
import { melipayamakDescriptor } from "../../adapter/melipayamak-descriptor.js";
import { SmsError, type SmsErrorCode } from "../../core/errors.js";

/** Melipayamak REST "send by base service number" (shared line, approved body). Verify against its docs before changing. */
export const MELIPAYAMAK_SEND_URL = "https://rest.payamak-panel.com/api/SendSMS/BaseServiceNumber";

/** A recId. Every documented error code is at most 4 characters (`-111`), so 5+ digits is a success. */
const REC_ID = /^\d{5,}$/;

/**
 * Codes that reject this message for good. Every other code (limits, outages) is transient.
 * Source: https://www.melipayamak.com/api/sendbybasenumber2/ and the official SDKs
 * github.com/Melipayamak/melipayamak-php and melipayamak-node, checked 2026-12-14.
 */
const PERMANENT: Readonly<Record<number, SmsErrorCode>> = {
  // A link in the variables.
  [-10]: "INVALID_TOKENS",
  [-5]: "INVALID_TOKENS",
  [-4]: "TEMPLATE_UNKNOWN",
  // More than one number was sent.
  [-2]: "INVALID_RECEPTOR",
  7: "INVALID_TOKENS",
  16: "INVALID_RECEPTOR",
  17: "INVALID_TOKENS",
  18: "INVALID_RECEPTOR",
  // The number is on the telecom blacklist.
  35: "INVALID_RECEPTOR",
};

/**
 * Codes that point at the account (credentials, credit, disabled or restricted service): held until an admin fixes it.
 * Rate limits (19 is the hourly limit) and outages (-6, 6, 11) stay transient.
 * Source: https://www.melipayamak.com/api/sendbybasenumber2/, checked 2026-12-14.
 */
const ACCOUNT = new Set([0, 2, -1, -3, -7, -108, -109, -110, -111, 10, 12]);

// eslint-disable-next-line no-control-regex -- control characters are exactly what is stripped
const CONTROL = /[\u0000-\u001F\u007F]/g;

/** One `text` slot: ASCII digits, no control characters, and no `;` (it separates slots; replaced by the Persian `؛`). */
export function sanitizeMelipayamakToken(value: string): string {
  return stripInvisible(toEnglishDigits(value)).replace(CONTROL, " ").replaceAll(";", "؛").replace(/\s+/g, " ").trim();
}

type MelipayamakBody = { Value?: unknown; RetStatus?: unknown; StrRetStatus?: unknown };

/** The REST answer as `{ Value, ... }`. A bare number is kept as text: a 19-digit recId does not fit a JS number. */
function parseBody(raw: string): MelipayamakBody {
  const text = raw.trim();

  if (/^-?\d+$/.test(text)) return { Value: text };

  try {
    const parsed: unknown = JSON.parse(text);

    return parsed !== null && typeof parsed === "object" ? (parsed as MelipayamakBody) : { Value: parsed };
  } catch {
    // Not JSON: the body is the value itself, possibly quoted.
    return { Value: text.replace(/^"|"$/g, "") };
  }
}

export const melipayamakAdapter = defineSmsAdapter(melipayamakDescriptor, {
  async send(ctx) {
    const text = (ctx.mapping.args ?? ctx.template.tokens).map((name) => sanitizeMelipayamakToken(ctx.tokens[name] ?? "")).join(";");
    const response = await ctx.fetch(MELIPAYAMAK_SEND_URL, {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded", Accept: "application/json" },
      body: new URLSearchParams({ username: ctx.credentials.username, password: ctx.credentials.password, to: ctx.receptor, bodyId: String(ctx.mapping.bodyId), text }).toString(),
      signal: ctx.signal,
    });
    const data = parseBody(await response.text());

    if (!response.ok) throw new SmsError("PROVIDER_ERROR", { provider: "melipayamak", status: response.status });

    const value = String(data.Value ?? "").trim();

    if (REC_ID.test(value)) return { status: "sent", messageId: value, providerData: data };

    const code = Number(value);
    const permanent = Number.isInteger(code) ? PERMANENT[code] : undefined;

    if (permanent !== undefined) return { status: "failed", failureCode: permanent, providerData: data };

    if (Number.isInteger(code) && ACCOUNT.has(code)) throw new SmsError("PROVIDER_ACCOUNT", { provider: "melipayamak", code });

    throw new SmsError("PROVIDER_ERROR", { provider: "melipayamak", ...(Number.isInteger(code) ? { code } : {}) });
  },
  redact: (raw) => {
    if (raw === null || typeof raw !== "object") return null;

    const { Value, RetStatus, StrRetStatus } = raw as MelipayamakBody;

    return { Value, RetStatus, StrRetStatus };
  },
});
