# payment — Agent usage

Configure a coding agent for @nexload-sdk/payment.

**Topic:** agents
**Package:** `@nexload-sdk/payment` v0.0.0
**Canonical page:** https://gecut.github.io/nexload-sdk/packages/payment/agents/
## Install matching skills

Install the skills whose triggers match the task. Most projects need `payment-cms` and `payment-api`; add `payment-adapter` only when writing a gateway adapter.

### payment-cms

[Trigger](https://github.com/gecut/nexload-sdk/blob/main/skills/payment/cms/SKILL.md)

```text
Use when wiring or reviewing the Payload CMS side of @nexload-sdk/payment: paymentPlugin options, seal keys and service token, createInvoice, cancelInvoice, markDelivered, payment event handlers, card-to-card setup and receipt access, refunds from the admin panel, the payment-redispatch-events and payment-card-review-overdue jobs, migrations, or an invoice that never becomes paid.
```

```bash
npx skills add gecut/nexload-sdk --skill payment-cms
```

### payment-api

[Trigger](https://github.com/gecut/nexload-sdk/blob/main/skills/payment/api/SKILL.md)

```text
Use when building or reviewing the API service of @nexload-sdk/payment: createPaymentServer, the operations client with the service token, listMethods and start routes, the provider callback route (GET and POST), web checkout with buildRedirectForm, card-to-card submit and withdraw, the reconciler and task worker, seal key rotation, PRICE_CHANGED or IDEMPOTENCY_CONFLICT, a callback that answers pending, or a payment stuck in verifying.
```

```bash
npx skills add gecut/nexload-sdk --skill payment-api
```

### payment-adapter

[Trigger](https://github.com/gecut/nexload-sdk/blob/main/skills/payment/adapter/SKILL.md)

```text
Use when writing, reviewing or testing a payment gateway adapter for @nexload-sdk/payment: defineAdapterDescriptor and defineAdapter, the descriptor/implementation split, credentials schemas, capabilities and timing, request/verify/inquiry/parseCallback/redact, provider tasks, IRR/IRT conversion, verifiedAmount, POST redirects, the mock adapter, or runAdapterContract fixtures.
```

```bash
npx skills add gecut/nexload-sdk --skill payment-adapter
```

The three skills cover the CMS/API service split, why CMS never calls a provider, sealed credentials, invoices inside the order transaction, idempotent at-least-once events, card-to-card receipt ownership, the worker that never records an unknown outcome as failed, and the adapter contract.

## Project AGENTS.md

```markdown
For @nexload-sdk/payment, load payment-cms for Payload work, payment-api for the API service and payment-adapter for gateway adapters. Read the package bundle and check public exports against the installed version before editing.
```

## Package context

[Scoped Markdown bundle](/nexload-sdk/packages/payment/llms.txt).

## Prompts

```text
Add @nexload-sdk/payment to my Payload shop with the mock adapter: plugin, invoice per order, onInvoicePaid fulfilment, and the two jobs. Use the payment-cms skill.
```

```text
Build the payment API routes and worker in my Next.js app with the payment-api skill, including the GET and POST callback and POST redirects.
```

```text
Write a gateway adapter for <provider> from its docs with the payment-adapter skill, with runAdapterContract fixtures recorded from the documented examples.
```
