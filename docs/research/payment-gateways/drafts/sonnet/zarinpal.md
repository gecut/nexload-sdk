# Zarinpal gateway reference

- Slug: `zarinpal` · Kind: intermediary IPG
- Researched: 2026-12-12 · Primary docs: https://www.zarinpal.com/docs/paymentGateway/ , https://www.zarinpal.com/docs/apiDocs/ · API version: REST `v4` (path `/pg/v4/payment/*.json`); refund uses GraphQL `v4` (`/api/v4/graphql`)

## 1. Summary
Flow: `POST request.json` returns `authority` → redirect browser to `https://payment.zarinpal.com/pg/StartPay/<authority>` → buyer returns to `callback_url?Authority=...&Status=OK|NOK` → `POST verify.json` (only when `Status=OK`) with the amount. [src: https://www.zarinpal.com/docs/paymentGateway/connectToGateway.html]
Wire unit: `amount` is an integer in the unit named by optional `currency` (`IRR` or `IRT`). The docs never state the default when `currency` is omitted, so always send it. [src: https://www.zarinpal.com/docs/paymentGateway/moreFeatures/currency.html]
Gotcha: verify returns `100` only on the first success and `101` on every later call. Both mean paid. Treat `101` as `already-verified`, not as an error. With auto-verify off (panel default may differ) an unverified payment is refunded to the buyer. [src: https://www.zarinpal.com/docs/paymentGateway/connectToGateway.html] [src: https://www.zarinpal.com/docs/paymentGateway/moreFeatures/session-validation.html]

## 2. Environments
- Production: `https://payment.zarinpal.com/pg/v4/payment/<method>.json`; StartPay at `https://payment.zarinpal.com/pg/StartPay/<authority>`. [src: https://www.zarinpal.com/docs/paymentGateway/connectToGateway.html]
- Sandbox: replace host `payment.zarinpal.com` with `sandbox.zarinpal.com`. The sandbox page gives only this domain swap, no full paths. [src: https://www.zarinpal.com/docs/paymentGateway/sandBox.html]
- Sandbox paths (`https://sandbox.zarinpal.com/pg/v4/payment/request.json`, `.../verify.json`, StartPay `https://sandbox.zarinpal.com/pg/StartPay/`) confirmed by [secondary: https://raw.githubusercontent.com/shetabit/multipay/master/config/payment.php]
- Sandbox merchant id: any random UUID v4. No real charge. Every sandbox authority starts with `S`. [src: https://www.zarinpal.com/docs/paymentGateway/sandBox.html]
- Sandbox test cards, test amounts, supported features: not documented (searched: sandBox.html).
- Disagreement: multipay config uses production hosts `api.zarinpal.com` (API) and `www.zarinpal.com` (StartPay). [secondary: https://raw.githubusercontent.com/shetabit/multipay/master/config/payment.php] Reference trusts the primary docs (`payment.zarinpal.com`); verify `api.zarinpal.com` as an alias only if needed.
- GraphQL (refund, reports): `https://next.zarinpal.com/api/v4/graphql/` (no sandbox documented: searched apiDocs index). [src: https://www.zarinpal.com/docs/apiDocs/]

## 3. Credentials
| Name | Format | Secret | Source |
|---|---|---|---|
| `merchantId` | 36-char UUID string | Treat as secret (it alone authenticates calls) | Zarinpal panel, terminal (gateway) settings [src: https://www.zarinpal.com/docs/paymentGateway/] |
| `accessToken` (refund only) | OAuth JWT | Yes | OAuth flow, section 4. [src: https://www.zarinpal.com/docs/apiDocs/auth.html] |
| `clientId`, `clientSecret` (refund only) | int, string | `clientSecret` yes | "get from Zarinpal support" [src: https://www.zarinpal.com/docs/apiDocs/auth.html] |
| `sandbox` flag | boolean | No | adapter config |

Suggested zod: `{ merchantId: uuid, sandbox?: boolean }`. Refund credentials are optional and unnecessary if refunds stay manual (engine spec 7.7).

## 4. Authentication
- REST v4 payment calls (`request`, `verify`, `inquiry`, `reverse`, `unVerified`, `feeCalculation`): no header. `merchant_id` goes in the JSON body. Headers shown: `Content-Type: application/json`, `Accept: application/json`. [src: https://www.zarinpal.com/docs/paymentGateway/moreFeatures/reverse.html]
- Server IP: the merchant must register the main server IP with Zarinpal. `-10` says "check merchant_id or ip address"; reverse returns `-62` when IP is not set. [src: https://www.zarinpal.com/docs/paymentGateway/] [src: https://www.zarinpal.com/docs/paymentGateway/errorList.html] Whether IP is enforced on `request`/`verify`: not documented (searched: paymentGateway index, errorList).
- GraphQL: `Authorization: Bearer {ACCESS_TOKEN}`. [src: https://www.zarinpal.com/docs/apiDocs/]
- OAuth 2.0 (user-driven, OTP): `POST https://next.zarinpal.com/api/oauth/initialize` (`username`, optional `channel` ussd|sms) → `POST https://next.zarinpal.com/api/oauth/token` with `grant_type=password`, `client_id`, `client_secret`, `username`, `password`(=OTP), `scope` (default `*`). Response: `token_type=Bearer`, `expires_in` (example 1296000 s, ~15 days), `access_token` (JWT), `refresh_token`. Refresh: same endpoint, `grant_type=refresh_token`, `client_id`, `client_secret`, `refresh_token`, `scope`. Rotation of refresh token: not documented. Non-interactive merchant token path: not documented (searched: auth.html). [src: https://www.zarinpal.com/docs/apiDocs/auth.html]

## 5. Money
- Wire unit: integer in `currency` (`IRR` or `IRT`). `feeCalculation` states default `IRR`; `request` page does not state a default. [src: https://www.zarinpal.com/docs/paymentGateway/otherMethods/feeCalculation.html] [src: https://www.zarinpal.com/docs/paymentGateway/moreFeatures/currency.html]
- Maximum: 100,000,000 toman (error `-41`). [src: https://www.zarinpal.com/docs/paymentGateway/errorList.html]
- Minimum: not documented for `request` (searched: connectToGateway, currency, errorList). `feeCalculation` says "more than 1000 Rial" / "at least 1000 Rial" (inconsistent on that page). [src: https://www.zarinpal.com/docs/paymentGateway/otherMethods/feeCalculation.html] Error `-9` covers "amount below or above allowed range".
- Integer: `amount` typed Integer. Examples send both numbers and numeric strings. [src: https://www.zarinpal.com/docs/paymentGateway/connectToGateway.html] Send a JSON number.
- Fees: response carries `fee_type` (`Merchant` or `Payer`) and `fee`. Payer is selectable in the merchant panel. [src: https://www.zarinpal.com/docs/paymentGateway/connectToGateway.html] `feeCalculation` returns `suggested_amount` (unit not stated; example amount 100000, fee 4200, suggested 104329) for adding the fee to the price. [src: https://www.zarinpal.com/docs/paymentGateway/otherMethods/feeCalculation.html] Merchant-side surcharge is possible by sending a higher `amount`; the engine's adjustment model applies.
- Verify `amount` must equal the requested amount (`-50` on mismatch). Verify docs label it "in Rial". [src: https://www.zarinpal.com/docs/paymentGateway/connectToGateway.html] See open questions for IRT.

## 6. Operations

### 6.1 Payment request (token)
- `POST https://payment.zarinpal.com/pg/v4/payment/request.json`, JSON. [src: https://www.zarinpal.com/docs/paymentGateway/connectToGateway.html]

| Field | Type | Req | Constraints / meaning |
|---|---|---|---|
| `merchant_id` | string | yes | 36-char UUID |
| `amount` | integer | yes | in `currency` unit; max 100M toman |
| `currency` | string | no | `IRR` \| `IRT` |
| `description` | string | yes | max 500 chars (`-9`) |
| `callback_url` | string | yes | domain must match registered terminal domain (`-14`) |
| `referrer_id` | string | no | referrer code; see 10 |
| `metadata` | object | no | `mobile`, `email`, `order_id`, `card_pan`, `auto_verify` |
| `cart_data` | object | no | checkout display, below |

Docs table lists `mobile`, `email`, `order_id` as top-level, but every example puts them in `metadata`. Reference trusts the examples (inside `metadata`). `metadata` is typed "Array" in the table but examples use an object. [src: https://www.zarinpal.com/docs/paymentGateway/connectToGateway.html]
`metadata.card_pan`: restrict payment to one verified card; other cards fail. [src: https://www.zarinpal.com/docs/paymentGateway/moreFeatures/card-pan.html]
`metadata.auto_verify`: boolean, see 6.4. [src: https://www.zarinpal.com/docs/paymentGateway/moreFeatures/session-validation.html]
`metadata.mobile`: if sent, the buyer sees saved cards on the gateway page. [src: https://www.zarinpal.com/docs/paymentGateway/moreFeatures/card-pan.html]
`cart_data`: `items[] {item_name, item_amount, item_count, item_amount_sum}` (documented as strings, examples send numbers; `item_amount_sum = item_amount * item_count`, caller computes), `added_costs {tax, payment, transport}`, `deductions {discount}`, all in Rial. Relation between `cart_data` totals and `amount` is not documented (the page example does not reconcile). [src: https://www.zarinpal.com/docs/paymentGateway/moreFeatures/checkout.html]
`expire_in`: error `-40` mentions it, but no doc describes the field. not documented (searched: connectToGateway, errorList, session-validation).

Request example:
```json
{ "merchant_id": "xxxxxxxx-xxxx-xxxx-xxxx-xxxxxxxxxxxx", "currency": "IRT", "amount": 10000,
  "callback_url": "https://example.com/payment-callback", "description": "...",
  "metadata": { "mobile": "09121234567", "email": "info@example.com" } }
```
Success response: [src: https://www.zarinpal.com/docs/paymentGateway/connectToGateway.html]
```json
{ "data": { "code": 100, "message": "Success", "authority": "A0000000000000000000000000000wwOGYpd", "fee_type": "Merchant", "fee": 100 }, "errors": [] }
```
| Response field | Type | Meaning |
|---|---|---|
| `data.code` | int | `100` success |
| `data.authority` | string | 36 chars, starts with `A` (`S` in sandbox) |
| `data.fee_type` | string | `Merchant` \| `Payer` |
| `data.fee` | int | fee (unit not stated) |

Error shape: `data` is `[]`/`{}` and `errors` is an object `{ "message", "code", "validations": [] }`. [src: https://www.zarinpal.com/docs/paymentGateway/moreFeatures/reverse.html] (shown there for reverse; assumed shared; multipay reads `errors.code` for request/verify [secondary: https://raw.githubusercontent.com/shetabit/multipay/master/src/Drivers/Zarinpal/Strategies/Normal.php]). Inquiry error shape differs (6.6).
Idempotency: not documented (searched: connectToGateway). Each call yields a new authority; adapter must not retry blindly.
Deadlines: authority/session expiry not documented (searched: paymentGateway index, connectToGateway).

### 6.2 Redirect
- `GET https://payment.zarinpal.com/pg/StartPay/<authority>` (browser redirect). Proceed only if both `code` and `authority` came back. [src: https://www.zarinpal.com/docs/paymentGateway/connectToGateway.html]
- Sandbox: `https://sandbox.zarinpal.com/pg/StartPay/<authority>` [secondary: https://raw.githubusercontent.com/shetabit/multipay/master/config/payment.php]

### 6.3 Callback
See section 7.

### 6.4 Verify (and settle/confirm)
- `POST https://payment.zarinpal.com/pg/v4/payment/verify.json`, JSON. Call only when callback `Status=OK`. [src: https://www.zarinpal.com/docs/paymentGateway/connectToGateway.html]

| Field | Type | Req | Meaning |
|---|---|---|---|
| `merchant_id` | string | yes | UUID |
| `amount` | integer | yes | must equal requested amount |
| `authority` | string | yes | from request response / callback |

Response (success): `data { code, message, ref_id, card_pan, card_hash, fee_type, fee }`, `errors: []`. `ref_id` int (payment reference), `card_pan` masked, `card_hash` SHA256 of the card. [src: https://www.zarinpal.com/docs/paymentGateway/connectToGateway.html]
```json
{ "data": { "code": 100, "message": "Verified", "card_hash": "1EBE...9B69", "card_pan": "502229******5995", "ref_id": 201, "fee_type": "Merchant", "fee": 0 }, "errors": [] }
```
- Idempotency: first success returns `100`; every later call on the same authority returns `101` ("Verified"). [src: https://www.zarinpal.com/docs/paymentGateway/connectToGateway.html] Matches engine spec 7.2 step 8. Whether a `101` response still contains `ref_id`/`card_pan`: not documented; multipay requires `ref_id` for both codes [secondary: https://raw.githubusercontent.com/shetabit/multipay/master/src/Drivers/Zarinpal/Strategies/Normal.php].
- Auto-verify control: `metadata.auto_verify` `true` = Zarinpal verifies by itself with the bank; `false` = merchant must call verify, else the transaction is not finalized and money returns to the buyer; omitted = panel setting decides. [src: https://www.zarinpal.com/docs/paymentGateway/moreFeatures/session-validation.html]
- Deadline for the verify call: the page says "in the allowed window" but gives no number. not documented (searched: session-validation, connectToGateway, errorList). No separate settle/confirm step exists; verify is the confirm.

### 6.5 unVerified (list)
- `POST https://payment.zarinpal.com/pg/v4/payment/unVerified.json` (method not stated on the page; POST assumed from sibling endpoints). Body `merchant_id`. Returns up to the last 100 successful unverified payments: `data { code, message, authorities[] { authority, amount, callback_url, referer, date } }`. Page types disagree (`code` string in example, `authorities` called String in table but array in example). Use for reconciliation. [src: https://www.zarinpal.com/docs/paymentGateway/otherMethods/unVerified.html]

### 6.6 Inquiry
- `POST https://payment.zarinpal.com/pg/v4/payment/inquiry.json`, body `merchant_id`, `authority`. Docs warn never to use it to verify; status only. [src: https://www.zarinpal.com/docs/paymentGateway/otherMethods/Inquiry.html]
- Response `data { status, code, message }`, `errors: []`. `status`: `VERIFIED` (verified), `PAID` (paid, not yet verified), `IN_BANK` (at bank), `FAILED`, `REVERSED`.
```json
{ "data": { "status": "PAID", "code": 100, "message": "Success" }, "errors": [] }
```
- Error shape differs from reverse: `{ "message": "Invalid authority", "errors": { "authority": ["Invalid authority.", "-54"] } }`.
- Reverse page says use inquiry to check status during the first 30 minutes. [src: https://www.zarinpal.com/docs/paymentGateway/moreFeatures/reverse.html] Whether inquiry works after 30 minutes: not documented (searched: Inquiry.html).
- Idempotency: read-only.

### 6.7 Reverse
- `POST https://payment.zarinpal.com/pg/v4/payment/reverse.json`, body `merchant_id`, `authority`. Refunds a successful transaction to the buyer instantly with no fee, only within 30 minutes of payment. Server IP must be registered (`-62`). Response `data { code: 100, message: "Reversed" }`. [src: https://www.zarinpal.com/docs/paymentGateway/moreFeatures/reverse.html]
- Idempotency: second call returns `-61` ("not successful or already reversed"). [src: https://www.zarinpal.com/docs/paymentGateway/errorList.html]
- Deadline: 30 minutes (`-63`).
- Docs example JSON has a trailing comma (invalid); send valid JSON.

### 6.8 Refund (after 30 minutes)
- GraphQL mutation `AddRefund` at `POST https://next.zarinpal.com/api/v4/graphql/`, `Authorization: Bearer`. Inputs: `session_id: ID!`, `amount: BigInteger!`, optional `description`, `method` (`PAYA` = normal, next Paya cycle; `CARD` = instant), `reason` (e.g. `CUSTOMER_REQUEST`, `DUPLICATE_TRANSACTION`). Minimum refund 20,000 rials. Status via `Session` query (`id`, `terminal_id`) reading `timeline.refund_status` (`SUCCESS`, `PENDING`, `FAILED`). [secondary: search snippets of https://www.zarinpal.com/docs/apiDocs/query/refund and https://www.zarinpal.com/docs/sdk/php/method/refund ; the primary pages are client-rendered and could not be fetched in full]
- `session_id` mapping to `authority`/`ref_id`, exact enums, response shape: not documented (searched: the two pages above; SPA content unreachable by fetch). Needs manual confirmation.
- Engine spec 7.7 treats Zarinpal refunds as manual, so `capabilities.refund` can be omitted in v1.

### 6.9 Fee calculation
- `POST https://payment.zarinpal.com/pg/v4/payment/feeCalculation.json`, body `merchant_id`, `amount`, optional `currency` (default `IRR`). Response `data { amount, fee, fee_type, suggested_amount, code, message }`. Creates no transaction. [src: https://www.zarinpal.com/docs/paymentGateway/otherMethods/feeCalculation.html]

### 6.10 Not offered
Eligibility, cancel, update: not applicable (not BNPL). Separate settle: none (verify). Wages/split (`wages`) appears only in multipay [secondary: https://raw.githubusercontent.com/shetabit/multipay/master/src/Drivers/Zarinpal/Strategies/Normal.php]; not in primary docs searched.

## 7. Callback
- Browser redirect (GET) to `callback_url` with query string `Authority` and `Status`. [src: https://www.zarinpal.com/docs/paymentGateway/connectToGateway.html]
- `Status=OK`: buyer completed payment at the bank; call verify. `Status=NOK`: failed or cancelled by buyer; do not verify.
- Example: `http://www.yoursite.ir/?Authority=A0000000000000000000000000000wwOGYpd&Status=OK`
- Trust model: `Status=OK` is only a hint. Paid is established only by verify `100`/`101` with matching amount. Cancel vs failure cannot be separated from `NOK` alone; inquiry (`FAILED`, `IN_BANK`) can refine. `ref_id`, `card_pan`, `card_hash` exist only in the verify response.
- The authority is in the callback, but the engine callback URL carries `attemptId` (spec 7.2), so adapter `parseCallback` should read `Authority` and map `Status` to `outcomeHint`.

## 8. Status and error codes
Source: https://www.zarinpal.com/docs/paymentGateway/errorList.html (Persian text from the page; HTTP status mapping of these codes: not documented, searched: errorList).

| Code | Meaning (EN) | Persian message | Adapter outcome |
|---|---|---|---|
| 100 | Success / Verified (first verify) | عملیات موفق | `paid` (on verify); request success continues flow |
| 101 | Verified (already verified) | تراکنش وریفای شده است. | `already-verified` |
| -9 | Validation error: missing merchant id, callback, description (or >500 chars), amount out of range, invalid referrer_id | خطای اعتبار سنجی | `failed` |
| -10 | Terminal invalid: bad merchant_id or IP | ای پی یا مرچنت کد پذیرنده صحیح نیست. | `failed` |
| -11 | Terminal not active | مرچنت کد فعال نیست، پذیرنده مشکل خود را به امور مشتریان زرین‌پال ارجاع دهد. | `failed` |
| -12 | Too many attempts in short time | تلاش بیش از دفعات مجاز در یک بازه زمانی کوتاه به امور مشتریان زرین پال اطلاع دهید | `retryable` |
| -13 | Terminal limit reached | خطای مربوط به محدودیت تراکنش. برای رفع این مورد نسبت به تکمیل مدارک خود با مراجعه به پشتیبانی اقدام نمایید. | `failed` |
| -14 | Callback URL domain mismatch | کال‌بک URL با دامنه ثبت شده درگاه مغایرت دارد. | `failed` |
| -15 | Terminal suspended | درگاه پرداخت به حالت تعلیق در آمده است، پذیرنده مشکل خود را به امور مشتریان زرین‌پال ارجاع دهد. | `failed` |
| -16 | Terminal level below Silver | سطح تایید پذیرنده پایین تر از سطح نقره ای است. | `failed` |
| -17 | Restricted at Blue level | محدودیت پذیرنده در سطح آبی | `failed` |
| -18 | Referrer code used on other domain | امکان استفاده از کد درگاه اختصاصی خود بر روی سایت یا جای دیگری را ندارید | `failed` |
| -19 | Terminal transactions banned | امکان ایجاد تراکنش برای این ترمینال امکان پذیر نیست | `failed` |
| -40 | Invalid extra params, expire_in invalid | (empty in docs) | `failed` |
| -41 | Max amount 100,000,000 tomans | حداکثر مبلغ پرداختی ۱۰۰ میلیون تومان است | `failed` |
| -50 | Verify amount differs from paid amount | مبلغ پرداخت شده با مقدار مبلغ ارسالی در متد وریفای متفاوت است. | `failed` (record `AMOUNT_MISMATCH`) |
| -51 | Payment unsuccessful | پرداخت ناموفق | `failed` |
| -52 | Unexpected error, contact support | خطای غیر منتظره‌ای رخ داده است. پذیرنده مشکل خود را به امور مشتریان زرین‌پال ارجاع دهد. | `retryable` (then reconcile via inquiry) |
| -53 | Payment belongs to another merchant_id | پرداخت متعلق به این مرچنت کد نیست. | `failed` |
| -54 | Invalid authority | اتوریتی نامعتبر است. | `failed` |
| -55 | Transaction not found | تراکنش مورد نظر یافت نشد | `failed` |
| -60 | Cannot reverse with bank | امکان ریورس کردن تراکنش با بانک وجود ندارد | `failed` (reverse) |
| -61 | Not in success status or already reversed | تراکنش موفق نیست یا قبلا ریورس شده است | `failed` (reverse; treat as done if already reversed) |
| -62 | Terminal IP not set | آی پی درگاه ست نشده است | `failed` (reverse) |
| -63 | 30-minute reverse window expired | حداکثر زمان (۳۰ دقیقه) برای ریورس کردن این تراکنش منقضی شده است | `failed` (reverse) |
| 429 | Referrer code format invalid (referrer-id page) | not documented | `failed` |

Outcome mapping beyond the doc (adapter choices, not provider facts): `-12` and `-52` mapped `retryable`; callback `NOK` -> `cancelled`; inquiry `IN_BANK` -> `pending`, `PAID` -> verify then `paid`, `VERIFIED` -> `already-verified`, `FAILED` -> `failed`, `REVERSED` -> `failed`. Source of statuses: https://www.zarinpal.com/docs/paymentGateway/otherMethods/Inquiry.html. Sources for 429: https://www.zarinpal.com/docs/paymentGateway/moreFeatures/referrer-id.html. Network timeout or non-JSON response -> `retryable`.
Secondary Persian translations table exists in [secondary: https://raw.githubusercontent.com/shetabit/multipay/master/src/Drivers/Zarinpal/Strategies/Sandbox.php]; not needed since the primary page gives Persian.

## 9. BNPL specifics
not applicable

## 10. Gotchas
- `101` on repeat verify is success, not error. [src: https://www.zarinpal.com/docs/paymentGateway/connectToGateway.html]
- Success is in `data.code`; errors come in `errors` (object with `code`) and `data` is empty. Check both: multipay does. [secondary: https://raw.githubusercontent.com/shetabit/multipay/master/src/Drivers/Zarinpal/Strategies/Normal.php]
- `errors` is `[]` on success but an object on failure; typed parsing must accept both. [src: https://www.zarinpal.com/docs/paymentGateway/moreFeatures/reverse.html]
- Doc inconsistencies: verify `amount` "in Rial" vs currency feature; `mobile`/`email` top-level vs `metadata`; numeric strings vs numbers; invalid JSON trailing commas in examples. [src: https://www.zarinpal.com/docs/paymentGateway/connectToGateway.html]
- Auto-verify off and verify missed: payment is refunded to buyer. Per-request `metadata.auto_verify` overrides the panel. [src: https://www.zarinpal.com/docs/paymentGateway/moreFeatures/session-validation.html]
- Server IP registration needed for reverse (`-62`) and mentioned for `-10`. [src: https://www.zarinpal.com/docs/paymentGateway/errorList.html]
- `callback_url` domain must match the registered terminal domain (`-14`); localhost callbacks may fail in production. [src: https://www.zarinpal.com/docs/paymentGateway/errorList.html]
- `referrer_id`: invalid format returns `429` and rejects; four other bad cases are silently dropped and the payment proceeds. [src: https://www.zarinpal.com/docs/paymentGateway/moreFeatures/referrer-id.html]
- Reverse only within 30 minutes; after that use the GraphQL refund (PAYA batch or CARD instant) or manual refund. [src: https://www.zarinpal.com/docs/paymentGateway/moreFeatures/reverse.html]
- Inquiry must never replace verify. [src: https://www.zarinpal.com/docs/paymentGateway/otherMethods/Inquiry.html]
- Sandbox authorities begin with `S`; any UUID works as merchant id. [src: https://www.zarinpal.com/docs/paymentGateway/sandBox.html]
- Description max 500 chars. [src: https://www.zarinpal.com/docs/paymentGateway/errorList.html]
- Merchant level below Silver (`-16`) or Blue restrictions (`-17`) can block gateway use. [src: https://www.zarinpal.com/docs/paymentGateway/errorList.html]

## 11. Open questions
1. Default unit when `currency` is omitted in `request`; and which unit `verify.amount` takes when the request used `IRT` (page says Rial). Test live: request `IRT`, verify with toman amount, observe `-50`.
2. Verify deadline when auto-verify is off ("allowed window" is unstated).
3. Minimum amount for `request` (feeCalculation implies 1000 IRR).
4. Authority/session expiry duration; meaning of `expire_in` (`-40`).
5. Does `101` response include `ref_id`/`card_pan`?
6. Inquiry availability after 30 minutes and for never-paid authorities.
7. Refund GraphQL: full schema, `session_id` mapping to authority, enums, and a non-interactive credential path (OAuth is OTP-driven).
8. Does sandbox support `inquiry`, `reverse`, `cart_data`, `card_pan`?
9. HTTP status codes used with error codes; rate limits behind `-12`.
10. Production host: `payment.zarinpal.com` (primary) vs `api.zarinpal.com` (multipay).

## 12. Sources
Primary (accessed 2026-12-12):
- https://www.zarinpal.com/docs/paymentGateway/ (redirect target of docs.zarinpal.com/paymentGateway/)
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
- https://www.zarinpal.com/docs/apiDocs/query/refund and https://www.zarinpal.com/docs/sdk/php/method/refund (only search snippets; page bodies client-rendered)

Secondary (accessed 2026-12-12):
- https://raw.githubusercontent.com/shetabit/multipay/master/src/Drivers/Zarinpal/Strategies/Normal.php
- https://raw.githubusercontent.com/shetabit/multipay/master/src/Drivers/Zarinpal/Strategies/Sandbox.php
- https://raw.githubusercontent.com/shetabit/multipay/master/config/payment.php
