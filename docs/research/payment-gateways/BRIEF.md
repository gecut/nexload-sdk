# Brief: payment gateway technical reference (wave 1)

You are an R&D researcher. Your output is one gateway reference that an engineer will implement an adapter from
without opening the provider's site. A wrong endpoint, field or status code here becomes a payment bug, so every
fact traces to a **primary source**.

## Your gateway

The dispatch message names one gateway and the output path. Wave 1 gateways:

| Slug | Provider | Kind |
|---|---|---|
| `zarinpal` | Zarinpal (زرین‌پال) | intermediary IPG |
| `zibal` | Zibal (زیبال) | intermediary IPG |
| `snapppay` | SnappPay (اسنپ‌پی) | BNPL |
| `digipay` | Digipay (دیجی‌پی) | BNPL |
| `behpardakht` | Behpardakht Mellat (به‌پرداخت ملت) | direct bank PSP |

## Context: what the reference feeds

The adapter contract it feeds lives in `docs/superpowers/specs/2026-12-12-payment-engine-design.md` section 10.
Read sections 7 and 10 of that file before researching, so you know which facts the adapter needs.

## Sources

- **Primary:** the provider's official developer docs, official SDKs or plugins published by the provider (GitHub
  org, WordPress plugin by the provider), official Postman collections, OpenAPI files.
- **Corroborating:** widely used open-source integrations, e.g. `shetabit/multipay` drivers
  (`src/Drivers/<Name>/<Name>.php`), the provider's official WooCommerce plugin. Use these to confirm or fill a
  gap, and label each such fact `[secondary: <url>]`.
- Blogs, tutorials and Q&A posts are leads only. Follow them back to a primary source or drop the fact.

Cite every fact inline as `[src: <url>]`. When primary and secondary sources disagree, record both and say which
one the reference trusts and why.

## Output: the canonical template

Write exactly these sections, in this order, with these headings. Every section is mandatory. A field the sources do
not document is written `not documented (searched: <where>)`, never guessed.

```markdown
# <Provider> gateway reference

- Slug: `<slug>` · Kind: <intermediary IPG | direct bank PSP | BNPL>
- Researched: <YYYY-MM-DD> · Primary docs: <url(s)> · API version: <version>

## 1. Summary
Three to five lines: the payment flow in order, the wire unit, and the one gotcha that bites most integrations.

## 2. Environments
Production and sandbox base URLs, how sandbox is enabled, sandbox test credentials or merchant ids, whether a
sandbox exists at all.

## 3. Credentials
Every credential the merchant configures (name, format, where obtained). This becomes the adapter's `credentials`
zod schema. Mark which are secret.

## 4. Authentication
How each call authenticates (field in body, header, OAuth flow). For OAuth: token endpoint, grant type, request
fields, token lifetime, refresh behaviour.

## 5. Money
Wire unit (IRR or IRT), minimum and maximum amount, integer rules, whether fees can be added on the merchant side.

## 6. Operations
One subsection per operation the provider offers, in flow order. Cover at least: eligibility (BNPL), token or
request, redirect, callback, verify, settle/confirm, inquiry, cancel, update, refund, reverse. For each:
- Method, full URL path, content type (JSON, form, SOAP)
- Request fields table: name, type, required, constraints, meaning
- Response fields table, success and error shapes
- A minimal request and response example (from the docs where they give one)
- Idempotency: what happens when called twice
- Deadlines: e.g. "verify within N minutes or the bank reverses"

## 7. Callback
How the customer returns: GET or POST, every parameter name and meaning, how success vs cancel is signalled, which
values are trusted only after server-side verify.

## 8. Status and error codes
Complete table: code, meaning (English), Persian message where the docs give one, and the adapter outcome it maps to:
`paid | already-verified | pending | failed | cancelled | retryable`.

## 9. BNPL specifics
For BNPL only (write "not applicable" otherwise): eligibility check, cart and item fields, how the fee or price
difference is represented, settle obligation and its deadline, cancel and partial update semantics, required
customer data (mobile, national code).

## 10. Gotchas
Every behaviour that differs from the generic request → redirect → verify flow, each with its source.

## 11. Open questions
Facts the sources leave ambiguous that an implementer must confirm with the provider or a live sandbox.

## 12. Sources
Every URL cited, primary first, with access date.
```

## Done means

- Every template section is present and every operation the provider documents appears in section 6.
- Every fact has a `[src:]` or `[secondary:]` citation; every gap is written as `not documented (searched: ...)`.
- Section 8 lists every code the primary docs list, each mapped to an adapter outcome.
- The file is written to the output path the dispatch message names. Write only that file.

Finish with a 5-line digest in your final reply: file path, primary doc URL, API version, number of operations
documented, and the most important open question.
