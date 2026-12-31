# @nexload-sdk/payment

Payment engine for Payload CMS projects. Source of truth: `packages/payment/src/`. Usage and options: [`packages/payment/README.md`](../../packages/payment/README.md). Design: [`docs/superpowers/specs/2026-12-12-payment-engine-design.md`](../superpowers/specs/2026-12-12-payment-engine-design.md), changed by [the next major](../superpowers/specs/2026-12-30-next-major-design.md).

## Problem and ownership

| Owns | Does not own |
| --- | --- |
| Invoices, attempts, verifications, refunds, tasks and events as Payload collections (`payment-*`). | Orders, carts, fulfilment. The host reacts to events and calls `createInvoice` / `markDelivered`. |
| Provider calls through adapters, on the API side only: `zibal`, `snapppay` and `mock` ship. | Adapters for other gateways. What is known about them, and what the engine lacks for each, is in [the research index](../research/payment-gateways/README.md). |
| Sealed provider credentials, through `@nexload-sdk/seal` (purpose `nexload:payment`). | Key storage. The host keeps the private key in API env. |
| Card-to-card review in the admin panel. | Receipt upload route. The host uploads to its own collection. |

## Boundaries

```text
browser --> API (createPaymentServer) --paymentContract + service token--> CMS (paymentPlugin) --> SQL
                  |                                                          |
                  +--> provider (adapter, outbound only here)                +--> events --> host handlers
```

- CMS never talks to a provider. Its only outbound request is the connection test, to the project's own API, and only when `connectionTest` is set. API reaches CMS only through `paymentContract` operations mounted under `/operations` of Payload's API route.
- Entry points: `.` (contract, adapter helpers, core, `PAYMENT_SEAL_PURPOSE`), `./payload`, `./payload/client` (admin components), `./server`, `./server/adapters`, `./testing`. `.`, `./server`, `./server/adapters` and `./testing` never import `payload`; `./payload` never imports `./server`.
- Money is `Money` from `@nexload-sdk/persian` everywhere. Unit conversion happens only inside an adapter.
- Status transitions come from the private `@nexload-sdk/payload-db`, and the worker loop, deadline, credentials opening and admin-endpoint wrapper from the private `@nexload-sdk/plugin-kit`. Both are bundled into `dist`; no public `.d.ts` or built file names them.
- SQL database adapters only. MongoDB is unsupported because state changes are conditional UPDATEs. The adapter must have transactions (`transactionOptions: {}` on SQLite): `payload/db/transactions.ts` refuses the init without them, and each `withTransaction` of the engine refuses to run its work without one, for a Payload that was started with `disableOnInit` or `disableDBConnect`.

## Invariants

- An enabled method of a provider type has credentials: a write that enables one without them is refused with 422 and a message for the admin.
- Every CMS state change is an optimistic conditional update. A unique `successKey` on verifications guarantees one success per attempt; a concurrent callback and reconciler leave one verification and one `onInvoicePaid`.
- A move of an attempt that can meet a payment (`verifying`, `paid`, `failed`, `cancelled`, `expired`) is one update of the changed columns (`updateAttempt`), never a claim and a second write of the row. Moves of invoices, refunds and tasks go through `moveRow` for the same reason: a write of the whole row happens only for the hooks of a host, inside the transaction that holds the row.
- A timeout or an error of a provider or of CMS is an unknown outcome, never a failure. Only the provider's own answer, or an abandoned attempt past its window, ends an attempt.
- `startAttempt` refuses `PRICE_CHANGED` when the payable amount moved after listing, and `IDEMPOTENCY_CONFLICT` when a key is reused for another method or amount.
- `failAttempt` ends only a `created` attempt. When two starts with one key race, the loser gets the redirect of the winner.
- A callback whose parsed `authority` differs from the stored one changes no state and redirects with `status=error`. One without an authority changes no state either and answers `pending`, unless the descriptor says `callbackAuthority: "none"`. Attempt ids can be guessed, so an id alone may not move anything.
- What a callback brings (`callbackRef`) is stored by `beginVerify`, before API asks the provider, and goes with `recordVerification` too, for an older CMS.
- A callback whose adapter `parseCallback` throws redirects with `status=error`; only the error name and code are logged.
- A provider success must carry `verifiedAmount`. Without it the answer is retryable, never a mismatch. `AMOUNT_MISMATCH` compares after unit conversion.
- A wrong-amount success for an attempt that already ended (failed, cancelled, expired) is recorded once: a failed verification row, `onAttemptFailed` with both amounts and, for a type with `requiresItems`, one `cancel` for the amount the provider holds. The attempt keeps its status, and the right amount can still pay it.
- `submitCardToCard` and `withdrawCardToCard` answer `NOT_OWNER` for a missing attempt, the same as for another owner's, so ids cannot be probed.
- One provider refund of an invoice runs at a time, because each task carries the new total of the purchase. For the same reason the provider gets no refund after a manual one: nobody knows whether that money left through the provider, so its total is unknown.
- A repeated start sends nobody to pay for an invoice that takes no payment: a `created` and a `redirected` attempt pass the checks of a new start (`assertPaymentPathOpen`).
- A card-to-card claim for an invoice that was paid another way or cancelled is refused and stored nowhere. `payment.card_to_card.submitted_late` (warn, without the tracking code) is all that tells of the money.
- Events are at-least-once. A failing handler never rolls back payment state.
- Credentials are sealed to the API public key with `@nexload-sdk/seal` (JWE, purpose `nexload:payment`). CMS stores the token only; the admin panel seals in the browser, the Local API path seals server-side. API opens through `createOpener`; a seal failure surfaces as `SEAL_KEY_UNKNOWN` or `SEAL_INVALID`, never with the seal error attached.
- Contract changes are additive, because CMS and API are deployed separately. Both sides drop unknown keys, so a new field is optional and the old side ignores it. A new enum value would fail there.

