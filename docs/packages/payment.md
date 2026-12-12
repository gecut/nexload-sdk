# @nexload-sdk/payment

Payment engine for Payload CMS projects. Source of truth: `packages/payment/src/`. Usage and options: [`packages/payment/README.md`](../../packages/payment/README.md). Design: [`docs/superpowers/specs/2026-12-12-payment-engine-design.md`](../superpowers/specs/2026-12-12-payment-engine-design.md).

## Problem and ownership

| Owns | Does not own |
| --- | --- |
| Invoices, attempts, verifications, refunds, tasks and events as Payload collections (`payment-*`). | Orders, carts, fulfilment. The host reacts to events and calls `createInvoice` / `markDelivered`. |
| Provider calls through adapters, on the API side only. | Real gateway adapters. Only `mock` ships; each gateway is a follow-up with the contract suite as its gate. |
| Sealed provider credentials. | Key storage. The host keeps the private key in API env. |
| Card-to-card review in the admin panel. | Receipt upload route. The host uploads to its own collection. |

## Boundaries

```text
browser --> API (createPaymentServer) --paymentContract + service token--> CMS (paymentPlugin) --> SQL
                  |                                                          |
                  +--> provider (adapter, outbound only here)                +--> events --> host handlers
```

- CMS makes no outbound network calls. API reaches CMS only through `paymentContract` operations mounted under `/api/operations`.
- Entry points: `.` (contract, adapter helpers, core, seal), `./payload`, `./payload/client` (admin components), `./server`, `./server/adapters`, `./testing`. `.`, `./server`, `./server/adapters` and `./testing` never import `payload`; `./payload` never imports `./server`.
- Money is `Money` from `@nexload-sdk/persian` everywhere. Unit conversion happens only inside an adapter.
- SQL database adapters only. MongoDB is unsupported because state changes are conditional UPDATEs.

## Invariants

- Every CMS state change is an optimistic conditional update. A unique `successKey` on verifications guarantees one success per attempt; a concurrent callback and reconciler leave one verification and one `onInvoicePaid`.
- `startAttempt` refuses `PRICE_CHANGED` when the payable amount moved after listing, and `IDEMPOTENCY_CONFLICT` when a key is reused for another method.
- A callback whose parsed `authority` differs from the stored one changes no state and redirects with `status=error`.
- A provider success must carry `verifiedAmount`. Without it the answer is retryable, never a mismatch. `AMOUNT_MISMATCH` compares after unit conversion.
- Events are at-least-once. A failing handler never rolls back payment state.
- Credentials are sealed to the API public key. CMS stores the blob only; the admin panel seals in the browser, the Local API path seals server-side.

## Jobs and worker

- Host schedules the Payload tasks `payment-redispatch-events` and `payment-card-review-overdue`.
- API runs one `startWorker()` per deployment: reconcile pass plus provider task pass. Task retries back off `2^tries x 30 s`, max 5 tries, lease 120 s.

## Change checklist

- New adapter: `defineAdapterDescriptor` + `defineAdapter`, pass `runAdapterContract` with recorded fixtures. Descriptor goes to CMS `methodTypes`, implementation to API `adapters`.
- New contract operation: add to `src/contract`, handler in `src/payload/operations`, call from `src/server`. Datetimes use `z.iso.datetime()` (UTC `Z`).
- New stored field: needs a migration on Postgres hosts. Recent ones: attempts `submittedAt`, `overdueNotifiedAt`; refunds `baseAmount`, `items`; hidden `paymentOwner` on the receipt collection.
- Peer floor: `zod >=4.2.0` (admin panel uses `z.fromJSONSchema`).

## Verification

```bash
pnpm -C packages/payment build
pnpm -C packages/payment lint
pnpm -C packages/payment test
pnpm -C packages/payment test:integration
```
