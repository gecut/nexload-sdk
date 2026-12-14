import { Button, toast, useConfig, useDocumentInfo } from "@payloadcms/ui";
import { useState } from "react";

import { adminActionUrl, adminErrorMessage, readErrorCode } from "./helpers.js";

const MESSAGES = "sms-messages";

/**
 * Posts to an admin action endpoint of the open document with the admin's session cookie. On
 * success it shows `done` and reloads the page so the form shows the new state; a refusal shows the
 * endpoint's error code as a readable message.
 */
function useAdminAction(collection: string) {
  const { config } = useConfig();
  const { id } = useDocumentInfo();
  const [pending, setPending] = useState(false);

  const run = async (action: string, done: string, body: unknown = {}): Promise<void> => {
    if (id === undefined) return;
    setPending(true);

    try {
      const response = await fetch(adminActionUrl({ serverURL: config.serverURL, api: config.routes.api }, collection, id, action), {
        method: "POST",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });

      if (response.ok) {
        toast.success(done);
        window.location.reload();

        return;
      }

      // A non-JSON error page has no code; it is shown as an unexpected failure.
      const payload: unknown = await response.json().catch(() => undefined);

      toast.error(adminErrorMessage(readErrorCode(response.status, payload)));
    } catch {
      // fetch rejects only when the request never completed. The server logs every answered call.
      toast.error(adminErrorMessage("NETWORK_ERROR"));
    } finally {
      setPending(false);
    }
  };

  return { pending, run };
}

/** Queue a failed message again. */
export function MessageRetryAction() {
  const { pending, run } = useAdminAction(MESSAGES);

  const retry = () => {
    if (window.confirm("Queue this SMS again? The worker sends it on its next pass.")) void run("retry", "SMS queued again.");
  };

  return (
    <div className="field-type sms-message-retry">
      <Button buttonStyle="primary" size="small" disabled={pending} onClick={retry}>
        Retry message
      </Button>
    </div>
  );
}
