# Behpardakht Mellat gateway reference

- Slug: `behpardakht` · Kind: direct bank PSP
- Researched: 2026-12-12 · Primary docs: "Mellat Bank Payment Gateway, User Guide", Revision 1.0, August 2010, English PDF (a copy hosted by a third party, see section 12). The bank distributes the current guide to merchants only. · API version: SOAP service `pgw` (no version number exposed); manual revision 1.0 (Aug 2010) was the only revision read in full.

Source labels used below:

- `[src: <url>]` = the manual copy (`Mellat_PGW_User_Manual_English_Ver 1.0.pdf`), a copy of the bank's own document. It is a primary source by content, but it is old and the host is not the bank. Treat every fact as "documented in 2010".
- `[secondary: <url>]` = open-source integrations. They reflect the live service as of their last commit.

## 1. Summary

Flow: SOAP `bpPayRequest` returns `"0,<RefId>"` -> browser POSTs `RefId` to `startpay.mellat` -> bank POSTs the result (`ResCode`, `SaleOrderId`, `SaleReferenceId`, ...) to the merchant `callBackUrl` -> merchant calls SOAP `bpVerifyRequest`, then `bpSettleRequest`. [src: manual 2.4.1-2.4.3]
Wire unit: the manual does not name the currency of `amount`. Integrations treat it as Rial (IRR). [secondary: https://github.com/shetabit/multipay/blob/master/src/Drivers/Behpardakht/Behpardakht.php]
Gotcha: an unverified payment is reversed by the bank after 15 minutes, and unsettled money never reaches the merchant account. Verify and settle are two separate calls, and both must succeed. [src: manual 2.4.2, 2.4.3]
Second gotcha: calls are IP-whitelisted. The merchant's server IP must be registered with the bank, or calls fail (code `421`). [src: manual 2.1, 2.6]

## 2. Environments

- Production SOAP WSDL: `https://bpm.shaparak.ir/pgwchannel/services/pgw?wsdl`. [secondary: https://github.com/shetabit/multipay/blob/master/config/payment.php] [secondary: https://github.com/dizatech/behpardakht_ipg/blob/main/src/BehpardakhtIpg.php]
- Production redirect page: `https://bpm.shaparak.ir/pgwchannel/startpay.mellat`. [secondary: https://github.com/shetabit/multipay/blob/master/config/payment.php]
- Hosts in the 2010 manual differ: WSDL `https://pgws.bpm.bankmellat.ir/pgwchannel/services/pgw?wsdl`, redirect `https://pgw.bpm.bankmellat.ir/pgwchannel/startpay.mellat`. [src: manual 2.3, 2.4.1] The reference trusts the `bpm.shaparak.ir` hosts: three independent integrations use them, and the manual hosts are 16 years old. Confirm with the bank.
- The manual's section 2.2 lists WSDL links but the extracted copy shows only the "Operational Server" line. Whether the manual names a test server is not visible in this copy.
- Sandbox: not documented (searched: manual rev 1.0 text, shetabit/multipay config and driver, dizatech/behpardakht_ipg, mjedari/mellat-pay README, web search for an official test environment). Third-party fake gateways exist (leads only, not the bank's) and are not a substitute.
- I could not fetch the live WSDL from the research host (connection timed out), so operation signatures below come from the manual and from integrations, not from the WSDL itself. The service appears reachable only from whitelisted or Iranian IPs; this is an inference, not documented.
- Prerequisite: the merchant's host IP addresses must be officially registered with Mellat, and ports 443 and 80 must be open. [src: manual 2.1]

## 3. Credentials

| Name | Format | Secret | Where obtained |
|---|---|---|---|
| `terminalId` | long (number) | no | Issued by the bank per merchant terminal. [src: manual 2.3 item 1, Table 1] |
| `userName` | string | no (treat as sensitive) | Terminal username issued by the bank. [src: manual Table 1] |
| `userPassword` | string | yes | Terminal password issued by the bank. [src: manual Table 1] |
| `payerId` | long, default `0` | no | Only for merchants who have a payer id on their bank account; otherwise send `0`. [src: manual Table 1 notes] |

Registered server IPs are bank-side configuration, not an adapter credential. [src: manual 2.1]
Obtaining credentials: not documented (searched: manual). It happens through a contract with the bank.

## 4. Authentication

Every SOAP call carries `terminalId`, `userName`, `userPassword` in the request body. There is no header, token or OAuth. [src: manual Tables 1-8] Callers are also checked by source IP (section 2). [src: manual 2.1]
The callback from the bank carries no signature or secret in the documented parameters, so its contents are trusted only after `bpVerifyRequest`. [src: manual 2.4.2, Table 9]
The 2010 manual has no HMAC/signature scheme. Newer revisions: not documented (searched: third-party integrations, shetabit driver).

## 5. Money

- Wire unit: not stated in the manual. The manual's own example is `amount = 1` (Table 1). [src: manual Table 1] The shetabit driver converts to Rial before sending, so the wire unit is **IRR**. [secondary: https://github.com/shetabit/multipay/blob/master/src/Drivers/Behpardakht/Behpardakht.php]
- Type: `long`, integer. [src: manual Table 1]
- Minimum and maximum amount: not documented (searched: manual, shetabit driver). Code `25` means "Invalid Amount" and code `19` means "Exceeds Withdrawal Amount Limit". [src: manual 2.6]
- Merchant-side fees: not documented (searched: manual).
- Refund amount (`refundAmount`) is a `long` "to be refunded from original sale amount". [src: manual Table 6]
- Callback amount: the manual's callback table has no amount field. [src: manual Table 9] One integration reads a `FinalAmount` callback field and compares it to the requested amount. [secondary: https://root.packagist.org/packages/dizatech/behpardakht_ipg] The adapter must compare against its own stored amount; see section 11.

## 6. Operations

All operations are SOAP methods on one service. Content type: SOAP 1.1 over HTTPS (XML), endpoint from the WSDL. [src: manual 1] `return` is a string. Parameter names are case-sensitive. [src: manual 2.3 note] The WSDL's target namespace and SOAP action values are not documented (searched: manual; live WSDL unreachable).

Common request fields on every method: `terminalId` (long), `userName` (string), `userPassword` (string). [src: manual Tables 1-8]

### 6.1 Eligibility

Not applicable (not BNPL).

### 6.2 `bpPayRequest` (token or request)

Initiates a transaction. The bank validates terminal and transaction and returns an encrypted hash reference. [src: manual 2.4.1]

| Field | Type | Required | Constraint / meaning |
|---|---|---|---|
| `orderId` | long | yes | Merchant order id. Must be unique per `bpPayRequest` call, and unique across `bpPayRequest` and `bpRefundRequest`. [src: manual 2.3 item 10, Table 1 note] |
| `amount` | long | yes | Order amount. |
| `localDate` | string | yes | Merchant local date, example `"20101008"` (`Ymd`). |
| `localTime` | string | yes | Merchant local time, example `"102003"` (`His`). |
| `additionalData` | string | yes | Any text, 1000 character limit. |
| `callBackUrl` | string | yes | URL the customer returns to. Use a domain, not an IP. |
| `payerId` | long | yes | `0` unless the merchant has a payer id. |

Optional mobile number: one integration sends `mobileNo` in `bpPayRequest` as `98` + last 9 digits, to pre-fill the customer's card data on the gateway page. [secondary: https://github.com/dizatech/behpardakht_ipg/blob/main/src/BehpardakhtIpg.php] Another sends `MobileNo` as a form field in the redirect POST, not in the SOAP call. [secondary: https://github.com/shetabit/multipay/blob/master/src/Drivers/Behpardakht/Behpardakht.php] The two disagree on where the field goes (SOAP vs redirect form) and on its case. Neither is in the manual. The reference trusts neither until confirmed (section 11). The adapter should leave it out in v1.

Response: a string. Success is `"0,<RefId>"`, example `0, AF82041a2Bf6989c7fF9`; the two values are comma separated and `RefId` is case-sensitive. Errors are a bare response code (for example `21`). [src: manual 2.4.1, Table 1 notes] Parse by splitting on `,` and trimming. Observed handling in integrations: first element must equal `'0'`, second is the token. [secondary: shetabit driver]

Example request (field values from the manual's example column): `terminalId=1234, userName="User", userPassword="******", orderId=10, amount=1, localDate="20101008", localTime="102003", additionalData="Have 3 items in basket", callBackUrl="http://www.mysite.com/myfolder/callbackmellat.aspx", payerId=0`. [src: manual Table 1]
Example response: `0, AF82041a2Bf6989c7fF9`. [src: manual 2.4.1]

Idempotency: a repeated `orderId` is refused with code `41` ("Duplicate Order Id"). [src: manual 2.6, Table 1 note] Use a fresh `orderId` per attempt.
Deadline: how long the `RefId` stays valid before redirect: not documented (searched: manual).

Related variant: shetabit calls `bpCumulativeDynamicPayRequest` instead of `bpPayRequest` when a `cumulativeDynamicPayStatus` setting is on, with the same field set. [secondary: https://github.com/shetabit/multipay/blob/master/src/Drivers/Behpardakht/Behpardakht.php] It is absent from the manual and from the other integrations read. Its fields, redirect and settle semantics: not documented (searched: manual, shetabit driver, dizatech driver, mjedari/mellat-pay README).

### 6.3 Redirect

Browser sends an HTML form POST to `https://bpm.shaparak.ir/pgwchannel/startpay.mellat` with one field `RefId` = the token from 6.2. [src: manual 2.4.1] [secondary: https://github.com/shetabit/multipay/blob/master/src/Drivers/Behpardakht/Behpardakht.php, https://root.packagist.org/packages/dizatech/behpardakht_ipg] GET is not documented. The adapter returns `{ authority: RefId, redirectUrl: startpay.mellat }` and the web layer must render an auto-submitting POST form, since a plain redirect URL cannot carry a POST body. Flag this against the contract in section 11.

### 6.4 Callback

See section 7.

### 6.5 `bpVerifyRequest` (verify)

Called after the callback with `ResCode = 0`. [src: manual 2.4.2]

| Field | Type | Required | Meaning |
|---|---|---|---|
| `orderId` | long | yes | Order identifier of this call (the manual's example uses a new value, `11`). |
| `saleOrderId` | long | yes | `orderId` of the original pay request. |
| `saleReferenceId` | long | yes | `SaleReferenceId` from the callback. |

Response: string, a response code. `0` = verified. [src: manual 2.4.2, Table 10]
Idempotency: a second call returns `43` ("Duplicate Verify"). [src: manual 2.6] Integrations treat `43` as already verified and continue. [secondary: https://github.com/shetabit/multipay/blob/master/src/Drivers/Behpardakht/Behpardakht.php, https://github.com/dizatech/behpardakht_ipg/blob/main/src/BehpardakhtIpg.php]
Deadline: if the merchant does not verify within **15 minutes**, the bank reverses the transaction automatically and refunds the card holder. [src: manual 2.4.2]
Conflict on `orderId`: the manual's example gives `orderId` a new unique value (`11`) distinct from `saleOrderId` (`10`). [src: manual Table 2] Shetabit and dizatech pass `SaleOrderId` as `orderId` too. [secondary: shetabit driver `prepareVerificationData`] The reference trusts the manual wording ("Order Identifier") but notes the integrations work in production with the same value. See section 11.
Failure handling seen in integrations: on a verify code other than `0` and `43`, shetabit calls `bpReversalRequest`. [secondary: shetabit driver] This is not in the manual.

### 6.6 `bpSettleRequest` (settle/confirm)

Settles an already verified transaction "at any time". Settle is what moves money to the merchant account. [src: manual 2.4.3]

Fields: `orderId`, `saleOrderId`, `saleReferenceId`, same shape as 6.5. [src: manual Table 3]
Response: string response code; `0` = settled. [src: manual 2.4.3]
Idempotency: second call: `45` ("Transaction Has Been Settled"). Shetabit treats `45` and `48` as non-failures and skips reversal. [secondary: shetabit driver]
Deadline: "at any time" after verify. [src: manual 2.4.3] Whether a reversal window (2 h, see 6.8) closes at settle: the manual says only non-settled sales can be reversed. [src: manual 2.4.5]
Pitfall: dizatech's `settleRequest` calls `bpVerifyRequest`, not `bpSettleRequest`. It looks like a copy-paste bug and is not evidence for the wire protocol. [secondary: https://github.com/dizatech/behpardakht_ipg/blob/main/src/BehpardakhtIpg.php]
Adapter contract: `verify` must call verify then settle, per section 10 of the engine spec.

### 6.7 `bpInquiryRequest` (inquiry)

Gets the status of a sale and its verify, "at any time". The manual says to call it only when the merchant does not know the verify result. [src: manual 2.4.4]

Fields: `orderId`, `saleOrderId`, `saleReferenceId`. [src: manual Table 4]
Response: string response code. Which code means "verified", "settled" or "not paid" is not documented (searched: manual Table 10 and 2.4.4). `bpInquiryRequest` needs `saleReferenceId`, which exists only after a successful callback, so inquiry cannot recover a payment whose callback never arrived. This is an inference from the field list.
Not present in the shetabit or dizatech drivers.

### 6.8 `bpReversalRequest` (reverse)

Cancels a payment and charges the card holder back, for merchants who decide not to deliver. [src: manual 2.4.5]

Fields: `orderId`, `saleOrderId`, `saleReferenceId`. [src: manual Table 5]
Response: string response code. [src: manual 2.4.5]
Deadline: only a **non-settled** transaction, and only **up to 2 hours** after the pay transaction. [src: manual 2.4.5]
Idempotency: a repeat returns `48` ("Transaction Has Been Reversed"). [src: manual 2.6]
One integration describes refunding "within 3 hours" and implements its `refundRequest` with `bpReversalRequest`. [secondary: https://root.packagist.org/packages/dizatech/behpardakht_ipg] The manual says 2 hours. The reference trusts the manual.

### 6.9 `bpRefundRequest` (refund)

Full or partial refund of a **settled** transaction. [src: manual 2.4.6]

| Field | Type | Required | Meaning |
|---|---|---|---|
| `orderId` | long | yes | New unique order id (unique across `bpPayRequest` and `bpRefundRequest`). |
| `saleOrderId` | long | yes | Original pay `orderId`. |
| `saleReferenceId` | long | yes | Sale reference id. |
| `refundAmount` | long | yes | Amount to refund from the original sale. |

Response: string. Success is `"0,<refundReferenceId>"`, example `0, 45111111`; errors are a bare code. [src: manual 2.4.6]
Constraint: because of Shetab limits, only holders of Mellat cards can be refunded; other banks' cards cannot. [src: manual 2.4.6] Refund can be done "at any time after" the payment, only on settled transactions. [src: manual 2.4.6]
Must be finalized by `bpRefundVerifyRequest` (6.10). [src: manual 2.4.7]
Idempotency: not documented (searched: manual). The unique `orderId` rule implies a repeat with the same `orderId` fails with `41`; this is an inference.

### 6.10 `bpRefundVerifyRequest` (refund finalize)

"Merchant must verify refund request to finalize the refund transaction." [src: manual 2.4.7]
Fields: `orderId` (long), `refundOrderId` (long, the `orderId` of the refund request), `refundReferenceId` (long, from the refund response). [src: manual Table 7]
Response: string response code. [src: manual 2.4.7]
Idempotency and deadline: not documented (searched: manual).

### 6.11 `bpRefundInquiryRequest` (refund status)

Gets the status of a refund verify, "at any time". Fields: `orderId`, `refundOrderId`, `refundReferenceId`. [src: manual 2.4.8, Table 8] Response: string response code. [src: manual 2.4.8]

### 6.12 Cancel, update

Not offered. `bpReversalRequest` (6.8) is the only cancel. There is no partial update.

### 6.13 Newer REST variant

No REST or JSON API found. Searched: web search for "behpardakht REST API", the manual, shetabit driver, dizatech, mjedari/mellat-pay README, Go clients. Not documented. The manual says the platform is "XML + HTTPS" web services. [src: manual 1]

## 7. Callback

The browser returns to `callBackUrl` by **POST** (form-encoded). [src: manual 2.5 "posted back"]

| Parameter | Meaning |
|---|---|
| `RefId` | The token returned by `bpPayRequest`. |
| `ResCode` | Result code of the payment. `0` = approved. Other values per section 8. |
| `SaleOrderId` | The `orderId` used in `bpPayRequest`. |
| `SaleReferenceId` | Reference number generated by the bank for a successful sale. It is "the main transaction identifier in consequent method calls". [src: manual 2.3 item 12] |
| `CardHolderInfo` | One-way-encrypted PAN of the card holder. |

[src: manual Table 9] The manual's Table 9 copy has wrong descriptions for `RefId` ("Merchant Terminal Identifier") and `ResCode` ("Merchant Username"); these are evident copy-paste errors and the reference ignores them.
Other fields seen in integrations: `CardHolderPan` (masked card number) [secondary: shetabit driver] and `FinalAmount` [secondary: https://root.packagist.org/packages/dizatech/behpardakht_ipg]. Neither is in the manual, so both are optional in `parseCallback`.

Success vs cancel: `ResCode = 0` means paid pending verify. `17` = customer cancelled. Anything else is a failure. [src: manual 2.6]
Trusted only after `bpVerifyRequest`: everything. The callback is unsigned. Match `RefId` to the stored authority and `SaleOrderId` to the stored `orderId`. A user can post a forged callback with `ResCode=0`. Verify rejects an unknown `saleReferenceId` (`44`/`42`).
Query string vs body: the response also may include a query string on the merchant URL; not documented.
Merchants "should display the right message according to returned ResCode". [src: manual 2.4.2]
Callback may be absent when the customer closes the browser; in that case the bank has no verify to wait for, and the payment expires on its side. Timing: not documented (searched: manual).

## 8. Status and error codes

Codes and English meanings are the manual's Table 10. [src: manual 2.6] Persian messages come from shetabit/multipay's `translateStatus` and dizatech's `getMessage`; the manual has none. [secondary: https://github.com/shetabit/multipay/blob/master/src/Drivers/Behpardakht/Behpardakht.php] [secondary: https://github.com/dizatech/behpardakht_ipg/blob/main/src/BehpardakhtIpg.php] Adapter outcomes are the reference's mapping, not from the bank.

| Code | English (manual) | Persian (integrations) | Outcome |
|---|---|---|---|
| 0 | Transaction Approved | تراکنش با موفقیت انجام شد | paid (after verify and settle both return 0) |
| 11 | Invalid Card Number | شماره کارت نامعتبر است | failed |
| 12 | No Sufficient Funds | موجودی کافی نیست | failed |
| 13 | Incorrect Pin | رمز نادرست است | failed |
| 14 | Allowable Number Of Pin Tries Exceeded | تعداد دفعات وارد کردن رمز بیش از حد مجاز است | failed |
| 15 | Card Not Effective | کارت نامعتبر است | failed |
| 16 | Exceeds Withdrawal Frequency Limit | دفعات برداشت وجه بیش از حد مجاز است | failed |
| 17 | Customer Cancellation | کاربر از انجام تراکنش منصرف شده است | cancelled |
| 18 | Expired Card | تاریخ انقضای کارت گذشته است | failed |
| 19 | Exceeds Withdrawal Amount Limit | مبلغ برداشت وجه بیش از حد مجاز است | failed |
| 111 | No Such Issuer | صادر کننده کارت نامعتبر است | failed |
| 112 | Card Switch Internal Error | خطای سوییچ صادر کننده کارت | failed |
| 113 | Issuer Or Switch Is Inoperative | پاسخی از صادر کننده کارت دریافت نشد | failed |
| 114 | Transaction Not Permitted To Card Holder | دارنده کارت مجاز به انجام این تراکنش نیست | failed |
| 21 | Invalid Merchant | پذیرنده نامعتبر است | failed (config error) |
| 23 | Security Violation | خطای امنیتی رخ داده است | failed |
| 24 | Invalid User Or Password | اطلاعات کاربری پذیرنده نامعتبر است | failed (config error) |
| 25 | Invalid Amount | مبلغ نامعتبر است | failed |
| 31 | Invalid Response | پاسخ نامعتبر است | failed |
| 32 | Format Error | فرمت اطلاعات وارد شده صحیح نمی‌باشد | failed |
| 33 | No Investment Account | حساب نامعتبر است | failed |
| 34 | System Internal Error | خطای سیستمی | retryable |
| 35 | Invalid Business Date | تاریخ نامعتبر است | failed |
| 41 | Duplicate Order Id | شماره درخواست تکراری است | failed (use a new `orderId`; retryable at attempt level) |
| 42 | Sale Transaction Not Found | تراکنش Sale یافت نشد | failed |
| 43 | Duplicate Verify | قبلا درخواست Verify داده شده است | already-verified |
| 44 | Verify Transaction Not Found | درخواست Verify یافت نشد | failed (on settle: verify first) |
| 45 | Transaction Has Been Settled | تراکنش Settle شده است | already-verified (settle done) |
| 46 | Transaction Has Not Been Settled | تراکنش Settle نشده است | pending |
| 47 | Settle Transaction Not Found | تراکنش Settle یافت نشد | failed |
| 48 | Transaction Has Been Reversed | تراکنش Reverse شده است | failed (money returned) |
| 49 | Refund Transaction Not Found | not in integrations (searched: shetabit, dizatech) | failed |
| 412 | Bill Digit Incorrect | شناسه قبض نادرست است | failed |
| 413 | Payment Digit Incorrect | شناسه پرداخت نادرست است | failed |
| 414 | Bill Organization Not Valid | سازمان صادر کننده قبض نامعتبر است | failed |
| 415 | Session Timeout | زمان جلسه کاری به پایان رسیده است | cancelled (customer session expired; treat as not paid) |
| 416 | Data Access Exception | خطا در ثبت اطلاعات | retryable |
| 417 | Payer Id Is Invalid | شناسه پرداخت کننده نامعتبر است | failed (config error) |
| 418 | Customer Not Found | اشکال در تعریف اطلاعات مشتری | failed |
| 419 | Try Count Exceeded | تعداد دفعات ورود اطلاعات از حد مجاز گذشته است | failed |
| 421 | Invalid IP | IP نامعتبر است | failed (config error: server IP not whitelisted) |
| 51 | Duplicate Transmission | تراکنش تکراری است | pending |
| 54 | Original Transaction Not Found | تراکنش مرجع موجود نیست | failed |
| 55 | Invalid Transaction | تراکنش نامعتبر است | failed |
| 61 | Error In Settle | خطا در واریز | retryable (re-call settle, then inquire) |

Codes in integrations but not in the manual (secondary only):

| Code | Persian | Outcome |
|---|---|---|
| 62 | مسیر بازگشت به سایت در دامنه ثبت شده برای پذیرنده قرار ندارد (callback URL not on the merchant's registered domain) | failed (config error) [secondary: shetabit driver, dizatech] |
| 98 | سقف استفاده از رمز ایستا به پایان رسیده است (static-password usage limit reached) | failed [secondary: shetabit driver, dizatech] |

Notes on mapping: the "retryable" and "pending" rows are the reference's judgment; the manual does not say which codes are transient. Codes `412`-`414` look like bill-payment codes and should not appear for sales. Code `46` is only meaningful on inquiry, and the manual does not say so.

## 9. BNPL specifics

Not applicable.

## 10. Gotchas

1. Three-step payment: verify, then settle, are separate SOAP calls. Without settle the money is not released to the merchant account. [src: manual 2.4.3] Verify alone does not finish the payment; the adapter must treat `verify` + `settle` as one `verify` step. [secondary: shetabit driver does both in order]
2. 15-minute auto-reversal: unverified successful payments are refunded to the card holder by the bank. A reconciler that is slow loses the sale. [src: manual 2.4.2]
3. Reversal window is only 2 hours and only before settle. After settle use refund (settled sales only, Mellat cards only). [src: manual 2.4.5, 2.4.6]
4. Refund needs a second call (`bpRefundVerifyRequest`) to finalize. [src: manual 2.4.7]
5. `orderId` must be unique across `bpPayRequest` and `bpRefundRequest`. The pay, verify, settle, inquiry, reversal and refund calls each carry their own `orderId` in the manual's examples. [src: manual 2.3 item 10, Tables 2-6]
6. Shetabit derives `orderId` as `crc32(invoice uuid)`. This gives a 32-bit number; collisions are possible. A `long` field accepts a 64-bit value. [secondary: shetabit driver] The adapter should use a monotonic or database-assigned numeric id instead.
7. The merchant callback is POST, not GET, and unsigned. [src: manual 2.5]
8. The redirect must be a POST form with `RefId`. A `RefId` in a GET URL is not documented. [src: manual 2.4.1]
9. Server IP whitelisting: calls from an unregistered IP fail with `421`. This breaks local development and any change of hosting IP. [src: manual 2.1, 2.6]
10. Use a domain, not an IP, in `callBackUrl`. [src: manual Table 1 notes] Code `62` signals the domain is not the one registered for the merchant. [secondary: shetabit driver]
11. All parameter names are case-sensitive, and the `RefId` value is case-sensitive. [src: manual 2.3 note, Table 1 notes]
12. All SOAP responses are strings; pay and refund responses are `"code,value"`. Parse and trim. [src: manual 2.4.1, 2.4.6]
13. Shetabit disables TLS peer verification when the server protocol is `HTTP/2.0`. Do not copy this. [secondary: shetabit driver `client()`]
14. The manual's Table 9 (callback) has wrong column descriptions for two fields (section 7).
15. Another integration's `settleRequest` calls verify by mistake (section 6.6); do not use it as a reference. [secondary: dizatech]

## 11. Open questions

1. Current official manual revision: a 2013 revision 1.1 exists on Scribd, and a 2011 version on usermanual.wiki. They were not readable here. Obtain the current PDF from the bank and diff against this reference.
2. Amount wire unit: confirm Rial in the current manual. The 2010 manual is silent.
3. Whether `orderId` on verify/settle/inquiry must be a new unique number (manual) or may equal `saleOrderId` (integrations).
4. Where the optional mobile number goes: `mobileNo` in `bpPayRequest` (dizatech) or `MobileNo` in the redirect form (shetabit), and what it does.
5. `bpCumulativeDynamicPayRequest`: purpose, fields, and settlement behaviour. Not in the manual.
6. Inquiry response: which codes mean verified, settled, or unpaid.
7. Callback fields `FinalAmount` and `CardHolderPan`: present on the live service? Compare `FinalAmount` with the stored amount. If absent, the amount can only be checked by us.
8. Sandbox or test terminal: does the bank provide one, and how does the merchant get it.
9. Minimum and maximum amount per terminal, and `additionalData` effects.
10. Idempotency of `bpRefundRequest` and `bpRefundVerifyRequest`, and the refund time window.
11. Whether a `RefId` expires if the customer never reaches the gateway page.
12. WSDL namespace, SOAP action and exact element names (the WSDL was unreachable from the research host). A SOAP adapter without a client library needs these.
13. Whether the live service still exposes `pgw` on `pgws.bpm.bankmellat.ir`.
14. The adapter contract (`redirectUrl: string`) cannot express a POST redirect. Decide how `request` returns the form fields (for example `redirectUrl` plus a `method` and `fields`).

## 12. Sources

Primary (copy of the bank's manual), accessed 2026-12-12:

- https://sepidan.net/sites/default/files/content/gateways/Mellat_PGW_User_Manual_English_Ver%201.0.pdf (Revision 1.0, August 2010; read in full)

Leads not readable or not read (title or snippet only), accessed 2026-12-12:

- https://www.scribd.com/document/810333146/Mellat-PGW-User-Manual-English-Ver-1-1 (revision 1.1, May 2013 per search snippet; page body unreadable)
- https://usermanual.wiki/Document/MellatPGWUserManualEnglishVer2011.1070616215.pdf (redirects to manuals.plus, returned 403)

Secondary, accessed 2026-12-12:

- https://github.com/shetabit/multipay/blob/master/src/Drivers/Behpardakht/Behpardakht.php (driver source, read in full)
- https://github.com/shetabit/multipay/blob/master/config/payment.php (URLs, `cumulativeDynamicPayStatus`, default currency)
- https://github.com/dizatech/behpardakht_ipg/blob/main/src/BehpardakhtIpg.php (driver source, read in full)
- https://root.packagist.org/packages/dizatech/behpardakht_ipg (README: callback fields, `FinalAmount`, 3 hours)
- https://github.com/mjedari/mellat-pay (README: optional mobile only)
- https://github.com/GoFarsi/paygap/blob/main/providers/mellat/mellat.go (confirms WSDL URL only)
- https://es.wordpress.org/plugins/bank-mellat/ (checked: not an official plugin, no technical content)

Not reached: `https://bpm.shaparak.ir/pgwchannel/services/pgw?wsdl` (timed out from the research host). No official provider GitHub org, official WooCommerce plugin or Postman collection was found.
