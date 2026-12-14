---
name: sms-adapter
description: "Use when writing or testing a provider adapter for @nexload-sdk/sms: defineSmsAdapterDescriptor and defineSmsAdapter, credentials and mapping schemas, SendResult (failed vs thrown), redact, token sanitizing, the mock adapter, or runSmsAdapterContract fixtures. Not for the plugin (sms-cms) or the server (sms-api)."
metadata:
  package: "@nexload-sdk/sms"
  audience: consumer
---

# SMS Adapter

## Purpose

Translate one SMS provider's HTTP API into the adapter contract, so the package can queue, retry and log without knowing the provider. The package owns state and retries; the adapter only speaks the provider's wire format.

## Two modules, always

```
example-descriptor.ts   defineSmsAdapterDescriptor({ type, credentials, mapping, checkTemplate? })
                        no network code; imported by CMS (providerTypes, templates) AND API
example-adapter.ts      defineSmsAdapter(exampleDescriptor, { send, redact })
                        imported by API only (createSmsServer adapters)
```

CMS imports the descriptor to build the admin form and check template mappings. Importing the implementation into CMS pulls provider network code into a service that must make no outbound calls.

## Decision flow

```
1. Descriptor  type (kebab-case, unique), credentials = flat z.object of primitives, mapping = zod schema of one
               template's entry (for example { pattern } or { bodyId }), checkTemplate for token-name rules
2. send        call the provider with ctx.fetch and ctx.signal -> { status: "sent", messageId? } or
               { status: "failed", failureCode }; throw for anything transient
3. redact      keep status fields and ids only; never the receptor, the text or a credential
4. Sanitize    clean each token for the provider (digits, zero-width characters, spaces)
5. Test        runSmsAdapterContract with recorded fixtures, including expectError cases
```

## Rules that fix the usual mistakes

| Mistake | Do this instead |
|---|---|
| Returning `failed` for no credit or an outage | `failed` is permanent. Throw `SmsError("PROVIDER_ACCOUNT")` for no credit, a wrong key or username (held without spending tries) and any other error for outages and rate limits (retried up to `maxTries`). |
| Throwing for an invalid number or an unknown template | Return `{ status: "failed", failureCode: "INVALID_RECEPTOR" }` (or `TEMPLATE_UNKNOWN`, `INVALID_TOKENS`). |
| Global `fetch` or ignoring `ctx.signal` | Use `ctx.fetch` and pass `ctx.signal`; the server enforces the deadline with it. |
| Putting the API key in a URL you log | Never log the request URL or body. Adapter errors are logged by name and code only. |
| `redact` that returns the raw answer | Raw answers hold the receptor and the message text (the OTP). Return status fields and ids. |
| Dropping an absent optional token | `ctx.tokens` holds every template token; an absent optional one is `""`. Position-based providers need the empty slot. |
| Trusting a provider's success flag without the id | Treat a missing id as a transient error unless the provider documents success without one. |
| Verifying the endpoint from memory | Check the provider's current docs and record the response shape in the fixtures. |

## Reference routing

- [Adapter contract](references/adapter-contract.md): types and fixture shape.

## Verification

Run `runSmsAdapterContract` with a fixture per documented outcome: sent, each permanent code, a transient code, a non-JSON 5xx. Assert the exact request body for token sanitizing. The runner also checks that `redact` leaks no credential value.
