# @nexload-sdk/payment

Payment engine for Payload CMS projects. Source of truth: `packages/payment/src/`. Usage and options: [`packages/payment/README.md`](../../packages/payment/README.md). Design: [`docs/superpowers/specs/2026-12-12-payment-engine-design.md`](../superpowers/specs/2026-12-12-payment-engine-design.md).

## Problem and ownership

| Owns | Does not own |
| --- | --- |
| Invoices, attempts, verifications, refunds, tasks and events as Payload collections (`payment-*`). | Orders, carts, fulfilment. The host reacts to events and calls `createInvoice` / `markDelivered`. |
| Provider calls through adapters, on the API side only. | Real gateway adapters. Only `mock` ships; each gateway is a follow-up with the contract suite as its gate. |
| Sealed provider credentials, through `@nexload-sdk/seal` (purpose `nexload:payment`). | Key storage. The host keeps the private key in API env. |
| Card-to-card review in the admin panel. | Receipt upload route. The host uploads to its own collection. |

## Boundaries

```text
browser --> API (createPaymentServer) --paymentContract + service token--> CMS (paymentPlugin) --> SQL
                  |                                                          |
                  +--> provider (adapter, outbound only here)                +--> events --> host handlers
```

- CMS makes no outbound network calls. API reaches CMS only through `paymentContract` operations mounted under `/api/operations`.
- Entry points: `.` (contract, adapter helpers, core, `PAYMENT_SEAL_PURPOSE`), `./payload`, `./payload/client` (admin components), `./server`, `./server/adapters`, `./testing`. `.`, `./server`, `./server/adapters` and `./testing` never import `payload`; `./payload` never imports `./server`.
- Money is `Money` from `@nexload-sdk/persian` everywhere. Unit conversion happens only inside an adapter.
- Status transitions come from the private `@nexload-sdk/payload-db`, and the worker loop, deadline, credentials opening and admin-endpoint wrapper from the private `@nexload-sdk/plugin-kit`. Both are bundled into `dist`; no public `.d.ts` or built file names them.
- SQL database adapters only. MongoDB is unsupported because state changes are conditional UPDATEs.

## Invariants

- Every CMS state change is an optimistic conditional update. A unique `successKey` on verifications guarantees one success per attempt; a concurrent callback and reconciler leave one verification and one `onInvoicePaid`.
- `startAttempt` refuses `PRICE_CHANGED` when the payable amount moved after listing, and `IDEMPOTENCY_CONFLICT` when a key is reused for another method.
- A callback whose parsed `authority` differs from the stored one changes no state and redirects with `status=error`.
- A provider success must carry `verifiedAmount`. Without it the answer is retryable, never a mismatch. `AMOUNT_MISMATCH` compares after unit conversion.
- A wrong-amount success for an attempt that already ended (failed, cancelled, expired) still writes a failed verification row and, for a BNPL type, queues one `cancel` for the amount the provider holds. The attempt keeps its status.
- `submitCardToCard` and `withdrawCardToCard` answer `NOT_OWNER` for a missing attempt, the same as for another owner's, so ids cannot be probed.
- A callback whose adapter `parseCallback` throws redirects with `status=error`; only the error name and code are logged.
- Events are at-least-once. A failing handler never rolls back payment state.
- Credentials are sealed to the API public key with `@nexload-sdk/seal` (JWE, purpose `nexload:payment`). CMS stores the token only; the admin panel seals in the browser, the Local API path seals server-side. API opens through `createOpener`; a seal failure surfaces as `SEAL_KEY_UNKNOWN` or `SEAL_INVALID`, never with the seal error attached.

## Jobs and worker

- Host schedules the Payload tasks `payment-redispatch-events` and `payment-card-review-overdue`.
- API runs one `worker()` per deployment and calls `start()` (nothing is scheduled before it; `tick()` runs one pass for cron-style hosts): reconcile pass (`redirected` and `verifying` attempts) plus provider task pass. Task retries back off `2^tries x 30 s` through the task row's `runAfter` (set by `reportTask`, honoured by `claimTasks`), max 5 tries, lease 120 s. `stop()` starts no new provider call in a running pass; tasks it had claimed run again once their lease ends.
- For an adapter without `inquiry`, a not-paid `verify` answer inside the verify window (counted from the attempt's `createdAt`) is retryable; past the window it fails the attempt.
- Concurrent `start` calls with one key return the redirect stored by the first attach; the losing provider request is left unused. Admin retry of a `deliver` task whose delivery already moved on is `INVALID_TRANSITION`.
- A late or wrong-amount success on a non-BNPL gateway is not undone by the engine: the host refunds it outside the system, with `onInvoicePaidLate` as the hook. Provider refunds run as `cancel` (full) or `update` (partial) tasks; there is no `refund` task or adapter method.
- Gateway `created` attempts expire after `attemptTtlMs`. Card-to-card attempts never expire by TTL; they end by submit, withdraw, review or invoice cancel.
- Attempts the reconciler cannot serve (method deleted, no API adapter) are touched and logged at error (`payment.attempt.method_missing`, `payment.attempt.adapter_missing`), so they never block newer ones.

## Change checklist

- New adapter: `defineAdapterDescriptor` + `defineAdapter`, pass `runAdapterContract` with recorded fixtures. Descriptor goes to CMS `methodTypes`, implementation to API `adapters`.
- New contract operation: add to `src/contract`, handler in `src/payload/operations`, call from `src/server`. Datetimes use `z.iso.datetime()` (UTC `Z`).
- Migrations on Postgres hosts: first install needs one for every `payment-*` collection (all are new), and each new stored field needs another. With receipts: hidden `paymentOwner` on the receipt collection and a unique `receipt` on attempts.
- `providerRef` is readable by the invoice owner (owners read attempts): never store personal data in it.
- Peer floor: `zod >=4.6.0`. The full ranges are in the README.

## Verification

```bash
pnpm exec turbo run build lint test test:integration --filter=@nexload-sdk/payment
PAYMENT_POSTGRES_URL=postgres://… pnpm exec turbo run test:postgres --filter=@nexload-sdk/payment
```

`test:postgres` runs the files of `test:integration` on Postgres and fails without the variable. Each boot uses a schema of its own.
