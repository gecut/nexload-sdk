/**
 * Pure logic behind the admin components: no React, no Payload runtime. Safe in the browser.
 */

export type SavedFilter = { label: string; kind: "status"; status: "failed" | "queued" } | { label: string; kind: "today" };

const ERROR_MESSAGES: Record<string, string> = {
  FORBIDDEN: "Only SMS admins can do this. If your session expired, log in again.",
  SESSION_EXPIRED: "Your session expired. Log in again, then retry.",
  INVALID_TRANSITION: "Only a failed message that is not sensitive (OTP) can be queued again. Reload the page.",
  MESSAGE_NOT_FOUND: "This message no longer exists.",
  NETWORK_ERROR: "The server could not be reached. Check the connection and try again.",
};

/** A readable message for an admin endpoint's error code. */
export function adminErrorMessage(code: string | undefined): string {
  if (code === undefined) return "The action failed for an unexpected reason. Try again or check the server logs.";

  return ERROR_MESSAGES[code] ?? `The action was refused (${code}).`;
}

/** URL of an admin action endpoint: `POST <serverURL><api>/<collection>/<id>/<action>`. */
export function adminActionUrl(routes: { serverURL: string; api: string }, collection: string, id: number | string, action: string): string {
  const base = routes.serverURL.replace(/\/+$/, "");

  return `${base}${routes.api}/${collection}/${encodeURIComponent(String(id))}/${action}`;
}

/** Query string of a saved list filter, relative to the list URL. `now` dates the start of today (local time). */
export function savedFilterHref(filter: SavedFilter, now: number): string {
  if (filter.kind === "status") return `?${new URLSearchParams({ "where[status][equals]": filter.status })}`;

  const startOfDay = new Date(now);

  startOfDay.setHours(0, 0, 0, 0);

  return `?${new URLSearchParams({ "where[createdAt][greater_than_equal]": startOfDay.toISOString() })}`;
}

/** The error code of a refused admin call: `SESSION_EXPIRED` for 401, else the JSON body's `code`. */
export function readErrorCode(status: number, body: unknown): string | undefined {
  if (status === 401) return "SESSION_EXPIRED";
  if (typeof body !== "object" || body === null) return undefined;

  const { code } = body as { code?: unknown };

  return typeof code === "string" ? code : undefined;
}
