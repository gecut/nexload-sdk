# Zarinpal gateway reference

- Slug: `zarinpal` · Kind: intermediary IPG
- Researched: 2026-12-12 (reconciled 2026-12-12) · Primary docs: https://www.zarinpal.com/docs/paymentGateway/ , https://www.zarinpal.com/docs/apiDocs/ · API version: REST `v4` (path `/pg/v4/payment/*.json`); refund uses GraphQL `v4` (`/api/v4/graphql`)

## 1. Summary
Flow: `POST request.json` returns `authority` -> redirect browser to `https://payment.zarinpal.com/pg/StartPay/<authority>` -> buyer returns to `callback_url?Authority=...&Status=OK|NOK` -> `POST verify.json` (only when `Status=OK`) with the amount. [src: https://www.zarinpal.com/docs/paymentGateway/connectToGateway.html]
Wire unit: `amount` is an integer. `request` takes optional `currency` (`IRR` or `IRT`); the REST pages never state the default, the Node SDK request guide says `IRR`. `verify` has no `currency` field and labels `amount` "in Rial". Always send `currency: "IRR"` on request and the same IRR integer on verify. [src: https://www.zarinpal.com/docs/paymentGateway/moreFeatures/currency.html] [src: https://www.zarinpal.com/docs/paymentGateway/connectToGateway.html] [src: https://www.zarinpal.com/docs/sdk/nodejs/method/request]
Gotcha: verify returns `100` on the first success and `101` on every later call; both mean paid (`101` = `already-verified`). With manual verification (`auto_verify=false` or panel setting) a payment not verified "in the allowed window" is not finalized and the money returns to the buyer. The window length is not documented. [src: https://www.zarinpal.com/docs/paymentGateway/connectToGateway.html] [src: https://www.zarinpal.com/docs/paymentGateway/moreFeatures/session-validation.html]

## 2. Environments
- Production: `https://payment.zarinpal.com/pg/v4/payment/<method>.json`; StartPay at `https://payment.zarinpal.com/pg/StartPay/<authority>`. [src: https://www.zarinpal.com/docs/paymentGateway/connectToGateway.html]
- Sandbox: replace host `payment.zarinpal.com` with `sandbox.zarinpal.com`. The sandbox page gives only this domain swap. [src: https://www.zarinpal.com/docs/paymentGateway/sandBox.html]
- Sandbox paths `https://sandbox.zarinpal.com/pg/v4/payment/request.json`, `.../verify.json`, StartPay `https://sandbox.zarinpal.com/pg/StartPay/<authority>` confirmed by [secondary: https://raw.githubusercontent.com/shetabit/multipay/master/config/payment.php] and by the official Node SDK [src: https://raw.githubusercontent.com/ZarinPal/ZarinPal-node-SDK/main/src/Zarinpal.ts] [src: https://raw.githubusercontent.com/ZarinPal/ZarinPal-node-SDK/main/src/resources/Payments.ts].
- Sandbox merchant id: any arbitrary UUID. No real charge. Every sandbox authority starts with `S`. [src: https://www.zarinpal.com/docs/paymentGateway/sandBox.html]
- Sandbox test cards, test amounts, feature parity (inquiry, unVerified, reverse, cart_data, card_pan): not documented (searched: sandBox.html, Node SDK Zarinpal.ts).
- Disagreement: multipay uses `api.zarinpal.com` (API) and `www.zarinpal.com` (StartPay). [secondary: https://github.com/shetabit/multipay/blob/master/config/payment.php] Reference trusts the primary docs and the official SDK (`payment.zarinpal.com` for both).
- GraphQL (refund, reports): `https://next.zarinpal.com/api/v4/graphql/`; no sandbox documented (searched: apiDocs index). [src: https://www.zarinpal.com/docs/apiDocs/]

## 3. Credentials
| Name | Format | Secret | Source |
|---|---|---|---|
| `merchantId` | 36-char UUID string (official SDK validator: lowercase hex 8-4-4-4-12) | Treat as secret: it alone authenticates body-auth calls. Provider secrecy classification not documented (searched: paymentGateway index, connectToGateway). | Zarinpal panel, terminal (gateway) settings [src: https://www.zarinpal.com/docs/paymentGateway/] [src: https://raw.githubusercontent.com/ZarinPal/ZarinPal-node-SDK/main/src/utils/Validator.ts] |
| Server egress IP | IP | No | Register the main server IP in terminal settings; reverse requires it. [src: https://www.zarinpal.com/docs/paymentGateway/moreFeatures/reverse.html] |
| Registered terminal domain | domain | No | `callback_url` must match it (`-14`). Port/subdomain matching rules not documented (searched: paymentGateway index, errorList). [src: https://www.zarinpal.com/docs/paymentGateway/errorList.html] |
| `accessToken` (refund only) | OAuth JWT | Yes | OAuth flow, section 4. [src: https://www.zarinpal.com/docs/apiDocs/auth.html] |
| `clientId`, `clientSecret` (refund only) | int, string | `clientSecret` yes | "get from Zarinpal support" [src: https://www.zarinpal.com/docs/apiDocs/auth.html] |
| `sandbox` flag | boolean | No | adapter config |

Suggested zod: `{ merchantId: uuid, sandbox?: boolean }`. Refund credentials are optional; unnecessary if refunds stay manual (engine spec 7.7).

## 4. Authentication
- REST v4 payment calls (`request`, `verify`, `inquiry`, `reverse`, `unVerified`, `feeCalculation`): no auth header. `merchant_id` goes in the JSON body. Headers: `Content-Type: application/json`, `Accept: application/json`. [src: https://www.zarinpal.com/docs/paymentGateway/moreFeatures/reverse.html] [src: https://raw.githubusercontent.com/ZarinPal/ZarinPal-node-SDK/main/src/Zarinpal.ts]
- Server IP: `-10` says "check merchant_id or ip address"; reverse returns `-62` when the terminal IP limit is not set. Whether IP is enforced on `request`/`verify`: not documented (searched: paymentGateway index, errorList). [src: https://www.zarinpal.com/docs/paymentGateway/errorList.html]
- Callback has no signature or replay protection (searched: connectToGateway). [src: https://www.zarinpal.com/docs/paymentGateway/connectToGateway.html]
- GraphQL: `Authorization: Bearer {ACCESS_TOKEN}`. [src: https://www.zarinpal.com/docs/apiDocs/]
- OAuth 2.0 (user-driven, OTP): `POST https://next.zarinpal.com/api/oauth/initialize` (`username`, optional `channel` ussd|sms) -> `POST https://next.zarinpal.com/api/oauth/token` with `grant_type=password`, `client_id`, `client_secret`, `username`, `password` (= OTP), `scope` (default `*`). Response: `token_type=Bearer`, `expires_in` (example 1296000 s, about 15 days), `access_token` (JWT), `refresh_token`. Refresh: same endpoint, `grant_type=refresh_token`, `client_id`, `client_secret`, `refresh_token`, `scope`. Refresh-token rotation and a non-interactive merchant token path: not documented (searched: auth.html). [src: https://www.zarinpal.com/docs/apiDocs/auth.html]

## 5. Money
- Wire unit: integer. `request`: in the unit named by `currency` (`IRR` | `IRT`); default when omitted is not stated on the REST request or currency pages; the Node SDK request guide states default `IRR`. The currency page example sends `currency: "IRT"`, `amount: 10000` and calls it 10,000 toman. [src: https://www.zarinpal.com/docs/paymentGateway/moreFeatures/currency.html] [src: https://www.zarinpal.com/docs/sdk/nodejs/method/request]
- `verify`: `amount` is documented "in Rial" (Persian: "مبلغ تراکنش به (ریال)"); there is no `currency` field; the currency page says all other steps follow the connection guide and shows no verify example. [src: https://www.zarinpal.com/docs/paymentGateway/connectToGateway.html] [src: https://www.zarinpal.com/docs/paymentGateway/moreFeatures/currency.html] The Node SDK verify page says only that amount "must match the original transaction amount" and mentions no currency. [src: https://www.zarinpal.com/docs/sdk/nodejs/method/verify] Whether an IRT request needs a toman or rial verify amount: conflict: unresolved (section 11). Adapter rule: request `IRR` explicitly and verify the identical IRR integer; this avoids the ambiguity.
- `feeCalculation`: `amount` "in Rial", `currency` default `IRR`; response `amount` and `fee` in Rial; `suggested_amount` unit not stated. [src: https://www.zarinpal.com/docs/paymentGateway/otherMethods/feeCalculation.html]
- Maximum: 100,000,000 toman (error `-41`), i.e. 1,000,000,000 IRR. [src: https://www.zarinpal.com/docs/paymentGateway/errorList.html]
- Minimum: the connection guide gives no minimum. `feeCalculation` says the amount "must be greater than 1,000 Rial" (its notes say at least 1,000). The official Node SDK request guide says "minimum 10000 Rial", and SDK validators enforce 1,000. Use 10,000 IRR as a conservative adapter floor until confirmed live. IRT minimum: not documented (searched: currency.html, SDK request guide). [src: https://www.zarinpal.com/docs/paymentGateway/otherMethods/feeCalculation.html] [src: https://www.zarinpal.com/docs/sdk/nodejs/method/request] [src: https://raw.githubusercontent.com/ZarinPal/ZarinPal-node-SDK/main/src/utils/Validator.ts] [src: https://raw.githubusercontent.com/ZarinPal/zarinpal-php-sdk/main/src/Validator.php] Error `-9` covers "amount out of range".
- Integer: `amount` typed Integer. Send a JSON number. [src: https://www.zarinpal.com/docs/paymentGateway/connectToGateway.html]
- Fees: response carries `fee_type` (`Merchant` or `Payer`) and `fee` (unit not stated on request page). Payer is selectable in the merchant panel. `feeCalculation` returns `suggested_amount` (example amount 100000, fee 4200, suggested 104329). Whether the merchant may add a fee by sending a higher `amount`: nothing forbids it, but no doc describes it. `cart_data.added_costs.payment` is display only as far as documented. [src: https://www.zarinpal.com/docs/paymentGateway/connectToGateway.html] [src: https://www.zarinpal.com/docs/paymentGateway/otherMethods/feeCalculation.html] [src: https://www.zarinpal.com/docs/paymentGateway/moreFeatures/checkout.html]
- Verify `amount` must equal the requested amount (`-50` on mismatch). The verify response does not echo an amount. [src: https://www.zarinpal.com/docs/paymentGateway/errorList.html]

## 6. Operations

### 6.1 Fee calculation
- `POST https://payment.zarinpal.com/pg/v4/payment/feeCalculation.json`, JSON. Creates no transaction. [src: https://www.zarinpal.com/docs/paymentGateway/otherMethods/feeCalculation.html]

| Field | Type | Req | Meaning |
|---|---|---|---|
| `merchant_id` | string | yes | UUID |
| `amount` | number | yes | Rial; greater than 1,000 |
| `currency` | string | no | `IRR` (default) \| `IRT`; IRT conversion semantics not documented |

Response `data { amount, fee, fee_type, suggested_amount, code, message }`, `errors: []`. `suggested_amount` typed String in the table, number in the example. Failure envelope: not documented (searched: feeCalculation.html, errorList).
```json
{"merchant_id":"xxxxxxxx-xxxx-xxxx-xxxx-xxxxxxxxxxxx","amount":100000,"currency":"IRR"}
{"data":{"amount":100000,"fee":4200,"fee_type":"Merchant","suggested_amount":104329,"code":100,"message":"Success"},"errors":[]}
```
Idempotency: read-only. Quote expiry: not documented.

### 6.2 Payment request (token)
- `POST https://payment.zarinpal.com/pg/v4/payment/request.json`, JSON. [src: https://www.zarinpal.com/docs/paymentGateway/connectToGateway.html]

| Field | Type | Req | Constraints / meaning |
|---|---|---|---|
| `merchant_id` | string | yes | 36-char UUID |
| `amount` | integer | yes | in `currency` unit; limits in section 5 |
| `currency` | string | no | `IRR` \| `IRT`; send `IRR` |
| `description` | string | yes | max 500 chars (`-9`) |
| `callback_url` | string | yes | domain must match registered terminal domain (`-14`); SDK expects HTTP/HTTPS |
| `referrer_id` | string | no | affiliate code, top-level body field [src: https://www.zarinpal.com/docs/paymentGateway/moreFeatures/referrer-id.html] |
| `metadata` | object | no | `mobile`, `email`, `order_id`, `card_pan`, `auto_verify` |
| `cart_data` | object | no | checkout display, below |
| `wages` | array | no | split settlement, below |

Notes:
- The connection guide table lists `mobile`, `email`, `order_id` as top-level rows and types `metadata` as "Array", but every example puts them in a `metadata` object. Reference trusts the examples. [src: https://www.zarinpal.com/docs/paymentGateway/connectToGateway.html]
- `metadata.mobile`: SDK validates `09` plus nine digits; if sent, the buyer sees saved cards. `metadata.email`: buyer email. `metadata.order_id`: merchant order number, dedup semantics not documented. [src: https://www.zarinpal.com/docs/paymentGateway/moreFeatures/card-pan.html] [src: https://raw.githubusercontent.com/ZarinPal/ZarinPal-node-SDK/main/src/utils/Validator.ts]
- `metadata.card_pan`: restrict payment to one pre-verified 16-digit card; other cards fail. Table types it integer, example string; send a string. [src: https://www.zarinpal.com/docs/paymentGateway/moreFeatures/card-pan.html]
- `metadata.auto_verify`: boolean, see 6.5. [src: https://www.zarinpal.com/docs/paymentGateway/moreFeatures/session-validation.html]
- `cart_data`: `items[] {item_name, item_amount, item_count, item_amount_sum}` (table says strings, examples send numbers; `item_amount_sum = item_amount * item_count`, caller computes), `added_costs {tax, payment, transport}`, `deductions {discount}`, all in Rial. Relation between `cart_data` totals and `amount` is not documented. [src: https://www.zarinpal.com/docs/paymentGateway/moreFeatures/checkout.html]
- `wages`: split settlement. Only the PHP SDK shows it: top-level array of `{iban, amount, description}`; client checks `iban` against `^IR[0-9]{2}[0-9A-Z]{1,24}$` and description at most 255 bytes. Server limits and amount unit not documented (searched: connectToGateway, errorList). [src: https://raw.githubusercontent.com/ZarinPal/zarinpal-php-sdk/main/src/Endpoint/PaymentGateway/RequestTypes/RequestRequest.php] [src: https://raw.githubusercontent.com/ZarinPal/zarinpal-php-sdk/main/src/Validator.php] [secondary: https://raw.githubusercontent.com/shetabit/multipay/master/src/Drivers/Zarinpal/Strategies/Normal.php]
- `expire_in`: error `-40` mentions it; no doc describes the field. not documented (searched: connectToGateway, errorList, session-validation).

Request and success response (REST currency page example uses IRT; adapter uses IRR): [src: https://www.zarinpal.com/docs/paymentGateway/moreFeatures/currency.html]
```json
{ "merchant_id": "xxxxxxxx-xxxx-xxxx-xxxx-xxxxxxxxxxxx", "currency": "IRR", "amount": 10000,
  "callback_url": "https://example.com/payment/callback/attempt-123", "description": "Order 123",
  "metadata": { "mobile": "09121234567", "email": "info@example.com" } }
```
```json
{ "data": { "code": 100, "message": "Success", "authority": "A0000000000000000000000000000wwOGYpd", "fee_type": "Merchant", "fee": 100 }, "errors": [] }
```
| Response field | Type | Meaning |
|---|---|---|
| `data.code` | int | `100` success |
| `data.authority` | string | 36 chars, starts with `A` (`S` in sandbox); SDK regex `^[AS][0-9a-zA-Z]{35}$` |
| `data.fee_type` | string | `Merchant` \| `Payer` |
| `data.fee` | int | fee (unit not stated) |

Error shape: `data` is `[]`/`{}` and `errors` is an object `{ "message", "code", "validations": [] }` (shown on the reverse page; assumed shared; the official PHP client and multipay read `errors.code`). [src: https://www.zarinpal.com/docs/paymentGateway/moreFeatures/reverse.html] [src: https://raw.githubusercontent.com/ZarinPal/zarinpal-php-sdk/main/src/Endpoint/PaymentGateway/PaymentGateway.php] [secondary: https://raw.githubusercontent.com/shetabit/multipay/master/src/Drivers/Zarinpal/Strategies/Normal.php] Inquiry error shape differs (6.7). HTTP status per error: not documented (searched: errorList, connectToGateway).
Idempotency: each call yields a new authority; replay keys and timeout recovery not documented. Do not retry blindly.
Deadlines: authority/session expiry not documented (searched: paymentGateway index, connectToGateway).

### 6.3 Redirect
- Browser `GET https://payment.zarinpal.com/pg/StartPay/<authority>`. Proceed only if both `code` (100) and `authority` came back. Preserve the authority's case and environment. [src: https://www.zarinpal.com/docs/paymentGateway/connectToGateway.html]
- Sandbox: `https://sandbox.zarinpal.com/pg/StartPay/<authority>`. [secondary: https://raw.githubusercontent.com/shetabit/multipay/master/config/payment.php]
- Repeat navigation behaviour, checkout expiry, gateway-page error body: not documented (searched: connectToGateway, sandBox).

### 6.4 Callback
See section 7.

### 6.5 Verify (and settle/confirm)
- `POST https://payment.zarinpal.com/pg/v4/payment/verify.json`, JSON. Call only when callback `Status=OK`. [src: https://www.zarinpal.com/docs/paymentGateway/connectToGateway.html]

| Field | Type | Req | Meaning |
|---|---|---|---|
| `merchant_id` | string | yes | UUID |
| `amount` | integer | yes | "in Rial"; must equal the requested amount (`-50`) |
| `authority` | string | yes | from request response / callback |

Response (success): `data { code, message, ref_id, card_pan, card_hash, fee_type, fee }`, `errors: []`. `ref_id` int, `card_pan` masked, `card_hash` SHA-256 of the card. `data.order_id` and `data.authority` appear in client models only; wire presence not documented. [src: https://www.zarinpal.com/docs/paymentGateway/connectToGateway.html] [src: https://raw.githubusercontent.com/ZarinPal/zarinpal-php-sdk/main/src/Endpoint/PaymentGateway/ResponseTypes/VerifyResponse.php]
```json
{"merchant_id":"xxxxxxxx-xxxx-xxxx-xxxx-xxxxxxxxxxxx","amount":10000,"authority":"A0000000000000000000000000000wwOGYpd"}
{ "data": { "code": 100, "message": "Verified", "card_hash": "1EBE...9B69", "card_pan": "502229******5995", "ref_id": 201, "fee_type": "Merchant", "fee": 0 }, "errors": [] }
```
- Idempotency: first success returns `100`; every later call on the same authority returns `101` ("Verified"). Whether `101` includes `ref_id`/`card_pan` or revalidates the amount: not documented; multipay expects `ref_id` on both. [src: https://www.zarinpal.com/docs/paymentGateway/connectToGateway.html] [secondary: https://raw.githubusercontent.com/shetabit/multipay/master/src/Drivers/Zarinpal/Strategies/Normal.php]
- Auto-verify control: `metadata.auto_verify` `true` = Zarinpal verifies with the PSP itself; `false` = merchant must call verify, otherwise the transaction is not finalized and money returns to the buyer; omitted = panel setting decides. With manual mode Zarinpal contacts the PSP only when the merchant calls verify. [src: https://www.zarinpal.com/docs/paymentGateway/moreFeatures/session-validation.html]
- Deadline: the page says the call must happen "in the allowed window" (Persian: "در بازه‌ی زمانی مجاز") and gives no number or start event. not documented (searched: session-validation, connectToGateway, errorList, SDK verify guide). Do not confuse with the 30-minute reverse window.
- Settle/confirm: no separate call; verify is the confirm.

### 6.6 unVerified (list)
- `POST https://payment.zarinpal.com/pg/v4/payment/unVerified.json` (capital V). Method confirmed POST by the official Node SDK. Body `merchant_id`. Returns up to the latest 100 successful unverified payments: `data { code, message, authorities[] { authority, amount, callback_url, referer, date } }`. Types disagree on the page (`code` string `"100"` in example, `authorities` String in table vs array in example); `date` is `YYYY-MM-DD HH:mm:ss`, zone and amount unit not documented; `errors` absent from the example; pagination not documented. A 100-record cap makes absence inconclusive. Use for reconciliation. [src: https://www.zarinpal.com/docs/paymentGateway/otherMethods/unVerified.html] [src: https://raw.githubusercontent.com/ZarinPal/ZarinPal-node-SDK/main/src/resources/Unverified.ts]
```json
{"data":{"code":"100","message":"Success","authorities":[{"authority":"A0000000000000000000000000000wwOGYpd","amount":50500,"callback_url":"https://example.com/verify","referer":"https://example.com/cart","date":"2020-07-01 17:33:25"}]}}
```

### 6.7 Inquiry
- `POST https://payment.zarinpal.com/pg/v4/payment/inquiry.json`, body `merchant_id`, `authority`. Docs warn never to use it to verify; status only. Read-only. [src: https://www.zarinpal.com/docs/paymentGateway/otherMethods/Inquiry.html]
- Response `data { status, code, message }`, `errors: []`. `status`: `VERIFIED`, `PAID` (paid, not yet verified), `IN_BANK` (at bank), `FAILED`, `REVERSED`.
```json
{ "data": { "status": "PAID", "code": 100, "message": "Success" }, "errors": [] }
{ "message": "Invalid authority", "errors": { "authority": ["Invalid authority.", "-54"] } }
```
- The reverse page says use inquiry to check status during the first 30 minutes. Whether inquiry works later, or for never-paid authorities: not documented (searched: Inquiry.html). [src: https://www.zarinpal.com/docs/paymentGateway/moreFeatures/reverse.html]

### 6.8 Reverse
- `POST https://payment.zarinpal.com/pg/v4/payment/reverse.json`, body `merchant_id`, `authority` (no partial amount). Returns a successful transaction to the buyer instantly with no fee, only within 30 minutes of payment. Server IP must be registered (`-62`). Response `data { code: 100, message: "Reversed" }`. [src: https://www.zarinpal.com/docs/paymentGateway/moreFeatures/reverse.html]
```json
{"data":{"code":100,"message":"Reversed"},"errors":[]}
{"data":{},"errors":{"code":-61,"message":"Session is not in success status.","validations":[]}}
```
- Idempotency: a second call returns `-61` ("not successful or already reversed"); after an ambiguous result use inquiry and look for `REVERSED`. No idempotency key. [src: https://www.zarinpal.com/docs/paymentGateway/errorList.html]
- Deadline: 30 minutes after payment (`-63`). Eligibility for pre-verify vs post-verify state: not documented (searched: reverse.html, errorList).
- Docs example JSON has a trailing comma (invalid); send valid JSON.

### 6.9 Refund (after 30 minutes)
- GraphQL mutation `AddRefund` at `POST https://next.zarinpal.com/api/v4/graphql/`, `Authorization: Bearer`. Inputs: `session_id: ID!`, `amount: BigInteger!`, optional `description`, `method` (`PAYA` = next Paya cycle; `CARD` = instant), `reason` (e.g. `CUSTOMER_REQUEST`, `DUPLICATE_TRANSACTION`). Minimum refund 20,000 rials. Status via `Session` query reading `timeline.refund_status` (`SUCCESS`, `PENDING`, `FAILED`). The official Node SDK also implements `GetRefund` and `GetRefunds`. [secondary: search snippets of https://www.zarinpal.com/docs/apiDocs/query/refund and https://www.zarinpal.com/docs/sdk/php/method/refund; primary pages are client-rendered] [src: https://raw.githubusercontent.com/ZarinPal/ZarinPal-node-SDK/main/src/resources/Refunds.ts]
- `session_id` mapping to `authority`/`ref_id`, exact enums, response shape, non-interactive credentials: not documented (searched: the pages above; SPA content unreachable). Engine spec 7.7 treats Zarinpal refunds as manual; omit `capabilities.refund` in v1. Do not wire `reverse` or GraphQL refund into a generic refund capability.

### 6.10 Not offered
Eligibility, cancel, update: not applicable (not BNPL). Separate settle: none (verify is the confirm). REST v4 refund: none (searched: paymentGateway index, connectToGateway, Node SDK Refunds.ts).

## 7. Callback
- Browser redirect, GET, to `callback_url` with query parameters `Authority` and `Status` (case-sensitive names). [src: https://www.zarinpal.com/docs/paymentGateway/connectToGateway.html] [src: https://www.zarinpal.com/docs/sdk/php/method/verify]
- `Status=OK`: buyer completed the payment path; call verify. `Status=NOK`: failed or cancelled by buyer; do not verify. The callback cannot separate failure from cancellation; inquiry (`FAILED`, `IN_BANK`) can refine.
- Example: `http://www.yoursite.ir/?Authority=A0000000000000000000000000000wwOGYpd&Status=OK`
- Trust model: `Status=OK` is only a hint. Paid is established only by verify `100`/`101` with matching amount. No amount, `ref_id` or signature is in the return; `ref_id`, `card_pan`, `card_hash` exist only in the verify response.
- The engine callback URL carries `attemptId` (spec 7.2); `parseCallback` should compare `Authority` with the stored authority and map `Status` to `outcomeHint`.
- Callback retries, merchant response contract, malformed-parameter behaviour: not documented (searched: connectToGateway, sandBox).

## 8. Status and error codes
English messages are the exact strings on https://www.zarinpal.com/docs/paymentGateway/errorList.html, re-read during reconciliation. Persian text is carried from the sonnet draft of the same page and was not re-verified verbatim. HTTP status mapping: not documented (searched: errorList).

| Code | Meaning (EN, page text) | Persian | Adapter outcome |
|---|---|---|---|
| 100 | "Success" (verify: "Verified") | عملیات موفق | `paid` on verify; request success continues the flow |
| 101 | "Verified" (already verified) | تراکنش وریفای شده است. | `already-verified` |
| -9 | "Validation error": missing merchant id, callback or description (or >500 chars), amount out of range, invalid referrer_id | خطای اعتبار سنجی | `failed` |
| -10 | "Terminal is not valid, please check merchant_id or ip address." | ای پی یا مرچنت کد پذیرنده صحیح نیست. | `failed` |
| -11 | "Terminal is not active, please contact our support team." | مرچنت کد فعال نیست، پذیرنده مشکل خود را به امور مشتریان زرین‌پال ارجاع دهد. | `failed` |
| -12 | "Too many attempts, please try again later." | تلاش بیش از دفعات مجاز در یک بازه زمانی کوتاه به امور مشتریان زرین پال اطلاع دهید | `retryable` |
| -13 | "terminal limit reached." | خطای مربوط به محدودیت تراکنش. برای رفع این مورد نسبت به تکمیل مدارک خود با مراجعه به پشتیبانی اقدام نمایید. | `failed` |
| -14 | "The callback URL domain does not match the registered terminal domain." | کال‌بک URL با دامنه ثبت شده درگاه مغایرت دارد. | `failed` |
| -15 | "Terminal user is suspend : (please contact our support team)." | درگاه پرداخت به حالت تعلیق در آمده است، پذیرنده مشکل خود را به امور مشتریان زرین‌پال ارجاع دهد. | `failed` |
| -16 | "Terminal user level is not valid : ( please contact our support team)." (level below Silver) | سطح تایید پذیرنده پایین تر از سطح نقره ای است. | `failed` |
| -17 | Same English text as -16 (restricted at Blue level) | محدودیت پذیرنده در سطح آبی | `failed` |
| -18 | "The referrer address does not match the registered domain." | امکان استفاده از کد درگاه اختصاصی خود بر روی سایت یا جای دیگری را ندارید | `failed` |
| -19 | "Terminal user transactions are banned." | امکان ایجاد تراکنش برای این ترمینال امکان پذیر نیست | `failed` |
| -40 | "Invalid extra params, expire_in is not valid." | not documented (page gives none) | `failed` |
| -41 | "Maximum amount is 100,000,000 tomans." | حداکثر مبلغ پرداختی ۱۰۰ میلیون تومان است | `failed` |
| -50 | "Session is not valid, amounts values is not the same." | مبلغ پرداخت شده با مقدار مبلغ ارسالی در متد وریفای متفاوت است. | `failed` (record `AMOUNT_MISMATCH`) |
| -51 | "Session is not valid, session is not active paid try." (payment unsuccessful) | پرداخت ناموفق | `failed` |
| -52 | "Oops!!, please contact our support team" (unexpected error) | خطای غیر منتظره‌ای رخ داده است. پذیرنده مشکل خود را به امور مشتریان زرین‌پال ارجاع دهد. | `retryable` (then reconcile via inquiry) |
| -53 | "Session is not this merchant_id session" | پرداخت متعلق به این مرچنت کد نیست. | `failed` |
| -54 | "Invalid authority." (inquiry returns it inside `errors.authority`) | اتوریتی نامعتبر است. | `failed` |
| -55 | "manual payment request not found." | تراکنش مورد نظر یافت نشد | `failed` |
| -60 | "Session can not be reversed with bank." | امکان ریورس کردن تراکنش با بانک وجود ندارد | `failed` (reverse) |
| -61 | "Session is not in success status." (not successful or already reversed) | تراکنش موفق نیست یا قبلا ریورس شده است | `failed` (reverse); `cancelled` only if inquiry shows `REVERSED` |
| -62 | "Terminal ip limit must be active." | آی پی درگاه ست نشده است | `failed` (reverse) |
| -63 | "Maximum time for reverse this session is expired." (30 minutes) | حداکثر زمان (۳۰ دقیقه) برای ریورس کردن این تراکنش منقضی شده است | `failed` (reverse) |
| 429 | Referrer code format invalid; request rejected. HTTP vs application code not documented. [src: https://www.zarinpal.com/docs/paymentGateway/moreFeatures/referrer-id.html] | not documented | `failed` |
| 100 reverse | "Reversed" | not documented | `cancelled` |

Inquiry `data.status` (source: https://www.zarinpal.com/docs/paymentGateway/otherMethods/Inquiry.html): `VERIFIED` -> `already-verified` (hint; verify for local confirmation); `PAID` -> `pending`, then verify -> `paid`; `IN_BANK` -> `pending`; `FAILED` -> `failed`; `REVERSED` -> `cancelled`.
Callback: `OK` -> `pending` until verify; `NOK` -> `cancelled` or `failed` (indistinguishable; engine picks, default `cancelled` per spec). Network timeout or non-JSON response -> `retryable`. These mappings are adapter choices, not provider facts.

Split-settlement codes, secondary-only; provider definitions not documented (searched: errorList, PHP SDK Validator.php). [secondary: https://raw.githubusercontent.com/shetabit/multipay/master/src/Drivers/Zarinpal/Strategies/Normal.php]

| Code | Meaning (EN, from multipay) | Adapter outcome |
|---|---|---|
| -30 | Terminal lacks floating split-settlement access | `failed` |
| -31 | Settlement bank account must be added or split values invalid | `failed` |
| -32 | Invalid split values | `failed` |
| -33 | Invalid split percentages | `failed` |
| -34 | Split amount exceeds transaction total | `failed` |
| -35 | Too many split recipients | `failed` |
| -39 | Invalid wages data | `failed` |

Affiliate cases (decode failure, no matching referrer, self-referral, terminal already referred) silently drop `referrer_id` with no code. [src: https://www.zarinpal.com/docs/paymentGateway/moreFeatures/referrer-id.html]

## 9. BNPL specifics
not applicable

## 10. Gotchas
- `101` on repeat verify is success, not error. [src: https://www.zarinpal.com/docs/paymentGateway/connectToGateway.html]
- Wire unit trap: request `amount` follows `currency` (IRT possible), verify `amount` is documented as Rial with no currency field. Mixing IRT request with a toman verify amount is untested. Use IRR on both. [src: https://www.zarinpal.com/docs/paymentGateway/connectToGateway.html] [src: https://www.zarinpal.com/docs/paymentGateway/moreFeatures/currency.html]
- `currency` default is stated only in the Node SDK guide (`IRR`) and on feeCalculation; the REST request page is silent. Send it explicitly. [src: https://www.zarinpal.com/docs/sdk/nodejs/method/request]
- Success is in `data.code`; errors come in `errors` (object with `code`) and `data` is empty. `errors` is `[]` on success but an object on failure; inquiry errors use `errors.authority`. Typed parsing must accept all. [src: https://www.zarinpal.com/docs/paymentGateway/moreFeatures/reverse.html] [src: https://www.zarinpal.com/docs/paymentGateway/otherMethods/Inquiry.html]
- Manual verification: payment not verified in the allowed window is refunded to the buyer; the window is undocumented, so verify promptly. `metadata.auto_verify` overrides the panel per request. [src: https://www.zarinpal.com/docs/paymentGateway/moreFeatures/session-validation.html]
- Request and inquiry both return `100` before payment is verified; inquiry never replaces verify and gives no paid amount or `ref_id`. [src: https://www.zarinpal.com/docs/paymentGateway/otherMethods/Inquiry.html]
- A missing callback does not rule out payment; recover with inquiry and the bounded unVerified list. [src: https://www.zarinpal.com/docs/paymentGateway/otherMethods/unVerified.html]
- Doc inconsistencies: `mobile`/`email` top-level vs `metadata`; numeric strings vs numbers; `card_pan` integer vs string; trailing commas in example JSON. [src: https://www.zarinpal.com/docs/paymentGateway/connectToGateway.html]
- Server IP registration needed for reverse (`-62`) and mentioned for `-10`. [src: https://www.zarinpal.com/docs/paymentGateway/errorList.html]
- `callback_url` domain must match the registered terminal domain (`-14`); localhost callbacks may fail in production. [src: https://www.zarinpal.com/docs/paymentGateway/errorList.html]
- `referrer_id` is a top-level body field (the PHP SDK nests it in `metadata`; the feature page wins). Invalid format returns `429` and rejects; four other bad cases are silently dropped. [src: https://www.zarinpal.com/docs/paymentGateway/moreFeatures/referrer-id.html] [src: https://raw.githubusercontent.com/ZarinPal/zarinpal-php-sdk/main/src/Endpoint/PaymentGateway/RequestTypes/RequestRequest.php]
- Reverse works only within 30 minutes; after that use GraphQL refund or manual refund. [src: https://www.zarinpal.com/docs/paymentGateway/moreFeatures/reverse.html]
- Sandbox authorities begin with `S`; any UUID works as merchant id. [src: https://www.zarinpal.com/docs/paymentGateway/sandBox.html]
- Merchant level below Silver (`-16`) or Blue restrictions (`-17`) block gateway use; `-16` and `-17` share one English message. [src: https://www.zarinpal.com/docs/paymentGateway/errorList.html]
- Keep phone, email and card hash out of shared provider data (adapter redaction choice).

## 11. Open questions
1. Verify `amount` unit when the request used `currency: "IRT"` (conflict: unresolved; page says Rial, no currency field). Test live: request IRT, verify with toman amount, observe `-50`. Avoided by using IRR on both.
2. Default `currency` when omitted on `request` (Node SDK guide says `IRR`; REST pages silent; the SDK code does not apply a default). Confirm live.
3. Manual-verify deadline and its start event ("allowed window" unstated). Confirm before setting the reconciliation interval.
4. Minimum amount for `request`: 1,000 IRR (feeCalculation, SDK validators) vs 10,000 IRR (Node SDK guide). IRT minimum unknown.
5. Authority/session expiry and `expire_in` contract (`-40`).
6. Does `101` include `ref_id`/`card_pan`, and does it revalidate the amount?
7. Inquiry availability after 30 minutes and for never-paid authorities. Reverse eligibility in `PAID` vs `VERIFIED` state.
8. Refund GraphQL: full schema, `session_id` mapping to authority, enums, and a non-interactive credential path (OAuth is OTP-driven).
9. Sandbox support for `inquiry`, `reverse`, `cart_data`, `card_pan`; test cards.
10. HTTP status codes used with error codes; rate limits behind `-12`; layer carrying `429`.
11. Production host alias: `payment.zarinpal.com` (primary, SDK) vs `api.zarinpal.com` (multipay).
12. Whether `cart_data` numeric fields accept numbers and strings, and whether `added_costs.payment` changes the bank charge.
13. Callback retries, domain-matching rules, and IP setup for multi-egress deployments.

## 12. Sources
Primary (accessed 2026-12-12):
- https://www.zarinpal.com/docs/paymentGateway/
- https://www.zarinpal.com/docs/paymentGateway/connectToGateway.html
- https://www.zarinpal.com/docs/paymentGateway/sandBox.html
- https://www.zarinpal.com/docs/paymentGateway/errorList.html
- https://www.zarinpal.com/docs/paymentGateway/moreFeatures/session-validation.html
- https://www.zarinpal.com/docs/paymentGateway/moreFeatures/checkout.html
- https://www.zarinpal.com/docs/paymentGateway/moreFeatures/currency.html
- https://www.zarinpal.com/docs/paymentGateway/moreFeatures/card-pan.html
- https://www.zarinpal.com/docs/paymentGateway/moreFeatures/reverse.html
- https://www.zarinpal.com/docs/paymentGateway/moreFeatures/referrer-id.html
- https://www.zarinpal.com/docs/paymentGateway/otherMethods/unVerified.html
- https://www.zarinpal.com/docs/paymentGateway/otherMethods/Inquiry.html
- https://www.zarinpal.com/docs/paymentGateway/otherMethods/feeCalculation.html
- https://www.zarinpal.com/docs/apiDocs/ and https://www.zarinpal.com/docs/apiDocs/auth.html
- https://www.zarinpal.com/docs/apiDocs/query/refund and https://www.zarinpal.com/docs/sdk/php/method/refund (search snippets only)
- https://www.zarinpal.com/docs/sdk/nodejs/method/request , .../nodejs/method/verify , .../nodejs/method/unVerified
- https://www.zarinpal.com/docs/sdk/php/method/request , .../php/method/verify
- Official Node SDK: https://raw.githubusercontent.com/ZarinPal/ZarinPal-node-SDK/main/src/Zarinpal.ts , .../src/resources/Payments.ts , .../src/resources/Unverified.ts , .../src/resources/Refunds.ts , .../src/utils/Validator.ts
- Official PHP SDK: https://raw.githubusercontent.com/ZarinPal/zarinpal-php-sdk/main/src/Validator.php , .../src/Endpoint/PaymentGateway/PaymentGateway.php , .../RequestTypes/RequestRequest.php , .../ResponseTypes/VerifyResponse.php

Secondary (accessed 2026-12-12):
- https://raw.githubusercontent.com/shetabit/multipay/master/src/Drivers/Zarinpal/Strategies/Normal.php
- https://raw.githubusercontent.com/shetabit/multipay/master/src/Drivers/Zarinpal/Strategies/Sandbox.php
- https://raw.githubusercontent.com/shetabit/multipay/master/config/payment.php (also https://github.com/shetabit/multipay/blob/master/config/payment.php)

## 13. Reconciliation log
Pages re-fetched by the reconciler: connectToGateway, currency, session-validation, errorList, sandBox, feeCalculation, referrer-id, Node SDK request and verify guides, Node SDK Payments.ts.

| # | Conflict | Resolution | Settled by |
|---|---|---|---|
| 1 | Default `currency` on request: sonnet "never stated", codex "`IRR` by default" | REST request and currency pages silent; the Node SDK request guide states default `IRR`. Reference: default `IRR` per SDK guide only, send explicitly. | https://www.zarinpal.com/docs/paymentGateway/moreFeatures/currency.html , https://www.zarinpal.com/docs/sdk/nodejs/method/request |
| 2 | Verify `amount` unit after an IRT request: sonnet "Rial, open", codex "IRR, no currency field" | Both right: verify page says "(ریال)", no `currency` field, currency page defers to the guide, Node verify page silent. Toman case: `conflict: unresolved`; adapter uses IRR on both. | connectToGateway.html, currency.html, SDK verify guide |
| 3 | Verify deadline: both "not documented" | Confirmed: only "allowed window" prose, no number. Kept as open question. | session-validation.html |
| 4 | Minimum amount: sonnet "not documented", codex 1,000 vs 10,000 | Connection guide has none; feeCalculation says over 1,000 Rial; Node SDK guide says minimum 10,000 Rial. Both numbers kept, floor 10,000 IRR. | feeCalculation.html, SDK request guide |
| 5 | Error English text: sonnet gave short glosses, codex gave paraphrases | Replaced by the exact page strings. Persian column kept from sonnet (codex Persian was a paraphrase, dropped). Persian not re-verified verbatim. | errorList.html |
| 6 | `-51` meaning ("payment unsuccessful" vs "no active paid attempt") | Page text "session is not active paid try"; both glosses kept. | errorList.html |
| 7 | `-55` meaning ("transaction not found" vs "manual payment request not found") | Page text is "manual payment request not found." | errorList.html |
| 8 | `-16`/`-17` | Page uses the same English message for both; split by Persian description. | errorList.html |
| 9 | `referrer_id` placement: codex notes PHP SDK nests it in `metadata` | Feature page and its curl body show top-level. Top-level wins. | referrer-id.html |
| 10 | `429` | Both agree; 4 silent-drop cases confirmed; HTTP vs application code still unknown. | referrer-id.html |
| 11 | Production host: `payment.zarinpal.com` vs multipay `api.zarinpal.com` | Primary and official SDK win. | connectToGateway.html, Node SDK Zarinpal.ts |
| 12 | `unVerified` HTTP method: sonnet "POST assumed", codex cites SDK | POST confirmed by SDK source. | Node SDK Unverified.ts |
| 13 | `wages`: sonnet "only in multipay", codex cites PHP SDK | Kept with PHP SDK as source; multipay secondary. | PHP SDK RequestRequest.php |
| 14 | Split codes `-30` to `-39`: only codex | Kept as secondary-only. Codex Persian text dropped (generated, not cited). | multipay Normal.php |
| 15 | OAuth: sonnet documents it, codex says inapplicable | Both true: not used for REST payment calls; kept for GraphQL refund only. | apiDocs/auth.html |
| 16 | Refund GraphQL: sonnet detailed (secondary snippets), codex only names SDK mutations | Kept sonnet details marked secondary plus SDK `GetRefund(s)`. Primary pages unreachable (client-rendered). | Refunds.ts, search snippets |
| 17 | Adapter outcome for `-61`, reverse `100`, callback `NOK` (failed vs cancelled) | Provider-neutral adapter choices; listed together, not provider facts. | none (design choice) |
| 18 | URL form `.html` vs extensionless | `.html` pages fetched and used; both forms serve the same docs. | direct fetch |

No operation or code from either draft was dropped. Unresolved after reconciliation: #2 (toman verify amount), plus the open questions in section 11.