## Reconcile clock

`payload/attempts/clock.ts` decides when the worker may ask about an attempt. The columns are on `payment-attempts`:

| Column | Meaning | Null |
| --- | --- | --- |
| `nextReconcileAt` (indexed) | time of the next question | open attempt: due when `updatedAt` is older than `reconcileAfterMs`; ended attempt: never |
| `redirectedAt` | last time CMS gave out the redirect; the window starts here | the window starts at `expiresAt` |
| `reconcileTries` | questions after the window; doubles the delay up to 6 h | 0 |

- An attempt ends as abandoned only when the provider answered `pending` to `inquiry` (or the adapter has no `inquiry`), it is still `redirected`, and its window plus 5 minutes is over. CMS checks the last two in the update itself, so a callback or a repeated start at the same moment keeps it open.
- `nextReconcileAt` on an ended attempt means that a callback asked about it and no final answer is stored. Each move to an end clears the column.
- `listStuckAttempts` shares its slots between attempts inside and past their window (a fifth for the past ones) and between the types.

## Jobs and worker

- `payment-events.lastError` goes through `failureText`: no stack, no payload and no values of a query, because every payment admin can read it. The text is never empty. All other error columns hold codes. A new column for an error does one of the two.
- The Payload tasks `payment-redispatch-events` and `payment-card-review-overdue` run on the `schedules` of the plugin, or when the host queues them. Without a schedule nothing is added to the config, because Payload adds a global and a column for any.
- API runs one `worker()` per deployment and calls `start()`. A pass runs the reconcile pass (`server/reconcile.ts`) and the task pass (`server/tasks.ts`) side by side, and the task pass once more when the first one stored a result.
- Reconcile: providers side by side, 5 lanes each, 3 timeouts in a row end the questions of that provider for the pass. Only an inquiry is cut off by `stop()`; a `verify` or a task can move money.
- Tasks: `tries` counts failed calls (limit 5, `2^tries x 30 s`), `polls` the answers `pending` (no limit, `2^polls x 30 s`, at most 6 h), `claims` the hand-outs since the last report (limit 20). A task with a stored `pending` was accepted by the provider, so an error after it never fails it: a failed refund would free its amount for another one.
- A lease must fit the call and its report. A task whose report could come after the lease is not started.
- For an adapter without `inquiry`, a not-paid `verify` answer inside the window is retryable; past the window it fails the attempt.
- A late or wrong-amount success on a type without `requiresItems` is not undone by the engine: the host refunds it outside the system. Provider refunds run as `cancel` (full) or `update` (partial) tasks; there is no `refund` task or adapter method.
- Gateway attempts without an authority expire after `attemptTtlMs`. Card-to-card attempts never expire by TTL; they end by submit, withdraw, review or invoice cancel.
- Attempts the reconciler cannot serve (method deleted, no API adapter) get a new time and are logged at error (`payment.attempt.method_missing`, `payment.attempt.adapter_missing`), so they never block newer ones.
- Events: 3 s inline limit per handler, 30 s in the job, backoff from 1 minute to 1 hour in `nextDispatchAt`, no last try. A row without it is due 60 s after its last change.

