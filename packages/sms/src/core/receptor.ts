import { normalizeIranMobile } from "@nexload-sdk/persian";

/** The receptor as `09XXXXXXXXX`, or `null` when the input is not an Iranian mobile number. Only strings are accepted. */
export function normalizeReceptor(input: unknown): string | null {
  return typeof input === "string" ? normalizeIranMobile(input) : null;
}

/** The only form of a receptor that may appear in logs: `0912***4567`. */
export function maskReceptor(receptor: string): string {
  return receptor.length < 8 ? "***" : `${receptor.slice(0, 4)}***${receptor.slice(-4)}`;
}
