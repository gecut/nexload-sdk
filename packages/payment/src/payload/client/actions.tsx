import { Button, toast, useConfig, useDocumentInfo, useFormFields } from "@payloadcms/ui";
import { useState } from "react";

import { adminActionUrl, adminErrorMessage, buildRefundBody, newIdempotencyKey, readInvoiceItems, type RefundForm } from "./helpers.js";
import { runAdminAction } from "./run-action.js";

const ATTEMPTS = "payment-attempts";
const INVOICES = "payment-invoices";
const TASKS = "payment-tasks";

/**
 * Posts to an admin action endpoint of the open document with the admin's session cookie. On
 * success it shows `done` and reloads the page so the form shows the new state; a refusal shows the
 * endpoint's error code as a readable message. The action stays pending until the page has reloaded.
 */
function useAdminAction(collection: string) {
  const { config } = useConfig();
  const { id } = useDocumentInfo();
  const [pending, setPending] = useState(false);

  const run = async (action: string, done: string, body: unknown = {}): Promise<void> => {
    if (id === undefined) return;

    await runAdminAction({
      send: () =>
        fetch(adminActionUrl({ serverURL: config.serverURL, api: config.routes.api }, collection, id, action), {
          method: "POST",
          credentials: "include",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(body),
        }),
      setPending,
      succeed: () => {
        toast.success(done);
        window.location.reload();
      },
      fail: (message) => toast.error(message),
    });
  };

  return { pending, run };
}

/** Approve or reject a card-to-card submission waiting for review. */
export function CardReviewActions() {
  const { pending, run } = useAdminAction(ATTEMPTS);
  const [rejecting, setRejecting] = useState(false);
  const [reason, setReason] = useState("");

  const approve = () => {
    if (window.confirm("Approve this card-to-card payment? The invoice will be marked paid.")) {
      void run("approve", "Payment approved.");
    }
  };

  const reject = () => {
    const trimmed = reason.trim();

    if (trimmed.length === 0) {
      toast.error(adminErrorMessage("INVALID_REASON"));

      return;
    }
    void run("reject", "Payment rejected.", { reason: trimmed });
  };

  return (
    <div className="field-type payment-review-actions">
      <div className="field-label">Card-to-card review</div>
      <p>Check the tracking code, the payer card and the receipt against the bank statement before you approve.</p>
      {rejecting ? (
        <div>
          <label className="field-label" htmlFor="payment-reject-reason">
            Reject reason
          </label>
          <textarea id="payment-reject-reason" maxLength={1000} rows={3} value={reason} onChange={(event) => setReason(event.target.value)} />
          <Button buttonStyle="primary" size="small" disabled={pending} onClick={reject}>
            Confirm reject
          </Button>{" "}
          <Button buttonStyle="secondary" size="small" disabled={pending} onClick={() => setRejecting(false)}>
            Cancel
          </Button>
        </div>
      ) : (
        <div>
          <Button buttonStyle="primary" size="small" disabled={pending} onClick={approve}>
            Approve
          </Button>{" "}
          <Button buttonStyle="secondary" size="small" disabled={pending} onClick={() => setRejecting(true)}>
            Reject
          </Button>
        </div>
      )}
    </div>
  );
}

type Unit = RefundForm["unit"];

const asUnit = (value: unknown): Unit => (value === "IRR" ? "IRR" : "IRT");

const formatMoney = (amount: unknown, unit: unknown) => (typeof amount === "number" ? `${amount.toLocaleString()} ${String(unit ?? "")}` : "-");

