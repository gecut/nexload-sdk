---
name: payment-adapter
description: "Use when writing or testing a gateway adapter for @nexload-sdk/payment: defineAdapterDescriptor/defineAdapter, credentials schemas, capabilities, verify statuses and verifiedAmount, IRR/IRT conversion, provider tasks, the mock adapter, or runAdapterContract fixtures. Not for the plugin (payment-cms) or API routes (payment-api)."
metadata:
  package: "@nexload-sdk/payment"
  audience: consumer
---

# Payment Adapter

## Purpose

Translate one provider's HTTP API into the engine's adapter contract, so the engine can start, verify, reconcile and refund without knowing the provider. The engine owns state, money rules and retries; the adapter only speaks the provider's wire format.

## Two modules, always

```
example-descriptor.ts   defineAdapterDescriptor({ type, unit, credentials, capabilities, timing, requiresItems })
                        no network code; imported by CMS (methodTypes) AND API
example-adapter.ts      defineAdapter(exampleDescriptor, { request, verify, inquiry?, parseCallback, redact, ... })
                        imported by API only (createPaymentServer adapters)
```

CMS imports the descriptor to build the admin form and validate credentials. Importing the implementation into CMS pulls provider network code into a service that must make no outbound calls.

## Decision flow

```
1. Descriptor  type (unique, not "card-to-card"), unit = provider wire unit ("IRR" | "IRT"),
               credentials = flat z.object of primitives/enums, capabilities, timing, requiresItems
2. request     call provider → { authority, redirect: GET {url} | POST {url, fields}, providerRef? }
3. parseCallback(request) → { authority?, outcomeHint, providerRef? }   (GET and POST bodies)
4. verify      → paid / already-verified (with verifiedAmount) | pending | failed | cancelled | retryable
5. inquiry?    same shape as verify, read-only status check; set capabilities.inquiry
6. tasks?      deliver / cancel / update → TaskResult; set the matching capability
7. redact      strip credentials and personal data from raw provider payloads
8. Test        runAdapterContract with recorded fixtures, including expectError cases
```

## Rules that fix the usual mistakes

| Mistake | Do this instead |
|---|---|
| Converting IRT/IRR outside the adapter | `ctx.amount` is `Money`. Convert to the wire unit (`convertMoney`) only when building the request; return `verifiedAmount` as `Money`. |
| `{ status: "already-verified" }` without an amount | `paid` and `already-verified` must carry `verifiedAmount`. The type requires it; without it API records `retryable`, never paid. |
| Mapping a provider's "not paid yet" to `failed` | `failed` is final. Nobody has paid yet → `pending`; transient provider error → `retryable` or throw. |
| `pending` from `inquiry` while the provider holds money | `pending` means that nobody has paid, and past the window it ends an attempt that nobody returned from. Held, unsettled or unclear → `retryable`. |
| Throwing on a provider "declined" answer | Return the status (`failed` / `cancelled`) with `failureCode`. Throw only for transient trouble (network, 5xx, timeout); the engine retries. |
| `parseCallback` that drops the authority | Return `authority` whenever the provider sends one, and throw when it should be there and is not. Without it nothing is verified and the browser gets `pending`. Only for a provider that never sends it: `callbackAuthority: "none"` on the descriptor. |
| `null`, or a number, in an optional field of an answer | Leave the field out, and make a reference number text. Another type is left out of the record and logged as `payment.provider.result_invalid`. |
| Reading `ctx.invoice` in `verify` or a task | Only `request` gets it. Keep what you need later in `providerRef`. |
| Trusting the callback's success flag | `outcomeHint` is only a hint. Payment is confirmed only by `verify`/`inquiry`. |
| Ignoring `ctx.signal` / using global `fetch` | Use `ctx.fetch` and pass `ctx.signal`; the engine enforces deadlines with them. |
| Non-idempotent task calls | `cancel`, `update` and `deliver` may run twice (a lost report re-runs the task). Use the provider's idempotency key or check state first. After a `pending`, `ctx.previous` holds that answer: ask about that work instead of sending it again. |
| Capability flag without the method (or the reverse) | `defineAdapter` throws. Flag exactly what you implement. |
| Credentials schema with `.refine`, transforms, nesting or nullable fields | The admin panel converts the schema with `z.toJSONSchema`; anything not representable makes the plugin config build throw. Keep it flat. |
| Putting PII in `providerRef` | `providerRef` is stored on the attempt, readable by the invoice owner. Keep provider ids only. |
| Putting secrets or PII in error messages | Adapter errors are logged as `name` and `code` only. Put an operator-useful upper-case `code` on the error. |
| `settle` capability | Not supported in this version; settle inside `verify` if the provider needs it. |

## Timing

`timing.verifyDeadlineMs` is how long after redirect the provider still accepts verify. `timing.reconcileAfterMs` is how long a stuck attempt waits before the worker asks the provider; the worker interval is the smallest `reconcileAfterMs` among adapters, at least 30 s. The window counts from the last time the customer got the redirect. 5 minutes after it, an attempt that nobody returned from ends, so set the deadline from the provider's documentation, not a guess.

## Reference routing

- [Adapter contract](references/adapter-contract.md): every type, the context object, the mock adapter and fixture format.

## Verification

`runAdapterContract(test, { adapter, credentials, fixtures })` passes with fixtures recorded from the provider's documented examples, covering: request (GET or POST redirect), verify paid, verify already-verified, verify failed, a provider error mapped through `expectError`, and parseCallback for GET and POST. The suite also checks that `redact` leaks no credential value, that successes carry `verifiedAmount`, and that each field of an answer has its type.
