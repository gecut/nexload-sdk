import { adminErrorMessage, readErrorCode, readErrorReason } from "./helpers.js";

/**
 * Sends one admin action. After a success the action stays pending, because the page is about to reload and a second
 * click before that would send it again. After a failure it shows a message and is available again.
 */
export async function runAdminAction(options: {
  send: () => Promise<{ ok: boolean; status: number; json: () => Promise<unknown> }>;
  setPending: (pending: boolean) => void;
  /** Shows the result and reloads the page. */
  succeed: () => void;
  fail: (message: string) => void;
}): Promise<void> {
  const { send, setPending, succeed, fail } = options;
  const giveBack = (code: string | undefined, reason?: string): void => {
    fail(adminErrorMessage(code, reason));
    setPending(false);
  };

  setPending(true);

  let response: Awaited<ReturnType<typeof send>>;

  try {
    response = await send();
  } catch {
    // fetch rejects only when the request never completed. The server logs every answered call.
    giveBack("NETWORK_ERROR");

    return;
  }

  if (!response.ok) {
    // A non-JSON error page has no code; it is shown as an unexpected failure.
    const payload: unknown = await response.json().catch(() => undefined);

    giveBack(readErrorCode(response.status, payload), readErrorReason(payload));

    return;
  }

  try {
    succeed();
  } catch {
    // The server did the work, so the message must not say that the action failed.
    giveBack("RELOAD_FAILED");
  }
}