/** Record a manual refund or queue a provider refund for a paid invoice. */
export function RefundAction() {
  const { pending, run } = useAdminAction(INVOICES);
  const fields = useFormFields(([formFields]) => formFields);
  const items = readInvoiceItems(fields);
  const [open, setOpen] = useState(false);
  const [form, setForm] = useState<RefundForm>({ amount: "", unit: asUnit(fields["amount.unit"]?.value), reason: "", mode: "manual", items: {} });
  // Kept until the page reloads, also when the form is closed or changed: after a lost answer the first request may be on
  // record, and the same key is what keeps a corrected form from making a second refund.
  const [idempotencyKey, setIdempotencyKey] = useState<string>();
  const openForm = () => {
    setIdempotencyKey((current) => current ?? newIdempotencyKey());
    setOpen(true);
  };
  const update = (patch: Partial<RefundForm>) => setForm((current) => ({ ...current, ...patch }));

  const submit = () => {
    const built = buildRefundBody(form, idempotencyKey);

    if ("error" in built) {
      toast.error(adminErrorMessage(built.error));

      return;
    }
    if (window.confirm(`Refund ${built.body.baseAmount.amount.toLocaleString()} ${built.body.baseAmount.unit} (${built.body.mode})?`)) {
      void run("refund", built.body.mode === "manual" ? "Refund recorded." : "The provider refund is on record. Its status shows whether the provider has done it.", built.body);
    }
  };

  if (!open) {
    return (
      <div className="field-type payment-refund-action">
        <Button buttonStyle="secondary" size="small" onClick={openForm}>
          Refund
        </Button>
      </div>
    );
  }

  return (
    <div className="field-type payment-refund-action">
      <div className="field-label">Refund</div>
      <p>
        Paid {formatMoney(fields["paidAmount.amount"]?.value, fields["paidAmount.unit"]?.value)}, refunded{" "}
        {formatMoney(fields["refundedAmount.amount"]?.value, fields["refundedAmount.unit"]?.value)}. Enter the base amount, before the method
        adjustment; its share of the adjustment is added.
      </p>
      <label className="field-label" htmlFor="payment-refund-amount">
        Base amount
      </label>
      <input id="payment-refund-amount" inputMode="numeric" value={form.amount} onChange={(event) => update({ amount: event.target.value })} />
      <select aria-label="Unit" value={form.unit} onChange={(event) => update({ unit: asUnit(event.target.value) })}>
        <option value="IRT">IRT</option>
        <option value="IRR">IRR</option>
      </select>
      <label className="field-label" htmlFor="payment-refund-mode">
        Mode
      </label>
      <select id="payment-refund-mode" value={form.mode} onChange={(event) => update({ mode: event.target.value === "provider" ? "provider" : "manual" })}>
        <option value="manual">Manual (money already moved outside the system)</option>
        <option value="provider">Provider (cancel or update through the gateway)</option>
      </select>
      {items.length > 0 ? (
        <fieldset>
          <legend>Refunded quantity per item (needed for a partial provider refund)</legend>
          {items.map((item) => (
            <div key={item.id}>
              <label htmlFor={`payment-refund-item-${item.id}`}>
                {item.title} (of {item.quantity})
              </label>{" "}
              <input
                id={`payment-refund-item-${item.id}`}
                inputMode="numeric"
                value={form.items[item.id] ?? ""}
                onChange={(event) => update({ items: { ...form.items, [item.id]: event.target.value } })}
              />
            </div>
          ))}
        </fieldset>
      ) : null}
      <label className="field-label" htmlFor="payment-refund-reason">
        Reason
      </label>
      <textarea id="payment-refund-reason" maxLength={1000} rows={3} value={form.reason} onChange={(event) => update({ reason: event.target.value })} />
      <div>
        <Button buttonStyle="primary" size="small" disabled={pending} onClick={submit}>
          Submit refund
        </Button>{" "}
        <Button buttonStyle="secondary" size="small" disabled={pending} onClick={() => setOpen(false)}>
          Cancel
        </Button>
      </div>
    </div>
  );
}

/** Queue a task that failed for good again. */
export function TaskRetryAction() {
  const { pending, run } = useAdminAction(TASKS);

  const retry = () => {
    if (window.confirm("Queue this task again? The worker will retry it from the start.")) void run("retry", "Task queued again.");
  };

  return (
    <div className="field-type payment-task-retry">
      <Button buttonStyle="primary" size="small" disabled={pending} onClick={retry}>
        Retry task
      </Button>
    </div>
  );
}
