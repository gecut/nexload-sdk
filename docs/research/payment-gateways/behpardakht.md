# Behpardakht Mellat gateway reference

- Slug: `behpardakht` · Kind: direct bank PSP
- Researched: 2026-12-12 (reconciled from two drafts) · Primary docs: provider guides v1.0 (Aug 2010), v1.1 (May 2013), v1.39 (Persian, current), see section 12 · API version: SOAP service `pgw` (no wire version exposed); newest guide revision `1.39`.

Citation labels. Each label is a URL in section 12.

- `[src: V1.0 §x]` = https://sepidan.net/sites/default/files/content/gateways/Mellat_PGW_User_Manual_English_Ver%201.0.pdf (English guide rev 1.0, Aug 2010; text re-read in full by the reconciler).
- `[src: V1.1 §x]` = https://manuals.plus/m/3872a83d748b07ed1f5d17e5ba4cbcae72d862bbf7cc6801e2596d5a0c6e9d09.pdf (English guide rev 1.1, May 2013; text re-read in full by the reconciler).
- `[src: V1.39 §x]` = https://www.scribd.com/document/1001735011/Mellat-PGW-Tech-Doc-Ver-1-39-Fa (Persian guide rev 1.39, the current one). The reconciler could not read its body: Scribd serves only a garbled revision-history table. Every V1.39 fact below comes from the codex draft's reading and is marked `(V1.39, via draft)`. Treat these as unverified until someone reads the PDF.
- `[secondary: <url>]` = open-source integrations (shetabit/multipay, dizatech, a WooCommerce plugin).

## 1. Summary

