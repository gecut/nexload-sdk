# Adapter contract

Source of truth: `packages/payment/src/adapter/types.ts`, `define.ts` and `src/testing/index.ts`. All are exported from `@nexload-sdk/payment` (types, `defineAdapter`, `defineAdapterDescriptor`) and `@nexload-sdk/payment/testing` (`runAdapterContract`).

## Descriptor

```ts
type AdapterDescriptor<C extends z.ZodObject> = {
  type: string;                       // unique; "card-to-card" is reserved
  unit: "IRR" | "IRT";                // provider wire unit
  credentials: C;                     // flat z.object, JSON-Schema representable
  capabilities: { inquiry?: true; eligibility?: true; deliver?: true; cancel?: true; update?: true; testConnection?: true };
  timing: { verifyDeadlineMs: number; reconcileAfterMs: number };
  requiresItems: boolean;             // true for BNPL that needs line items; the engine then cancels a wrong or late payment itself
  forbidsSurcharge?: boolean;         // CMS refuses a positive adjustmentPercent
  callbackAuthority?: "required" | "none"; // default "required"; "none" only for a provider that never sends it
  testCredentials?: (c: z.output<C>) => boolean;
};
```

Refund capability mapping used by the engine: a full provider refund needs `cancel`, a partial one needs `update`.

## Context passed to every call

```ts
type AdapterContext<C> = {
  credentials: z.output<C>;           // opened in memory only
  mode: "sandbox" | "live";
  attempt: { id: string; authority?: string; providerRef?: Record<string, unknown> };
  amount: Money;                      // payable, in the invoice unit; convert yourself
  invoice?: { id: string; ref?: { type: string; id: string } }; // only for `request`
  previous?: { refNumber?: string; failureCode?: string; providerData?: unknown }; // a task that the provider accepted before
  items?: InvoiceItem[];
  customer?: { mobile: string; nationalCode?: string };
  callbackUrl: string;                // <callbackUrl>/<attemptId>
  callback?: ParsedCallback;          // present on verify after a callback
  fetch: typeof fetch;
  signal: AbortSignal;
  logger: Logger;
};
```

`eligibility` runs before an attempt exists: `attempt.id` is `""`.

## Implementation

```ts
type AdapterImplementation<C> = {
  request(ctx): Promise<{ authority: string; redirect: Redirect; providerRef?: Record<string, unknown> }>;
  verify(ctx): Promise<VerifyResult>;
  inquiry?(ctx): Promise<VerifyResult>;
  eligibility?(ctx): Promise<{ eligible: boolean; reason?: string; title?: string; description?: string }>; // title and description: text for the customer
  testConnection?(ctx: { credentials; mode; callbackUrl; fetch; signal; logger }): Promise<{ status: "ok" | "failed" | "unknown"; code?: string; message?: string }>;
  deliver?(ctx & { delivery: { deliveredAt: Date; invoiceNumber: string; products: string[] } }): Promise<TaskResult>;
  cancel?(ctx): Promise<TaskResult>;
  update?(ctx): Promise<TaskResult>;
  parseCallback(request: Request): Promise<{ authority?: string; outcomeHint: "success" | "cancelled" | "failed" | "unknown"; providerRef?: Record<string, unknown> }>;
  redact(raw: unknown): unknown;
};

type Redirect = { method: "GET"; url: string } | { method: "POST"; url: string; fields: Record<string, string> };

type VerifyResult =
  | { status: "paid" | "already-verified"; verifiedAmount: Money; refNumber?; cardMasked?; failureCode?; providerData?; providerRef? }
  | { status: "pending" | "failed" | "cancelled" | "retryable"; verifiedAmount?: Money; refNumber?; cardMasked?; failureCode?; providerData?; providerRef? };

type TaskResult = { status: "succeeded" | "pending" | "failed"; refNumber?; failureCode?; providerData? };
```

Status meaning:

| Result | Engine reaction |
| --- | --- |
| `paid` / `already-verified` | Recorded once (unique `successKey`). A `verifiedAmount` different from payable → `AMOUNT_MISMATCH`, attempt failed, BNPL cancel queued with the verified amount when `requiresItems` is true. |
| `pending` from `inquiry` | Nobody has paid. Asked again later; once the window plus 5 minutes is over, an attempt that nobody returned from becomes `expired`. |
| `pending` from `verify` | Not settled yet; asked again later. |
| `retryable`, a throw or a timeout | Unknown outcome; asked again, with a growing delay after the window. Never ends an attempt. |
| `failed` / `cancelled` | Final for this attempt. A later provider success still settles (late path). |
| Task `pending` | Accepted: polled with `ctx.previous` until the answer is final, at most 6 h apart. No error after it fails the task. |
| Task throw or timeout | Tried again after `2^tries × 30 s`; fails at the fifth try. |
| Task `failed` | Final; `onTaskFailed` fires, admin may retry. |

`cardMasked` must be masked by you (never a full card number). `providerData` passes through `redact` before storage.

`testConnection` runs for an admin, without an attempt, for at most 10 s. `failed` only when the provider refused the credentials; `message` is Persian text for the admin. A throw becomes `unknown` with the `code` of the error.

## The `mock` adapter

`mockDescriptor` (root entry, for CMS) and `mockAdapter({ scenarios })` (`./server/adapters`, for API). Deterministic, scenarios keyed by attempt id: `paid` (default), `failed`, `cancelled`, `pending`, `timeout`, `mismatch`. Use it for host integration tests. It has no `testConnection`.

## Contract suite

```ts
import test from "node:test";
import { runAdapterContract } from "@nexload-sdk/payment/testing";

runAdapterContract(test, {
  adapter: exampleAdapter,
  credentials: { merchant: "m-1" },
  fixtures: [
    {
      name: "verify paid",
      call: "verify",                       // "request" | "verify" | "inquiry" | "parseCallback"
      ctx: { attempt: { id: "a1", authority: "A-1" } },
      http: [{ method: "POST", url: "https://gateway.example/verify", response: { status: 200, body: { code: 100 } } }],
      expect: { status: "paid" },            // dotted paths allowed
    },
    {
      name: "verify maps bad merchant",
      call: "verify",
      ctx: { attempt: { id: "a2", authority: "A-2" } },
      http: [{ method: "POST", url: "https://gateway.example/verify", response: { status: 200, body: { code: -9 } } }],
      expectError: { code: "INVALID_CREDENTIALS" },
    },
  ],
});
```

`expect` and `expectError` are mutually exclusive. `parseCallback` fixtures take `request: { url, method?, headers?, body? }`. `expectError` matches the `code` of any `Error`, so a code of the provider can be asserted.

Besides the fixtures, the suite checks:

- the descriptor, and that the fixture credentials parse;
- that `redact` leaves no credential value in a string or a key, also not one with line breaks or in a raw JSON body;
- that each field of a `verify` or `inquiry` answer has the type of `VerifyResult`: a reference number is text, and an absent field is left out, not `null`.
