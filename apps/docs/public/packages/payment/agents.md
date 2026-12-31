# payment — Agent usage

Configure a coding agent for @nexload-sdk/payment.

**Topic:** agents
**Package:** `@nexload-sdk/payment` v0.2.0
**Canonical page:** https://gecut.github.io/nexload-sdk/packages/payment/agents/
## Install matching skills

Install the skills whose triggers match the task. Most projects need `payment-cms` and `payment-api`; add `payment-adapter` only when writing a gateway adapter; Zibal and SnappPay ship with the package.

### payment-cms

[Trigger](https://github.com/gecut/nexload-sdk/blob/main/skills/payment/cms/SKILL.md)

```text
Use when wiring the Payload CMS side of @nexload-sdk/payment: paymentPlugin options and seal keys, createInvoice, cancelInvoice, markDelivered, payment event handlers, card-to-card receipts, admin refunds, the two payment jobs, or an invoice that never becomes paid. Not for API routes (payment-api) or adapters (payment-adapter).
```

```bash
npx skills add gecut/nexload-sdk --skill payment-cms
```

### payment-api

[Trigger](https://github.com/gecut/nexload-sdk/blob/main/skills/payment/api/SKILL.md)

```text
Use when building the API service of @nexload-sdk/payment: createPaymentServer, the operations client, listMethods/start/callback routes, buildRedirectForm, card-to-card submit, the worker, seal key rotation, PRICE_CHANGED, or a payment stuck in verifying. Not for the Payload plugin (payment-cms) or adapters (payment-adapter).
```

```bash
npx skills add gecut/nexload-sdk --skill payment-api
```

### payment-adapter

[Trigger](https://github.com/gecut/nexload-sdk/blob/main/skills/payment/adapter/SKILL.md)

```text
Use when writing or testing a gateway adapter for @nexload-sdk/payment: defineAdapterDescriptor/defineAdapter, credentials schemas, capabilities, verify statuses and verifiedAmount, IRR/IRT conversion, provider tasks, the mock adapter, or runAdapterContract fixtures. Not for the plugin (payment-cms) or API routes (payment-api).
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
