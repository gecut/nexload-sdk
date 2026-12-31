# Payment gateway references

Two rounds of research. Where they differ, the second one is right: it is newer and grades each fact by its sources.

## Second round (2026-12-31)

The reports are stored as they were delivered. No live API was called for them. Read the report of a gateway before you write or change its adapter, and confirm its open items with a real account before you open a shop.

| Gateway | Kind | Report | Adapter |
|---|---|---|---|
| Zibal | card gateway | [zibal.md](./2026-12-31/zibal.md) | **ships** (`zibal`) |
| SnappPay | credit | [bnpl.md](./2026-12-31/bnpl.md), appendix B | **ships** (`snapppay`) |
| Zarinpal | card gateway | [zarinpal.md](./2026-12-31/zarinpal.md) | later |
| Digipay | wallet and credit | [digipay.md](./2026-12-31/digipay.md), and [bnpl.md](./2026-12-31/bnpl.md), appendix A | later |
| Behpardakht Mellat | direct bank gateway | [behpardakht.md](./2026-12-31/behpardakht.md) | later |
| TorobPay | credit | [bnpl.md](./2026-12-31/bnpl.md), appendix C | later |
| SalamPay | credit | [bnpl.md](./2026-12-31/bnpl.md), appendix D | blocked: its API is not public |

### What the engine lacks for the next ones

Checked against the source of `packages/payment` on 2026-12-31, easiest first.

| Gateway | Before or with the adapter |
|---|---|
| Zarinpal | Nothing in the engine. Send `currency: "IRR"` and `auto_verify: false` always. Decide what a verify answer 101 is, because it brings no sure amount: ask `inquiry`, and answer `retryable` when that has no amount either. |
| TorobPay | The same paths and envelope as SnappPay, so take the shared part out of `snapppay.ts` first. The invoice needs an item `category`, and the context more about the customer: address, postal code, name, city, province and registered mobile. Its documents call these required while its own plugin sends them empty (blocker B1 in the report). Never invent a value. |
| Digipay | The callback brings `trackingCode` and `type`, which verify needs. The engine stores them before the verify when `parseCallback` returns them as `providerRef`. The money goes back 3 minutes after an unverified payment. Its refund takes the difference and not the new total, and ends later: the first `pending` answer must keep the id of the refund. Items need a brand and a type, and a delivery report is required for credit purchases. |
| Behpardakht | A numeric `orderId` that is unique for the terminal, which an attempt id is not on every database. `SaleReferenceId` must be stored before the first verify: return it as `providerRef` of `parseCallback`. SOAP. No answer brings an amount, so `verifiedAmount` could only be our own: this needs a decision, because the engine compares it. |
| SalamPay | An official document, or a written answer about which status means paid. Until then nothing. |

## First round (2026-12-12)

Source-cited technical references for the first adapters of `@nexload-sdk/payment`
([design](../../superpowers/specs/2026-12-12-payment-engine-design.md)). Read the gateway's file before writing or
changing its adapter; section 11 lists what must be confirmed against a live sandbox, section 13 how each fact was
settled.

| Gateway | Kind | Reference | Open before implementing |
|---|---|---|---|
| Zarinpal | intermediary IPG | [zarinpal.md](./zarinpal.md) | verify deadline when auto-verify is off; verify unit after an IRT request (adapter sends IRR on both) |
| Zibal | intermediary IPG | [zibal.md](./zibal.md) | auto-reverse deadline for non-Lazy verify; `/start` Referer rule; per-merchant ceiling |
| SnappPay | BNPL | [snapppay.md](./snapppay.md) | verify and settle deadlines; stage host and test credentials; when `revert` is required |
| Digipay | BNPL | [digipay.md](./digipay.md) | recovering `trackingCode`/`type` if the callback misses the 3-minute verify window; delivery deadline; no sandbox |
| Behpardakht Mellat | direct bank PSP | [behpardakht.md](./behpardakht.md) | verify deadline (15 vs 20 min); operations on the live v1.39 WSDL; test environment |

## Findings that change the design

- **Redirect is not always a URL.** Behpardakht starts payment with an auto-submitted POST form (`RefId` to
  `startpay`). The adapter contract's `redirectUrl: string` must become a redirect object that also carries a form
  method and fields.
- **Verify deadlines are short and vary.** Digipay auto-reverses after 3 minutes, Behpardakht after 15 to 20.
  Verify runs synchronously on the callback; the reconciler interval is set per adapter, not globally.
- **Settle and deliver are separate obligations.** SnappPay requires `settle` after `verify`; Digipay requires
  `delivery` for credit and BNPL purchases after fulfilment; Behpardakht requires `bpSettleRequest`.
- **Zibal has a refund API** (`POST /v1/account/refund`, Bearer token, corporate banking). Manual refunds stay the
  v1 decision; the adapter can add `refund` later without contract changes.

## How these were produced

[`BRIEF.md`](./BRIEF.md) defines the template and citation rules. Two researchers (Claude Sonnet and Codex) wrote
independent drafts per gateway in [`drafts/`](./drafts/); [`RECONCILE.md`](./RECONCILE.md) merged each pair,
settling conflicts against the primary source. Researched 2026-12-12.
