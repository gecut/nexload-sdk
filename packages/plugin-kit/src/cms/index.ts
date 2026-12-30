import type { Endpoint, PayloadRequest } from "payload";

import type { Logger } from "@nexload-sdk/logger";

const BEARER_PREFIX = "Bearer ";

const encoder = new TextEncoder();

async function sha256(value: string): Promise<Uint8Array> {
  return new Uint8Array(await crypto.subtle.digest("SHA-256", encoder.encode(value)));
}

/**
 * Compares two strings in time independent of where they differ. Both sides are hashed first,
 * so the comparison also hides the expected length.
 */
export async function constantTimeEqual(a: string, b: string): Promise<boolean> {
  const [left, right] = await Promise.all([sha256(a), sha256(b)]);
  let diff = 0;

  for (let i = 0; i < left.length; i++) diff |= (left[i] ?? 0) ^ (right[i] ?? 0);

  return diff === 0;
}

/** True when the request carries `Authorization: Bearer <serviceToken>`. */
export async function hasServiceToken(req: PayloadRequest, serviceToken: string): Promise<boolean> {
  const header = req.headers.get("authorization");

  if (header === null || !header.startsWith(BEARER_PREFIX)) return false;

  return constantTimeEqual(header.slice(BEARER_PREFIX.length).trim(), serviceToken);
}

/** Whether two ISO strings name the same instant, whatever their format. A missing first value never matches. */
export function sameInstant(a: string | null | undefined, b: string): boolean {
  return typeof a === "string" && Date.parse(a) === Date.parse(b);
}

export function json(status: number, body: unknown): Response {
  return Response.json(body, { status, headers: { "Cache-Control": "no-store" } });
}

/** HTTP status for a refused admin action: the package's table, else 409. */
export function refusalStatus(code: string, statuses: Readonly<Record<string, number>>): number {
  return (Object.hasOwn(statuses, code) ? statuses[code] : undefined) ?? 409;
}

export type ActionScope = {
  /** Last path segment: `POST /:id/<action>`. */
  action: string;
  /** Event name stem: logs `<stem>_forbidden` and `<stem>_refused`, for example `sms.message.retry`. */
  event: string;
  /** Log field the route id goes in, for example `messageId`. */
  idField: string;
  /** Short subject for log messages, for example `SMS retry`. */
  label: string;
};

export type AdminActionOptions = {
  isAdmin: (req: PayloadRequest) => boolean;
  logger: Logger;
  /** Whether an error is the package's own (`isSmsError`): an expected refusal, not a crash. */
  isRefusal: (error: unknown) => error is Error & { code: string };
  /** The package's HTTP statuses per refusal code; others answer 409. */
  statuses: Readonly<Record<string, number>>;
  /** Who may act, for the forbidden log line: "an SMS admin" logs "... caller is not an SMS admin". */
  role: string;
};

/**
 * Wraps an admin action: admin check, then the action; the package's own error becomes a 4xx with its
 * code. Anything else propagates to Payload, which logs it and answers 500.
 */
export function adminAction(scope: ActionScope, options: AdminActionOptions, run: (req: PayloadRequest, id: string) => Promise<Response>): Endpoint {
  const log = options.logger;
  const { action, event, idField, label } = scope;

  return {
    path: `/:id/${action}`,
    method: "post",
    handler: async (req) => {
      const id = String(req.routeParams?.id ?? "");

      if (!options.isAdmin(req)) {
        log.warn({ event: `${event}_forbidden`, action, [idField]: id }, `${label} refused: caller is not ${options.role}`);

        return json(403, { code: "FORBIDDEN" });
      }

      try {
        return await run(req, id);
      } catch (error) {
        // Handled here: an expected refusal is the admin's answer.
        if (!options.isRefusal(error)) throw error;
        log.warn({ event: `${event}_refused`, action, [idField]: id, code: error.code }, `${label} refused`);

        return json(refusalStatus(error.code, options.statuses), { code: error.code });
      }
    },
  };
}