Flow: SOAP `bpPayRequest` returns `"0,<RefId>"` -> browser POSTs `RefId` to `startpay.mellat` -> bank POSTs the result (`ResCode`, `SaleOrderId`, `SaleReferenceId`, ...) to `callBackUrl` -> merchant calls `bpVerifyRequest`, then `bpSettleRequest` (or the combined `bpVerifySettleRequest`). [src: V1.0 §2.4.1-2.4.3] [src: V1.39 §2.3 (V1.39, via draft)]
Wire unit: integer Rial (IRR), `long`. No readable primary text names the currency; multipay converts to Rial before the SOAP call. [secondary: https://github.com/shetabit/multipay/blob/master/src/Drivers/Behpardakht/Behpardakht.php]
Gotcha 1: an unverified successful sale is reversed by the bank automatically. The deadline is 15 minutes in V1.0 and V1.1 and 20 minutes in V1.39 (`conflict: unresolved`). Verify within 15 minutes. [src: V1.0 §2.4.2] [src: V1.1 §2.4.2]
Gotcha 2: the browser handoff is an HTML form POST, not a redirect URL. The engine contract `{ authority, redirectUrl }` cannot express it (section 10).
Gotcha 3: calls are IP-whitelisted (code `421`) and money only moves after settle.

## 2. Environments

- Production SOAP WSDL: `https://bpm.shaparak.ir/pgwchannel/services/pgw?wsdl`. Named in V1.1 ("Operational Server"). [src: V1.1 §2.2] [secondary: https://github.com/shetabit/multipay/blob/master/config/payment.php] [secondary: https://github.com/dizatech/behpardakht_ipg/blob/main/src/BehpardakhtIpg.php]
- SOAP endpoint: `POST https://bpm.shaparak.ir/pgwchannel/services/pgw` through the WSDL binding. The live WSDL timed out from both research hosts, so the binding is not verified. [src: V1.1 §2.2]
- Hosted payment page (POST): `https://bpm.shaparak.ir/pgwchannel/startpay.mellat`. [secondary: https://github.com/shetabit/multipay/blob/master/config/payment.php] [src: V1.39 §2.3 (V1.39, via draft)]
- V1.0 (2010) named other hosts: WSDL `https://pgws.bpm.bankmellat.ir/pgwchannel/services/pgw?wsdl`, redirect `https://pgw.bpm.bankmellat.ir/pgwchannel/startpay.mellat`. [src: V1.0 §2.2, §2.4.1] The V1.1 PDF still carries a link annotation to the old `pgw.bpm.bankmellat.ir` redirect host. The reference trusts `bpm.shaparak.ir`: V1.1 names it for the WSDL and three integrations use it for both. Confirm the startpay host with the bank.
- V1.39 also lists a Persian and an English hosted page and a page for Iranian-goods purchases. Their full URLs are not documented (searched: V1.39 mirror, where link targets are masked; V1.1). (V1.39, via draft)
- Test environment: V1.39 lists a distinct test service and records a test-address change in revision 1.34. Test base URL, WSDL URL, test pages, shared test credentials and test cards: not documented (searched: V1.0, V1.1, V1.39 mirror, shetabit config and driver, dizatech, mjedari/mellat-pay README, provider site and portal). Test `payerId` must be `"0"`. (V1.39, via draft)
  Draft conflict: one draft said no sandbox is documented, the other said V1.39 lists one without a URL. Kept as "V1.39 mentions a test service; details unknown" (`conflict: unresolved`, section 11).
- Prerequisite: the merchant's server IPs must be registered with Mellat, and ports 443 and 80 must be open. [src: V1.0 §2.1] [src: V1.1 §2.1]

## 3. Credentials

| Name | Format | Secret | Where obtained |
|---|---|---|---|
| `terminalId` | long (adapter schema may accept a decimal string and serialize as `long`) | no | Issued by the bank per merchant terminal. [src: V1.0 §2.3 item 1] [src: V1.39 §2.3 (V1.39, via draft)] |
| `userName` | non-empty string; length and charset not documented (searched: V1.0, V1.1) | no (treat as sensitive) | Terminal username from the bank. [src: V1.0 §2.3 item 2] |
| `userPassword` | non-empty string; length not documented | yes | Terminal password from the bank. [src: V1.0 §2.3 item 3] |
| `payerId` | `long` in V1.0/V1.1, `string` in V1.39; default `0` / `"0"` | no | Only for merchants with a payer id on the bank account; otherwise pass `0`. [src: V1.0 §2.4.1 notes] [src: V1.39 §2.3 (V1.39, via draft)] |

Registered server IPs and the registered callback domain are bank-side configuration, not adapter credentials. [src: V1.0 §2.1]
Merchants under MANA customer identity checks also need an encryption key agreed with Shaparak for the optional identity integration (mandatory for brokers). Provisioning details: not documented (searched: V1.39 §2.3). (V1.39, via draft)
How credentials are obtained: not documented (searched: V1.0, V1.1). It happens by contract with the bank.

## 4. Authentication

Every SOAP call carries `terminalId`, `userName`, `userPassword` as body arguments. There is no header, token or OAuth. [src: V1.0 Tables 1-8] `bpRefundToPANRequest` names the same credentials `User` and `Password`. (V1.39, via draft)
Callers are also checked by source IP (section 2). [src: V1.0 §2.1]
The browser handoff must come from the registered site: V1.39 says the hosted page checks the `Referer` against the merchant's pre-registered domain or subdomain. (V1.39, via draft; the V1.1 text has no `Referer` mention, so the draft's V1.1 citation for it is dropped.)
The callback has no signature or secret, so its contents are trusted only after server-side verify. [src: V1.0 §2.4.2, Table 9] No HMAC or signature scheme in any revision read (searched: V1.0, V1.1, shetabit, dizatech).

## 5. Money

- Wire unit: **IRR**, integer. Primary guides give `amount` as `long` and never name the currency (their example is `amount = 1`). [src: V1.0 Table 1] [src: V1.1 §2.4.1] The shetabit driver sends `convertAmountToRial(invoice amount)`, so the SOAP value is Rial. [secondary: https://github.com/shetabit/multipay/blob/master/src/Drivers/Behpardakht/Behpardakht.php] One draft cited V1.39 §2.3 for IRR; the reconciler could not read it. Status: settled by secondary source, primary text unverified (section 11).
- Type: `long`. Preserve 64-bit identifiers across JavaScript and XML.
- Minimum and maximum amount: not documented (searched: V1.0, V1.1, V1.39 via draft, shetabit). Code `25` = invalid amount, `19` = exceeds withdrawal amount limit. [src: V1.0 §2.6]
- Merchant-side fees or surcharges: not documented (searched: V1.0, V1.1, V1.39 via draft).
- `refundAmount` is `long`. Multiple partial refunds may share one sale if the total stays within the purchase amount (V1.39, via draft); code `19` is the aggregate-cap error.
- Callback amount: V1.0/V1.1 callback tables have no amount. V1.39 adds `FinalAmount`, the net debit when online discounts apply. It arrives through the browser, and verify, settle and inquiry return a status string only. (V1.39, via draft) [secondary: https://root.packagist.org/packages/dizatech/behpardakht_ipg] The adapter compares against its own stored amount and cannot confirm the debit server-side (section 11).

## 6. Operations

Transport: SOAP 1.1 over HTTPS (XML) to the production endpoint (section 2). The platform is "XML + HTTPS" web services. [src: V1.0 §1] Every method returns a string (`return`). Parameter names are case-sensitive. [src: V1.0 §2.3 note] SOAP namespace used by a third-party WooCommerce plugin: `http://interfaces.core.sw.bps.com/`. [secondary: https://github.com/common-repository/mellat-woocommerce/blob/main/class-wc-gateway-bankmellat.php] SOAPAction, MIME header, fault and HTTP error shapes: not documented (searched: V1.0, V1.1, V1.39 via draft; live WSDL unreachable). Operation names and fields below are union of V1.0, V1.1 and V1.39.

Common request fields on every method: `terminalId` (long), `userName` (string), `userPassword` (string).

Shared sale-confirmation input (verify, settle, verify+settle, inquiry, reversal):

| Field | Type | Required | Meaning |
|---|---|---|---|
| `orderId` | long | yes | Id of this call. V1.0's examples use a fresh value (verify `11`), V1.39 says it may equal `saleOrderId` and multipay sends `SaleOrderId`. [src: V1.0 Tables 2-5] [secondary: https://github.com/shetabit/multipay/blob/master/src/Drivers/Behpardakht/Behpardakht.php] Resolved: both work in production; use `orderId = saleOrderId` on these five calls (log, section 13). |
| `saleOrderId` | long | yes | `orderId` of the original pay request; matches callback `SaleOrderId`. |
| `saleReferenceId` | long | yes | Bank sale reference from the callback `SaleReferenceId`. [src: V1.0 §2.3 item 12] |

### 6.1 Eligibility

Not applicable (not BNPL).

### 6.2 `bpPayRequest` (token or request)

Validates terminal and transaction, returns an encrypted hash reference (`RefId`). [src: V1.0 §2.4.1]

| Field | Type | Required | Meaning |
|---|---|---|---|
| `orderId` | long | yes | Unique merchant id for this pay. Must be unique across `bpPayRequest` and `bpRefundRequest` calls. [src: V1.0 §2.3 item 10, Table 1 note] |
| `amount` | long | yes | Integer Rial (section 5). |
| `localDate` | string | yes | `YYYYMMDD`, e.g. `"20101008"`. Timezone not documented (searched: V1.0, V1.39 via draft). |
| `localTime` | string | yes | `HHMMSS`, zero-padded, e.g. `"102003"`. Multipay uses an unpadded-hour formatter; pad yourself. [secondary: https://github.com/shetabit/multipay/blob/master/src/Drivers/Behpardakht/Behpardakht.php] |
| `additionalData` | string | yes (listed without optional marker) | Free text up to 1000 characters. Special purchase modes use this slot. [src: V1.0 Table 1] |
| `callBackUrl` | string | yes | Return URL. Use a domain, not an IP, and keep it under the registered merchant domain (else code `62`). [src: V1.0 Table 1 notes] |
| `payerId` | long (V1.0/V1.1) or string (V1.39) | yes | `0` unless the merchant has a payer id. |
| `mobileNo` | string | no | V1.39: cardholder mobile, format `98912...`, used for optional strong identity checks. (V1.39, via draft) A dizatech driver also sends `mobileNo` as a SOAP field (`98` + last 9 digits). [secondary: https://github.com/dizatech/behpardakht_ipg/blob/main/src/BehpardakhtIpg.php] |
| `encPan` | string | no | Encrypted PAN input, one or more. Prose also writes `encPAN`; casing and list delimiter unconfirmed. (V1.39, via draft) |
| `panHiddenMode` | string | no | `0` full fixed PAN read-only, `1` last four digits read-only. (V1.39, via draft) |
| `cartItem` | string | no | Text shown on the hosted page. (V1.39, via draft) |
| `enc` | string | conditional | Encrypted national id. Required for brokers under MANA, else code `20`. (V1.39, via draft) |

Response: string. Success `"0, <RefId>"` (comma separated, `RefId` case-sensitive, example `0, AF82041a2Bf6989c7fF9`). Error is a bare code, e.g. `"21"`. Parse by splitting on `,` and trimming; require a non-empty token. [src: V1.0 §2.4.1] [src: V1.1 §2.4.1]
Example request: `bpPayRequest(terminalId=1234, userName="User", userPassword="******", orderId=10, amount=150000, localDate="20101008", localTime="102003", additionalData="Have 3 items in basket", callBackUrl="https://merchant.example/payment/callback/attempt", payerId=0)` -> `"0, AF82041a2Bf6989c7fF9"`. [src: V1.0 Table 1] (amount in the doc example is `1`; `150000` is an illustration.)
Idempotency: a repeated `orderId` returns `41`. [src: V1.0 §2.6] Use a fresh `orderId` per attempt. Token lookup by `orderId` after an ambiguous response is not documented (searched: V1.0, V1.39 via draft).
Deadline: `RefId` lifetime not documented (searched: V1.0, V1.1, V1.39 via draft).

Iranian-goods credit mode (V1.39, via draft): `additionalData` = prefix `999000050`, four-digit zero-padded total quantity, literal `0000000`, then up to 13 product records (two-digit quantity, 13-digit product code, ten-digit line amount). Totals must match the declared quantity and `amount`. The raw SOAP binding for this mode is not documented.

### 6.3 `bpChargePayRequest` (mobile recharge via bill payment)

Same transport, fields, response and unique-`orderId` rule as `bpPayRequest`. `additionalData` is a comma-separated type and data: type `1` = mobile number for direct top-up (e.g. `"1,989120000000"`); type `2` = operator code and voucher serial. Operator codes: `1` Irancell, `2` Hamrah Aval, `6` Rightel, `7` Shatel. Token lifetime: not documented. (V1.39, via draft) Revision history lists `bpChargePayRequest` in row 0.99. [src: V1.39 revision table, garbled]

### 6.4 `bpDynamicPayRequest`

Same as `bpPayRequest` plus required `subServiceId` (long, provider-defined deposit account id), e.g. `5588`. Same browser and confirmation flow. (V1.39, via draft)

### 6.5 `bpCumulativeDynamicPayRequest`

Same as `bpPayRequest`, with `payerId` omitted and `additionalData` replaced by a required string of up to 10 semicolon-separated `subServiceId,amount,payerId` triples; `amount` is their sum. Example `additionalData="88,140000,108;74,12000,"` with `amount=152000`. (V1.39, via draft; separate guide "Cumulative Dynamic Pay" rev 1.4: https://www.scribd.com/document/926986082/Mellat-PGW-Cumulative-Dynamic-Pay-User-Manual-Ver-1-4docx) Multipay calls this method when its `cumulativeDynamicPayStatus` setting is on, with the plain pay fields. [secondary: https://github.com/shetabit/multipay/blob/master/src/Drivers/Behpardakht/Behpardakht.php] Conflict: multipay sends no triples, so its use looks like a plain pay variant (`conflict: unresolved`, section 11).

### 6.6 Hosted payment redirect

Browser HTML form `POST` to `https://bpm.shaparak.ir/pgwchannel/startpay.mellat`, `application/x-www-form-urlencoded`. Primary text: the hash reference "should be post[ed]" to this URL. [src: V1.0 §2.4.1] [src: V1.1 §2.4.1] Multipay renders a POST form. [secondary: https://github.com/shetabit/multipay/blob/master/src/Drivers/Behpardakht/Behpardakht.php] The WooCommerce plugin does the same. [secondary: https://github.com/common-repository/mellat-woocommerce/blob/main/class-wc-gateway-bankmellat.php] GET is not documented, and a bare GET to the URL loses `RefId`. Settled: POST, both drafts agree and the primary text and code confirm it.

| Form field | Type | Required | Meaning |
|---|---|---|---|
| `RefId` | string | yes | Exact, case-sensitive token from `bpPayRequest`. [src: V1.0 Table 1 notes] |
| `MobileNo` | string | no | V1.39: 12-digit unique customer profile id (e.g. mobile) for saved cards. Form uses capital `M` and `N`. (V1.39, via draft) [secondary: https://github.com/shetabit/multipay/blob/master/src/Drivers/Behpardakht/Behpardakht.php] |
| `EncPan`, `HiddenMode` | string | no | Encrypted card data and read-only display mode. (V1.39, via draft) |
| `merchantName`, `merchantAddress`, `CartItem` | string | no | Display text on the hosted page. (V1.39, via draft) |
| `GamBonds` | string | conditional | `"1"` for GAM bond purchase. (V1.39, via draft) |
| `SettleTime` | string | no | Any populated value selects automatic settlement after 6 hours; default is 3 hours for eligible successful sales that got no settle or reverse request. (V1.39, via draft) |

HTTP header `Referer` must match the registered merchant domain or subdomain. (V1.39, via draft; not in V1.0 or V1.1.) Rejection status and body: not documented. Duplicate submit and token expiry: not documented (searched: V1.0, V1.39 via draft). `enc` was removed from the redirect form in V1.39 and stays a SOAP pay input. (V1.39, via draft)

### 6.7 Callback

See section 7.

### 6.8 `bpVerifyRequest` (verify)

Call after the callback with `ResCode = 0`. Fields: shared sale-confirmation input. Response: string code; `0` = verified. [src: V1.0 §2.4.2, Table 10]
Example: `bpVerifyRequest(terminalId=1234, userName="User", userPassword="******", orderId=10, saleOrderId=10, saleReferenceId=127926981246)` -> `"0"`. A repeat returns `43`; `48` means reversed. [src: V1.0 §2.6]
Idempotency: second call returns `43` "Duplicate Verify". Multipay does not reverse on `43` and then throws without settling. [secondary: https://github.com/shetabit/multipay/blob/master/src/Drivers/Behpardakht/Behpardakht.php] Adapter: treat `0` and `43` as verified and go on to settle (V1.39 says `43` confirms prior verification). (V1.39, via draft)
Deadline: **`conflict: unresolved`.** V1.0 and V1.1 both say: if the merchant does not verify within 15 minutes, the bank reverses the sale automatically and refunds the card holder. [src: V1.0 §2.4.2] [src: V1.1 §2.4.2] V1.39 (via draft) says 20 minutes and records the increase in its revision history. The reconciler could read only a garbled V1.39 revision row: the 0.99 row shows `Verify` next to `15` and `20`, which fits a 15-to-20 change but is not legible enough to confirm (draft placed it at revision 1.00). [src: V1.39 revision table, garbled] The adapter must verify as fast as possible and treat 15 minutes as the hard cap.
Failure handling in integrations: on a verify code other than `0`/`43`, multipay calls `bpReversalRequest`. Not in the manual; V1.39 (via draft) advises inquiry before reversal when the outcome is unknown.

### 6.9 `bpSettleRequest` (settle/confirm)

Settles a verified sale; settle moves the money. Fields: shared sale-confirmation input. Response: code; `0` = settled. [src: V1.0 §2.4.3]
Idempotency: second call `45` "Transaction Has Been Settled". Multipay skips reversal on `45` and `48`. [secondary: https://github.com/shetabit/multipay/blob/master/src/Drivers/Behpardakht/Behpardakht.php]
Deadline: "at any time" after verify. [src: V1.0 §2.4.3] V1.39 also describes automatic settlement after 180 minutes, or 360 minutes with `SettleTime`; explicit settle rejection deadline not documented. (V1.39, via draft) Explicit settle is the adapter's success gate.
Pitfall: dizatech's `settleRequest` calls `bpVerifyRequest`. Copy-paste bug; ignore it. [secondary: https://github.com/dizatech/behpardakht_ipg/blob/main/src/BehpardakhtIpg.php]

### 6.10 `bpVerifySettleRequest` (combined)

Present in V1.39 only. Fields: shared sale-confirmation input. `0` = done; `45` already settled; `43` previously verified (confirm settlement separately); `48` reversed. Same successful-sale window as verify. (V1.39, via draft) Not in V1.0, V1.1 or the integrations read.

### 6.11 `bpInquiryRequest` (inquiry)

Gets the status of a sale verify "at any time"; call it only when the verify result is unknown. [src: V1.0 §2.4.4] Fields: shared sale-confirmation input. Response: code (e.g. `0`, `44` verify not found). Which code means verified vs settled vs unpaid: not documented (searched: V1.0, V1.1). It needs `saleReferenceId`, which exists only after a successful callback, so it cannot recover a payment whose callback never arrived (inference). Not in the shetabit or dizatech drivers.

### 6.12 `bpReversalRequest` (reverse)

Cancels a payment and charges the card holder back, for a merchant that decides not to deliver. [src: V1.0 §2.4.5] Fields: shared sale-confirmation input. Response: code; repeat gives `48`.
Deadline: **`conflict: unresolved`.** V1.0 and V1.1: only a non-settled transaction, up to 2 hours after the pay transaction. [src: V1.0 §2.4.5] [src: V1.1 §2.4.5] V1.39 (via draft): maximum three hours after verify; funds may return by end of day if settle was not requested. Whether `SettleTime` extends the window: not documented. A dizatech README says "3 hours". [secondary: https://root.packagist.org/packages/dizatech/behpardakht_ipg] The adapter should assume the 2-hour, pre-settle window.

### 6.13 `bpRefundRequest` (refund)

Full or partial refund of a **settled** sale. [src: V1.0 §2.4.6]

| Field | Type | Required | Meaning |
|---|---|---|---|
| `orderId` | long | yes | New unique id (unique across pay and refund calls). |
| `saleOrderId` | long | yes | Original pay `orderId`. |
| `saleReferenceId` | long | yes | Bank sale reference. |
| `refundAmount` | long | yes | Amount to refund; total of all refunds at most the sale amount (error `19`). |

Response: `"0, <refundReferenceId>"`, example `0, 45111111`; errors are a bare code. [src: V1.0 §2.4.6] V1.39 example `"0, 183800538958"`. (V1.39, via draft)
V1.0 limit: because of Shetab limits only Mellat cards can be refunded. [src: V1.0 §2.4.6] V1.39 (via draft) adds `bpRefundRequestV2` for other destination cards (6.14), so the limit may be lifted (section 11).
V1.0 finalizes a refund with `bpRefundVerifyRequest` (6.15). V1.39 (via draft) says a successful `0` accepts the request, final status comes from companion refund-inquiry services, and a duplicate must not be sent while the outcome is pending. `conflict: unresolved` on whether `bpRefundVerifyRequest` still exists (section 11).
Idempotency: a repeated `orderId` should give `41` (inference). Refund age limit and time to card credit: not documented.

### 6.14 `bpRefundRequestV2` and `bpRefundToPANRequest`

`bpRefundRequestV2` = `bpRefundRequest` plus optional `destinationPAN` and `mobileNo` (casing `DestinationPAN`/`MobileNo` in prose; confirm in the WSDL). Supply both to change destination; the bank checks that original PAN, alternate PAN and mobile belong to one person; omit both to return to the original card. (V1.39, via draft)
`bpRefundToPANRequest`: pays an amount from merchant credit to a PAN or to the card linked to a sale. Fields: `terminalId` (long), `User`, `Password` (string), exactly one of `PAN` (long) or `SaleReferenceId` (long), `Amount` (long), `orderId` (long, unique), optional `mobileNo`. Example `bpRefundToPANRequest(terminalId=1234, User=..., Password=..., SaleReferenceId=127926981246, Amount=50000, orderId=17)` -> `"0, 183800538958"`; `12` can mean insufficient merchant credit. No cap against the original sale amount. (V1.39, via draft) Treat both as separately permissioned capabilities.

### 6.15 `bpRefundVerifyRequest` (refund finalize)

"Merchant must verify refund request to finalize the refund transaction." Fields: `orderId` (long), `refundOrderId` (long, the `orderId` of the refund request), `refundReferenceId` (long, from the refund response). Response: code. [src: V1.0 §2.4.7, Table 7] Idempotency and deadline: not documented. Present in V1.0 only; absent from V1.1 text and not mentioned by the V1.39 draft (`conflict: unresolved`).

### 6.16 `bpRefundInquiryRequest` (refund status)

Status of a refund verify, "at any time". Fields: `orderId`, `refundOrderId`, `refundReferenceId`. Response: code. [src: V1.0 §2.4.8, Table 8] V1.39 (via draft) refers to "companion refund-inquiry web services" with no method, URL or schema documented. Treat the method name as V1.0-era and unconfirmed.

### 6.17 Cancel, update, other

No cancel beyond `bpReversalRequest` (6.12) and no partial update. V1.39 revision history records removal of `bpPOSRefundRequest` (1.24) and mentions `bpGetSuccessfulSales` without an operative contract. (V1.39, via draft) No REST or JSON API found (searched: web search, V1.0, shetabit, dizatech, mjedari/mellat-pay README, Go clients).

## 7. Callback

The browser returns to `callBackUrl` by **POST** (form-encoded). [src: V1.0 §2.5 "posted back"] [src: V1.1 §2.5] Content type and the merchant response contract are not documented. Retry schedule: not documented.

| Parameter | Type | Meaning |
|---|---|---|
| `RefId` | string | The token from `bpPayRequest`. Match to the stored authority. |
| `ResCode` | string | `0` = payment page succeeded; `17` = customer cancelled; others per section 8. Hint only. |
| `SaleOrderId` | long as text | `orderId` of the pay request. Match to the stored attempt. |
| `SaleReferenceId` | long as text | Bank sale reference. "The main transaction identifier in consequent method calls". [src: V1.0 §2.3 item 12] Use only after matching the attempt. |
| `CardHolderPan` | string | V1.39: masked PAN, first six and last four digits. (V1.39, via draft) [secondary: https://github.com/shetabit/multipay/blob/master/src/Drivers/Behpardakht/Behpardakht.php] |
| `CardHolderInfo` | string | V1.0/V1.1: one-way encrypted PAN. Treat as legacy, optional, opaque. [src: V1.0 Table 9] [src: V1.1 Table 9] |
| `FinalAmount` | long as text | V1.39: net debit with online discounts. Browser-delivered. (V1.39, via draft) [secondary: https://root.packagist.org/packages/dizatech/behpardakht_ipg] |
| `CreditCardSaleResponseDetail` | string | Iranian-goods credit detail: 25-character issuer text, then item-result length and one result per item. Length shown both as `0002` and `02` (not parseable with confidence). (V1.39, via draft) |

The V1.0 and V1.1 callback table has wrong descriptions for `RefId` ("Merchant Terminal Identifier") and `ResCode` ("Merchant Username"), and types `RefId` as `long`. These are copy errors; ignore them. [src: V1.0 Table 9] [src: V1.1 Table 9]
Success vs cancel: `ResCode = 0` means paid pending verify; `17` = cancelled; anything else = failure. [src: V1.0 §2.6]
Trusted only after verify and settle: everything. The callback is unsigned and a user can forge `ResCode=0`. Reject the callback and skip verify when `RefId` or `SaleOrderId` do not match the stored attempt. (V1.39, via draft)
V1.39 notes call for retrying after nonzero `ResCode` without saying whether this means the callback or the SOAP verify code. Multipay throws on any nonzero callback code. For the adapter: `17` = cancelled hint, other nonzero = failure hints, reconcile uncertain cases with matched identifiers.
Merchants "should display the right message according to returned ResCode". [src: V1.0 §2.4.2] Callback may never arrive if the customer closes the browser; timing not documented.

## 8. Status and error codes

English text is the manuals' Table 10 (same list in V1.0 and V1.1, 49 rows). [src: V1.0 §2.6] [src: V1.1 §2.6] Codes marked `V1.39` are new there. (V1.39, via draft) The manuals give no Persian text. Persian in the "old codes" table is from integrations. [secondary: https://github.com/shetabit/multipay/blob/master/src/Drivers/Behpardakht/Behpardakht.php] [secondary: https://github.com/dizatech/behpardakht_ipg/blob/main/src/BehpardakhtIpg.php] Persian for V1.39-only codes is a concise paraphrase from the codex draft, not a verbatim provider message. Outcomes are the reference's mapping, not from the bank. `retryable` = reconcile ambiguous state before repeating a mutation.

Codes in V1.0/V1.1:

| Code | English (manual) | Persian (integrations) | Outcome |
|---|---|---|---|
| 0 | Transaction Approved | تراکنش با موفقیت انجام شد | `paid` only after settle returns 0 (pay token, callback, verify, inquiry success = `pending`; successful reversal = `cancelled`) |
| 11 | Invalid Card Number | شماره کارت نامعتبر است | failed |
| 12 | No Sufficient Funds (V1.39: also insufficient merchant credit on refund) | موجودی کافی نیست | failed |
| 13 | Incorrect Pin | رمز نادرست است | failed |
| 14 | Allowable Number Of Pin Tries Exceeded | تعداد دفعات وارد کردن رمز بیش از حد مجاز است | failed |
| 15 | Card Not Effective | کارت نامعتبر است | failed |
| 16 | Exceeds Withdrawal Frequency Limit | دفعات برداشت وجه بیش از حد مجاز است | failed |
| 17 | Customer Cancellation | کاربر از انجام تراکنش منصرف شده است | cancelled |
| 18 | Expired Card | تاریخ انقضای کارت گذشته است | failed |
| 19 | Exceeds Withdrawal Amount Limit (V1.39: also total refunds exceed the sale amount) | مبلغ برداشت وجه بیش از حد مجاز است | failed |
| 111 | No Such Issuer | صادر کننده کارت نامعتبر است | failed |
| 112 | Card Switch Internal Error | خطای سوییچ صادر کننده کارت | retryable |
| 113 | Issuer Or Switch Is Inoperative (V1.39: destination system did not respond) | پاسخی از صادر کننده کارت دریافت نشد | retryable |
| 114 | Transaction Not Permitted To Card Holder | دارنده کارت مجاز به انجام این تراکنش نیست | failed |
| 21 | Invalid Merchant (V1.39: or service disabled for merchant) | پذیرنده نامعتبر است | failed (config error) |
| 23 | Security Violation | خطای امنیتی رخ داده است | failed |
| 24 | Invalid User Or Password | اطلاعات کاربری پذیرنده نامعتبر است | failed (config error) |
| 25 | Invalid Amount | مبلغ نامعتبر است | failed |
| 31 | Invalid Response | پاسخ نامعتبر است | retryable |
| 32 | Format Error | فرمت اطلاعات وارد شده صحیح نمی‌باشد | failed |
| 33 | No Investment Account | حساب نامعتبر است | failed |
| 34 | System Internal Error | خطای سیستمی | retryable |
| 35 | Invalid Business Date | تاریخ نامعتبر است | failed |
| 41 | Duplicate Order Id | شماره درخواست تکراری است | failed (use a new `orderId`) |
| 42 | Sale Transaction Not Found (V1.39: or original sale missing or failed on refund) | تراکنش Sale یافت نشد | failed |
| 43 | Duplicate Verify | قبلا درخواست Verify داده شده است | already-verified (go on to settle) |
| 44 | Verify Transaction Not Found | درخواست Verify یافت نشد | pending (verify first if still inside the window) |
| 45 | Transaction Has Been Settled | تراکنش Settle شده است | paid |
| 46 | Transaction Has Not Been Settled | تراکنش Settle نشده است | pending (meaningful on inquiry) |
| 47 | Settle Transaction Not Found | تراکنش Settle یافت نشد | pending |
| 48 | Transaction Has Been Reversed | تراکنش Reverse شده است | cancelled (money returned) |
| 49 | Refund Transaction Not Found | no Persian in the integrations read; paraphrase: تراکنش استرداد پیدا نشد | pending (reconcile before retry) |
| 412 | Bill Digit Incorrect | شناسه قبض نادرست است | failed |
| 413 | Payment Digit Incorrect | شناسه پرداخت نادرست است | failed |
| 414 | Bill Organization Not Valid | سازمان صادر کننده قبض نامعتبر است | failed |
| 415 | Session Timeout | زمان جلسه کاری به پایان رسیده است | failed (customer session expired, treat as not paid) |
| 416 | Data Access Exception | خطا در ثبت اطلاعات | retryable |
| 417 | Payer Id Is Invalid | شناسه پرداخت کننده نامعتبر است | failed (config error) |
| 418 | Customer Not Found | اشکال در تعریف اطلاعات مشتری | failed |
| 419 | Try Count Exceeded | تعداد دفعات ورود اطلاعات از حد مجاز گذشته است | failed |
| 421 | Invalid IP | IP نامعتبر است | failed (config error: server IP not whitelisted) |
| 51 | Duplicate Transmission | تراکنش تکراری است | pending (reconcile the existing transaction) |
| 54 | Original Transaction Not Found | تراکنش مرجع موجود نیست | failed |
| 55 | Invalid Transaction | تراکنش نامعتبر است | failed |
| 61 | Error In Settle | خطا در واریز | retryable (re-call settle, then inquire) |

Codes in V1.39 and integrations but not in V1.0/V1.1 (62 and 98 are also in shetabit and dizatech):

| Code | English | Persian | Outcome |
|---|---|---|---|
| 20 | Merchant omitted customer authentication parameters (e.g. `enc`) | پذیرنده اطلاعات لازم برای احراز هویت مشتری را نفرستاده است | failed |
| 26 | Sending institution unable to forward request | مؤسسه نمی‌تواند درخواست را ارسال کند | retryable |
| 27 | Device cannot perform transaction | انجام این تراکنش با این دستگاه ممکن نیست | failed |
| 28 | Device temporarily unable to respond | دستگاه موقتاً پاسخگو نیست | retryable |
| 29 | Merchant cannot perform transaction | فروشگاه امکان انجام این تراکنش را ندارد | failed |
| 30 | Previous request in progress | درخواست پیشین هنوز در حال پردازش است | pending |
| 36 | Originator, Shaparak or destination signed off | مبدأ، شاپرک یا مقصد از سرویس خارج است | retryable |
| 37 | PSP or Shaparak signed off | شرکت پرداخت یا شاپرک از سرویس خارج شده است | retryable |
| 38 | Issuer or acquirer key rotation in progress | کلید صادرکننده یا پذیرنده در حال تغییر است | retryable |
| 39 | Shaparak did not respond | از شاپرک پاسخی دریافت نشد | retryable |
| 56 | MANA card ownership verification error | در تأیید مالک کارت با مانا خطا رخ داد | failed |
| 57 | Strong authentication identity lookup error | استعلام هویت دارنده کارت در احراز هویت قوی خطا داشت | failed |
| 62 | Callback URL outside the registered merchant domain | مسیر بازگشت به سایت در دامنه ثبت شده برای پذیرنده قرار ندارد | failed (config error) |
| 98 | Static password usage limit reached | سقف استفاده از رمز ایستا به پایان رسیده است | failed |
| 115 | Transaction not permitted | انجام این تراکنش برای شما مجاز نیست | failed |
| 116 | Card issuer unable to respond | صادرکننده کارت نمی‌تواند پاسخ دهد | retryable |
| 117 | Card issuer temporarily unable to respond | صادرکننده کارت موقتاً پاسخگو نیست | retryable |
| 211 | Device temporarily unable to perform this transaction | دستگاه فعلاً امکان انجام این تراکنش را ندارد | retryable |
| 995 | Customer ownership of card unverified | مالکیت کارت برای این مشتری تأیید نشد | failed |
| 997 | Destination system inactive | سامانه مقصد در وضعیت غیرفعال است | retryable |

Iranian-goods item codes in `CreditCardSaleResponseDetail` (V1.39, via draft). A failing item can fail the whole purchase; item `0` gives no payment confirmation:

| Item code | English | Outcome |
|---|---|---|
| 0 | Product-line data valid | pending until the sale is confirmed |
| 1 | Invalid product type code | failed |
| 2 | Invalid item amount | failed |
| 3 | Returned item missing from original purchase | failed |
| 4 | Return amount differs from original item amount | failed |
| 5 | Return quantity exceeds original purchase | failed |

Mapping notes: the manual does not say which codes are transient, so `retryable` and `pending` are judgment. Codes `412`-`414` are bill-payment codes and should not appear for sales. Where a code is verbatim from V1.39 only, the draft's table is the only source.

## 9. BNPL specifics

Not applicable. The Iranian-goods credit mode (6.2) is a card-payment variant with a distinct hosted page, not BNPL. (V1.39, via draft)

## 10. Gotchas

1. POST handoff: the engine contract returns `{ authority, redirectUrl }`, but the bank needs a form POST of `RefId` from the registered site. The web layer must render an auto-submitting POST form, or the contract must carry `method` and `fields`. A GET loses `RefId`. [src: V1.0 §2.4.1] [secondary: https://github.com/shetabit/multipay/blob/master/src/Drivers/Behpardakht/Behpardakht.php] V1.39 also checks `Referer`, so keep the browser referrer policy sending the origin. (V1.39, via draft)
2. Verify deadline differs by guide revision (15 vs 20 minutes). Unverified successful sales are reversed by the bank. A slow reconciler loses the sale. [src: V1.0 §2.4.2] [src: V1.1 §2.4.2]
3. Verify and settle are two calls; without settle money is not released. Plan on `bpVerifySettleRequest` only after confirming it on the live WSDL. [src: V1.0 §2.4.3]
4. Reversal window: 2 hours and pre-settle in V1.0/V1.1, 3 hours after verify in V1.39. After settle use refund. [src: V1.0 §2.4.5, §2.4.6]
5. Refund finality: V1.0 needs `bpRefundVerifyRequest`; V1.39 describes asynchronous refund with a companion inquiry. Do not resubmit while the outcome is pending. (V1.39, via draft)
6. `orderId` must be unique across `bpPayRequest` and `bpRefundRequest`. [src: V1.0 §2.3 item 10]
7. Shetabit derives `orderId` as `crc32(invoice uuid)`: a 32-bit value with collision risk. Use a monotonic or database-assigned number. [secondary: https://github.com/shetabit/multipay/blob/master/src/Drivers/Behpardakht/Behpardakht.php]
8. The callback is POST and unsigned. Match `RefId` and `SaleOrderId` to the stored attempt before verify. [src: V1.0 §2.5]
9. Server IP whitelisting: an unregistered IP gets `421`; breaks local dev and hosting changes. [src: V1.0 §2.1, §2.6]
10. Use a domain, not an IP, in `callBackUrl`; code `62` signals a domain mismatch. [src: V1.0 Table 1 notes] [secondary: https://github.com/shetabit/multipay/blob/master/src/Drivers/Behpardakht/Behpardakht.php]
11. Parameter names and the `RefId` value are case-sensitive. [src: V1.0 §2.3 note]
12. All SOAP responses are strings; pay and refund return `"code,value"`. Parse and trim. [src: V1.0 §2.4.1, §2.4.6]
13. Multipay disables TLS peer verification when the server protocol is `HTTP/2.0`. Do not copy it. [secondary: https://github.com/shetabit/multipay/blob/master/src/Drivers/Behpardakht/Behpardakht.php]
14. Multipay reverses immediately on any verify or settle code other than the exempt ones (`43`; `45`, `48`). Prefer inquiry before reversal when the outcome is unknown. [secondary: https://github.com/shetabit/multipay/blob/master/src/Drivers/Behpardakht/Behpardakht.php] (V1.39, via draft)
15. `FinalAmount` in the callback can differ from the requested amount on discount terminals, and no SOAP call attests the debit. (V1.39, via draft)
16. Redact credentials, encrypted national id and PAN, mobile, and card identifiers from logs. (V1.39, via draft)

## 11. Open questions

1. Verify deadline: 15 minutes (V1.0, V1.1) vs 20 minutes (V1.39). `conflict: unresolved`. Obtain the V1.39 PDF text and confirm the rule and its revision row. Until then verify within 15 minutes.
2. Reversal window: 2 h after pay, pre-settle (V1.0, V1.1) vs 3 h after verify (V1.39). `conflict: unresolved`. Also whether `SettleTime` extends it.
3. Amount currency: no readable primary text names Rial. Confirm in V1.39 §2.3 or with the bank.
4. Whether `bpVerifySettleRequest`, `bpRefundRequestV2`, `bpRefundToPANRequest`, `bpChargePayRequest`, `bpDynamicPayRequest` and `bpCumulativeDynamicPayRequest` exist on the live WSDL (all from V1.39 via draft). Whether `bpRefundVerifyRequest` and `bpRefundInquiryRequest` still exist. The WSDL timed out from both research hosts.
5. Refund lifecycle: how final refund status is read after a timeout, and whether refunds to non-Mellat cards work (V1.0 forbids, V1.39 adds `V2`).
6. Test environment: V1.39 mentions test pages and a changed test address (rev 1.34), but no URLs, credentials or cards.
7. `payerId` wire type (`long` vs `string`) and `localDate` timezone.
8. `mobileNo` (SOAP, identity checks) vs `MobileNo` (form, saved cards): confirm what each does. The adapter should omit both in v1.
9. `bpCumulativeDynamicPayRequest`: multipay uses it with plain pay fields, V1.39 requires the triple string. Which is right.
10. `Referer` requirement on startpay: V1.39 only. Confirm the failure mode.
11. Amount integrity: no server-side confirmation of the debited amount; confirm whether the token fixes the debit on discount terminals.
12. Inquiry response: which codes mean verified, settled or unpaid; whether a lost callback can be recovered by token or `orderId` alone.
13. `RefId` lifetime and min/max amount per terminal.
14. WSDL namespace, SOAPAction and element names (only a third-party plugin namespace is known).
15. The engine adapter contract (`redirectUrl: string`) cannot express a POST redirect. Decide how `request` returns form fields.

## 12. Sources

Primary, accessed 2026-12-12:

- https://sepidan.net/sites/default/files/content/gateways/Mellat_PGW_User_Manual_English_Ver%201.0.pdf (guide rev 1.0, Aug 2010; third-party copy of the bank document; re-read by reconciler)
- https://manuals.plus/m/3872a83d748b07ed1f5d17e5ba4cbcae72d862bbf7cc6801e2596d5a0c6e9d09.pdf (guide rev 1.1, May 2013, PDF created 2014; re-read by reconciler)
- https://www.scribd.com/document/1001735011/Mellat-PGW-Tech-Doc-Ver-1-39-Fa (Persian guide rev 1.39; body not readable by reconciler; only garbled revision table via https://www.scribd.com/embeds/1001735011/content)
- https://www.scribd.com/document/926986082/Mellat-PGW-Cumulative-Dynamic-Pay-User-Manual-Ver-1-4docx (cumulative dynamic pay guide rev 1.4; cited by draft, not read by reconciler)
- https://manuals.plus/m/6f6926fef4887841f1d5adfdc82ea137f20055eb3f7798af4e229c1df9943477 (Persian guide rev 1.2; returned 403 to the reconciler)
- https://bpm.shaparak.ir/pgwchannel/services/pgw?wsdl (production WSDL; timed out, not read)

Secondary, accessed 2026-12-12:

- https://github.com/shetabit/multipay/blob/master/src/Drivers/Behpardakht/Behpardakht.php (driver; behavior re-checked by reconciler)
- https://github.com/shetabit/multipay/blob/master/config/payment.php (URLs, `cumulativeDynamicPayStatus`)
- https://github.com/dizatech/behpardakht_ipg/blob/main/src/BehpardakhtIpg.php
- https://root.packagist.org/packages/dizatech/behpardakht_ipg (README: `FinalAmount`, 3 hours)
- https://github.com/common-repository/mellat-woocommerce/blob/main/class-wc-gateway-bankmellat.php (third-party plugin, SOAP namespace, form POST)
- https://github.com/mjedari/mellat-pay, https://github.com/GoFarsi/paygap/blob/main/providers/mellat/mellat.go (checked, no extra facts)

Leads not readable: https://www.scribd.com/document/810333146/Mellat-PGW-User-Manual-English-Ver-1-1, https://usermanual.wiki/Document/MellatPGWUserManualEnglishVer2011.1070616215.pdf. Provider site and portal (`behpardakht.com`, `my.behpardakht.com`) returned no content. No official provider GitHub org, WooCommerce plugin or Postman collection found.

## 13. Reconciliation log

| # | Conflict | Resolution | Settled by |
|---|---|---|---|
| 1 | Verify deadline: sonnet 15 min (V1.0), codex 20 min (V1.39, "rev 1.00 history") | `conflict: unresolved`. V1.0 and V1.1 both say 15 minutes (confirmed). V1.39 body unreadable; garbled revision row 0.99 shows `Verify`, `15`, `20`, consistent with a change. Adapter: verify within 15 min. Revision number in codex draft (1.00) not confirmed. | V1.0, V1.1 text; V1.39 partial |
| 2 | Reversal window: 2 h after pay, pre-settle (sonnet) vs 3 h after verify (codex) | `conflict: unresolved`, both kept. 2 h confirmed in V1.0, V1.1; 3 h only via draft and a dizatech README. | V1.0, V1.1 |
| 3 | Wire unit: sonnet "manual silent, IRR via integrations"; codex "IRR, V1.39 §2.3" | IRR. Primary text read (V1.0, V1.1) is silent; multipay's `convertAmountToRial` confirms Rial. V1.39 claim unverified. | multipay driver (secondary) |
| 4 | Redirect: POST form (both) | Settled: POST of `RefId`. V1.0/V1.1 "posted to" the URL; multipay `RedirectionForm` POST. | V1.0, multipay |
| 5 | `Referer` header requirement (codex only; cited V1.1) | Kept as V1.39-only. V1.1 text has no `Referer`; codex's V1.1 citation dropped. | V1.1 text (negative) |
| 6 | Hosts: sonnet says manuals use `pgws.../pgw.bpm.bankmellat.ir`; codex `bpm.shaparak.ir` | V1.0 names old hosts; V1.1 names `bpm.shaparak.ir` for the WSDL. Trust `bpm.shaparak.ir`. | V1.0, V1.1 |
| 7 | Sandbox: "not documented" (sonnet) vs "V1.39 lists a test service, no URL" (codex) | Both kept; URLs unknown. `conflict: unresolved` (open question 6). | none reachable |
| 8 | Verify `orderId`: manual says fresh value (sonnet) vs may equal `saleOrderId` (codex) | Use `orderId = saleOrderId`: multipay does it in production, V1.39 allows it. | multipay driver, V1.39 via draft |
| 9 | `payerId` type: `long` (V1.0/V1.1) vs `string` (V1.39) | Both recorded; `conflict: unresolved` (open question 7). | none |
| 10 | Mobile number location: SOAP `mobileNo` vs form `MobileNo` (sonnet saw drivers disagree) | Both exist with different roles per V1.39 (identity check vs saved cards); omit in v1. | V1.39 via draft, multipay |
| 11 | Callback: `CardHolderInfo` (V1.0/V1.1) vs `CardHolderPan` (V1.39, multipay) | Union; `CardHolderInfo` legacy. `FinalAmount` and `CreditCardSaleResponseDetail` added from V1.39. | V1.1 Table 9, multipay |
| 12 | Operation set: sonnet has `bpRefundVerifyRequest`, `bpRefundInquiryRequest`; codex has `bpVerifySettleRequest`, `bpChargePayRequest`, `bpDynamicPayRequest`, `bpRefundRequestV2`, `bpRefundToPANRequest`, full `bpCumulativeDynamicPayRequest` | Union kept. V1.0 refund verify/inquiry confirmed in text; V1.1 text omits all refund methods though it says "8 methods". Existence in V1.39 `conflict: unresolved`. | V1.0, V1.1 |
| 13 | Cumulative dynamic: "not documented" (sonnet) vs documented (codex) | Codex wins (V1.39 plus separate rev 1.4 guide, via draft); multipay's usage noted as a discrepancy. | draft citation |
| 14 | Multipay on verify `43`: sonnet "continues", codex "throws and does not settle" | Codex right. Driver skips reversal on 43 then throws. Sonnet statement dropped. | multipay driver (re-read) |
| 15 | Code table: codex adds 20, 26-30, 36-39, 56, 57, 115-117, 211, 995, 997 and item codes; sonnet adds Persian text for old codes and marks 62/98 secondary | Union. 62 and 98 also in V1.39 per draft. Code list in V1.0 and V1.1 verified row by row (same 49 codes). Persian for new codes is paraphrase. | V1.0, V1.1 Table 10 |
| 16 | Outcome mappings differ: 31 (failed vs retryable), 44/47 (failed vs pending), 45 (already-verified vs paid), 48 (failed vs cancelled), 112/113 (failed vs retryable), 415 (cancelled vs failed), 0 context | Chosen as shown in section 8. Judgment calls, not primary facts. | reference judgment |
| 17 | Auto-settle after 180/360 min and `SettleTime` (codex only) | Kept, marked V1.39 via draft. | draft |
| 18 | `localDate` example `20101008` (V1.0) vs `20091008` (V1.39 draft) | No effect; format `YYYYMMDD`. | none needed |
| 19 | Codex cited V1.1 for facts V1.1 text lacks (`Referer`, `bpm.shaparak.ir` redirect, payer string) | Citations corrected where V1.1 text contradicts or omits them. | V1.1 text |
