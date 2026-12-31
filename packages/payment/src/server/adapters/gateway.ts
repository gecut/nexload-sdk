import type { AdapterContext } from "../../adapter/types.js";

/** What the engine may log of an error is its name and this code, so the code says all that is known. */
const CODE_PATTERN = /^[A-Z][A-Z0-9_]{1,99}$/;

/** A provider call without a usable answer. The engine retries it, except for `request`. */
export class GatewayError extends Error {
  readonly code: string;

  constructor(code: string, options?: { cause?: unknown }) {
    super(code, options);
    this.name = "GatewayError";
    this.code = code;
  }
}

export type Fields = Record<string, unknown>;

export const isFields = (value: unknown): value is Fields => value !== null && typeof value === "object" && !Array.isArray(value);

/** The code of a connection that broke, such as `ECONNREFUSED`. `fetch` keeps it in the cause of its error. */
function connectionCode(error: unknown): string {
  const code = (error as { cause?: { code?: unknown } } | undefined)?.cause?.code;

  return typeof code === "string" && CODE_PATTERN.test(code) ? code : "CONNECTION_FAILED";
}

/** Whether the provider gave no answer at all: nobody knows whether it did the work. */
export class NoAnswerError extends GatewayError {
  constructor(cause: unknown) {
    super(connectionCode(cause), { cause });
  }
}

export type GatewayRequest = {
  method: "GET" | "POST";
  url: string;
  headers?: Record<string, string>;
  /** Sent as JSON. */
  json?: Fields;
  /** Sent as a form. */
  form?: Record<string, string>;
};

/**
 * Sends one request and reads the JSON object of the answer, whatever its HTTP status: providers put their own code
 * there. Throws a `GatewayError` for any other body. An abort passes unchanged, because the engine reads it as a timeout.
 */
export async function requestJson({ fetch, signal }: Pick<AdapterContext, "fetch" | "signal">, request: GatewayRequest): Promise<{ status: number; body: Fields }> {
  const { method, url, headers, json, form } = request;
  const contentType = json ? "application/json" : form ? "application/x-www-form-urlencoded" : undefined;
  const body = json ? JSON.stringify(json) : form ? new URLSearchParams(form).toString() : undefined;
  let status: number;
  let text: string;

  try {
    const response = await fetch(url, {
      method,
      headers: { Accept: "application/json", ...(contentType ? { "Content-Type": contentType } : {}), ...headers },
      ...(body === undefined ? {} : { body }),
      // The body holds credentials, so it goes to no other address than this one.
      redirect: "manual",
      signal,
    });

    ({ status } = response);
    text = await response.text();
  } catch (error) {
    signal.throwIfAborted();
    throw new NoAnswerError(error);
  }

  let parsed: unknown;

  try {
    parsed = JSON.parse(text);
  } catch {
    // Handled below: an error page of a proxy is no JSON. Its text is not kept, because it can quote the request.
  }

  if (isFields(parsed)) return { status, body: parsed };

  throw new GatewayError(status >= 200 && status < 300 ? "UNREADABLE_ANSWER" : `HTTP_${status}`);
}

/** The simple values of `raw` under `keys`: what an adapter keeps of an answer. */
export function pick(raw: unknown, keys: readonly string[]): Fields {
  if (!isFields(raw)) return {};

  return Object.fromEntries(Object.entries(raw).filter(([key, value]) => keys.includes(key) && ["string", "number", "boolean"].includes(typeof value)));
}

/** A provider's reference as text. A number beyond the safe integers has lost digits, so it counts as missing. */
export function referenceText(value: unknown): string | undefined {
  if (typeof value === "string") return value.trim() || undefined;

  return Number.isSafeInteger(value) ? String(value) : undefined;
}

/** A card number as `603799****1234`. One that the provider did not mask is masked here. */
export function maskedCard(value: unknown): string | undefined {
  if (typeof value !== "string") return undefined;

  const card = value.replaceAll(/[\s-]/g, "");

  if (!/^[\dxX*]{4,30}$/.test(card)) return undefined;

  return /\d{11}/.test(card) ? `${card.slice(0, 6)}****${card.slice(-4)}` : card;
}

/** Milliseconds since the `requestedAt` that `request` left in `providerRef`. 0 without one, so that no rule about old payments applies. */
export function ageOf({ attempt }: Pick<AdapterContext, "attempt">): number {
  const requestedAt = Date.parse(String(attempt.providerRef?.requestedAt));

  return Number.isNaN(requestedAt) ? 0 : Date.now() - requestedAt;
}
