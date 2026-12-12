# Payment gateway references (wave 1)

Canonical, source-cited technical references for the wave-1 adapters of `@nexload-sdk/payment`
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
