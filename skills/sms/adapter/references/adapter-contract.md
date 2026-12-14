# Adapter contract

Source of truth: `packages/sms/src/adapter/` and `packages/sms/src/testing/`. In a consumer project the same files are under `node_modules/@nexload-sdk/sms/`.

## Context passed to `send`

`credentials` and `mapping` (parsed by the descriptor schemas), `template` (`{ name, tokens, optional }`), `receptor` (`09XXXXXXXXX`), `tokens` (every template token), optional `sender`, `fetch`, `signal` and a child `logger`.

## `SendResult`

- `{ status: "sent", messageId?, providerData? }`: accepted by the provider.
- `{ status: "failed", failureCode, providerData? }`: permanent rejection, not retried.
- A thrown error is transient and retried. Throw `SmsError("PROVIDER_ACCOUNT")` for an account problem (no credit, wrong key or username): the message is held without spending a try until an admin fixes it.

## `runSmsAdapterContract(test, { adapter, credentials, mapping, fixtures })` from `@nexload-sdk/sms/testing`

A fixture has `name`, optional `ctx` overrides, `http` (ordered `{ method, url, body?, response: { status, body } }`), and either `expect` (dot paths into the result) or `expectError: { code }`. Every listed HTTP call must be made; an unlisted call fails the test.