## Connection test

```text
browser (seals the form) --> CMS POST /payment-methods/test-connection (isAdmin) --service token--> API handleConnectionTest --> adapter.testConnection --> provider
```

- CMS has no private key, so API opens the credentials. Neither side stores or logs them; the log has type, mode, status and code.
- The sealed token comes from the form, or from the stored method when the form has none. Stored credentials are tested only as the type of their method.
- `failed` means that the credentials cannot work. No answer, a fault or a wrong setup is `unknown`: an admin must not replace good credentials because a provider was down.
- The address is in the config of the host and never in the request. Neither request follows a redirect, because it carries the service token or the credentials.
- An older API without the route answers 404, which is `API_ROUTE_MISSING` and not a failure of the credentials.
- `mock` declares no `testConnection`: hosts spread `mockDescriptor` into their own adapters, and a new capability there breaks them.

## Shipped adapters

The facts and their sources are in `docs/research/payment-gateways/2026-12-31/`: `zibal.md`, and appendix B of `bnpl.md` for SnappPay. Both were written from documents and tested against simulated providers only.

| Decision | Reason |
| --- | --- |
| Zibal: a `201`, or any verify answer that is not a full success, is settled by an inquiry | the body of "already verified" is not documented and has no sure amount |
| Zibal: without a callback "not paid" and "refused" are `retryable` for 12 hours | nothing says how long its page works or that unverified money goes back; `pending` would end the attempt after its window |
| Zibal: no `cancel` | the refund API needs a second credential and corporate banking |
| SnappPay: the status decides, never an error code | the current list of codes is not published |
| SnappPay: no verify without a callback that said OK | it is not documented what a verify does to a payment that nobody made |
| SnappPay: the transaction id is random, not the attempt id | SnappPay refuses short numbers and ids that it has seen |
| SnappPay: a cancel or update with an unknown outcome is `pending`, and a refusal after that is `failed` | a counted error would end the refund and free its amount, although the customer may have the money |
| SnappPay: `paymentToken` is in `providerRef`, which the owner can read | it is no personal data and does nothing without the access token of the shop |
| SnappPay: another amount after the settle is `retryable` with an error line, not `AMOUNT_MISMATCH` | the engine would cancel the purchase, and the meaning of that amount is not documented |
| Shared code is in `server/adapters/gateway.ts` | one place for the JSON request, codes and masking; it follows no redirect |

## Change checklist

- New adapter: `defineAdapterDescriptor` + `defineAdapter`, pass `runAdapterContract` with recorded fixtures. Descriptor goes to CMS `methodTypes`, implementation to API `adapters`.
- A capability for an adapter that ships: hosts spread shipped descriptors (`{ ...mockDescriptor, type }`), so a new flag on one is a breaking change.
- New contract operation: add to `src/contract`, handler in `src/payload/operations`, call from `src/server` through `callCms`, which has the deadline. Datetimes use `z.iso.datetime()` (UTC `Z`).
- A new contract field: add it to `test/integration/mixed-versions.test.mjs`, which runs the 0.1.0 schemas on either side.
- Migrations on Postgres hosts: first install needs one for every `payment-*` collection (all are new), and each new stored field needs another. Null in a new column must have a meaning, so that old rows need no data migration. With receipts: hidden `paymentOwner` on the receipt collection and a unique `receipt` on attempts.
- `providerRef` is readable by the invoice owner (owners read attempts): never store personal data in it.
- Peer floor: `zod >=4.6.0`. The full ranges are in the README.

## Verification

```bash
pnpm exec turbo run build lint test test:integration --filter=@nexload-sdk/payment
PAYMENT_POSTGRES_URL=postgres://… pnpm exec turbo run test:postgres --filter=@nexload-sdk/payment
```

`test:postgres` runs the files of `test:integration` on Postgres and fails without the variable. Each boot uses a schema of its own.
