import { Button, useConfig, useDocumentInfo, useFormFields } from "@payloadcms/ui";
import { useState } from "react";

import { collectionActionUrl, connectionTestBody, connectionTestSubject, connectionTestView, type ConnectionTestView } from "./helpers.js";

const METHODS = "payment-methods";

const MARKS = {
  ok: { sign: "✓", color: "var(--theme-success-500)" },
  failed: { sign: "✗", color: "var(--theme-error-500)" },
  unknown: { sign: "?", color: "var(--theme-warning-500)" },
} as const;

/**
 * Asks the provider whether it accepts the credentials of the form, saved or not. The browser sends them sealed, and
 * only API can open them. A result goes away once a value that it belongs to changes, and with each save.
 */
export function ConnectionTestAction() {
  const { config } = useConfig();
  const { id, savedDocumentData } = useDocumentInfo();
  const type = useFormFields(([fields]) => fields.type?.value);
  const mode = useFormFields(([fields]) => fields.mode?.value);
  const credentialsInput = useFormFields(([fields]) => fields.credentialsInput?.value);
  const [pending, setPending] = useState(false);
  const [result, setResult] = useState<{ subject: string; view: ConnectionTestView }>();
  const subject = connectionTestSubject({ type, mode, credentialsInput, savedAt: savedDocumentData?.updatedAt });
  const hasStored = savedDocumentData?.hasCredentials === true && savedDocumentData.type === type;
  const body = connectionTestBody({ id, type, mode, credentialsInput, hasStored });

  const test = async () => {
    let view: ConnectionTestView;

    setPending(true);
    setResult(undefined);
    try {
      const response = await fetch(collectionActionUrl({ serverURL: config.serverURL, api: config.routes.api }, METHODS, "test-connection"), {
        method: "POST",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });

      view = connectionTestView(response.status, await response.json().catch(() => undefined));
    } catch {
      // fetch rejects only when the request never completed. The server logs every answered call.
      view = connectionTestView(undefined, undefined);
    }

    setResult({ subject, view });
    setPending(false);
  };

  const shown = result !== undefined && result.subject === subject ? result.view : undefined;

  return (
    <div className="field-type payment-connection-test">
      <Button buttonStyle="secondary" size="small" disabled={pending || body === undefined} onClick={() => void test()}>
        {pending ? "Testing..." : "Test connection"}
      </Button>
      <div role="status" aria-live="polite">
        {shown ? (
          <p style={{ color: MARKS[shown.status].color }}>
            {MARKS[shown.status].sign} <bdi>{shown.text}</bdi>
          </p>
        ) : null}
      </div>
    </div>
  );
}
