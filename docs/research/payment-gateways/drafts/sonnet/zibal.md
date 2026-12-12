# Zibal gateway reference

- Slug: `zibal` · Kind: intermediary IPG
- Researched: 2026-12-12 · Primary docs: https://help.zibal.ir/IPG/API/ (rendered from the OpenAPI file https://api.zibal.ir/static/helpdocs/ipg.json), https://help.zibal.ir/ · API version: OpenAPI `info.version` 1.0.0, paths `/v1/*` (no other version documented)

Citation note. The help.zibal.ir docs page is a JavaScript viewer. Its entire content (endpoints, schemas, callback text, all code tables) is the JSON file above, fetched and read directly on 2026-12-12. Every `[src: ipg.json]` below means that file: `[src: https://api.zibal.ir/static/helpdocs/ipg.json]`. Persian messages are quoted from its tables.

## 1. Summary

Flow: `POST /v1/request` returns a `trackId` -> redirect browser to `GET https://gateway.zibal.ir/start/{trackId}` (the `Referer` header must match the registered domain) -> Zibal sends the browser back to `callbackUrl` with a GET query string (`success`, `trackId`, `orderId`, `status`) -> merchant calls `POST /v1/verify` with `trackId` -> optional `POST /v1/inquiry` any time. [src: ipg.json]
Wire unit is IRR (rials), integer. Auth is a `merchant` string in every JSON body, plus an optional server-IP allowlist. [src: ipg.json]
Biggest gotchas: (1) `/start` needs a valid `Referer` whose root domain matches the gateway's registered domain and the `callbackUrl` domain, so mobile apps, bots and `Referrer-Policy: no-referrer` break it [src: https://help.zibal.ir/article/why-referrer-header-is-required]; (2) verify returns result `201` on a repeat call, which must be treated as success-already-verified, not an error; (3) an IP not on the allowlist gives result `115` [src: ipg.json].

## 2. Environments

- Production base URL: `https://gateway.zibal.ir`. This is the only server in the OpenAPI `servers` list. HTTPS only: "زیبال تنها به درخواست‌هایی که تحت دامنه https ارسال می‌شوند پاسخ خواهد داد" [src: ipg.json].
- Sandbox: no separate host. A shared test account is enabled by sending `merchant: "zibal"` to the same production URLs; it lets you "test all features and services" [src: ipg.json]. Zibal's own agent-skill page repeats "برای تست از مقدار zibal استفاده کنید" [src: https://help.zibal.ir/ai/zibal-payment-skill/].
- Sandbox test credentials: merchant `zibal`. No test card numbers, test bank page behaviour, or forced-failure triggers: not documented (searched: ipg.json, help.zibal.ir/article/how-get-and-set-up-online-payment-gateway/, help.zibal.ir/ai/zibal-payment-skill/). The gateway-setup article does not mention a test mode [src: https://help.zibal.ir/article/how-get-and-set-up-online-payment-gateway/].
- Whether the test merchant enforces the IP allowlist, the Referer rule, or the domain match on `callbackUrl`: not documented (searched: ipg.json, help articles above).
- Referer self-check endpoint: `gateway.zibal.ir/referer/check` shows the Referer Zibal received (registered domain = correct, empty = none sent) [src: https://help.zibal.ir/article/referer-error-payment-gateway/].

## 3. Credentials

| Name | Format | Secret | Where obtained |
|---|---|---|---|
| `merchant` | string (merchant code, "کد مرچنت"; example `zibal` for test) | Treat as secret. It is the sole authenticator; Zibal's skill page says never commit it to a repo | Zibal panel, gateway page. Issued right after Shaparak final approval [src: https://help.zibal.ir/article/how-get-and-set-up-online-payment-gateway/] [src: https://help.zibal.ir/ai/zibal-payment-skill/] |
| `allowedIps` (not sent on wire) | list of server IPs, configured in the panel under "آدرس آی‌پی‌های مجاز" | no | Panel gateway settings. Operational prerequisite, not an adapter field [src: https://help.zibal.ir/article/what_is_invalid_ip/] |
| registered website domain (not sent on wire) | root domain | no | Entered when creating the gateway; cannot be edited later, a new domain needs a new gateway [src: https://help.zibal.ir/article/how-get-and-set-up-online-payment-gateway/] |

Zod sketch for the adapter: `{ merchant: z.string().min(1) }`. The adapter also needs a non-credential setting for the registered domain, so it can build the Referer-safe redirect page.
Wallet/fee settings (`feeMode`, multiplexing sub-merchant ids) are per-request, see 6.1.

## 4. Authentication

- JSON calls (`/v1/request`, `/v1/verify`, `/v1/inquiry`, `/request/lazy`, `/verify`): the `merchant` field in the JSON body. No header, no signature, no token [src: ipg.json].
- Optional IP restriction: "امکان وجود دارد که درگاه خود را به IP (های) مشخصی محدود کنید" [src: ipg.json]. The setup article is firmer: servers must be entered, and connections from undefined IPs or from IPs outside Iran are not allowed [src: https://help.zibal.ir/article/how-get-and-set-up-online-payment-gateway/]. Violation returns result `115`. So the adapter must run from an Iranian IP that is on the allowlist.
- `/start/{trackId}`: no credentials, but the `Referer` request header is mandatory (see 6.2).
- No OAuth.

## 5. Money

- Wire unit: IRR (rials). "مبلغ کل سفارش (به ریال)" [src: ipg.json]. Zibal's agent skill also says "مبلغ همیشه به ریال ارسال می‌شود" [src: https://help.zibal.ir/ai/zibal-payment-skill/]. Verify and inquiry return `amount` in rials too.
- Type: JSON integer, `int64` [src: ipg.json]. Fractions: not documented (searched: ipg.json); send integers only.
- Minimum: 1,000 IRR (result `105`: "amount باید حداقل 1,000 ریال باشد") [src: ipg.json].
- Maximum: result `113` says the overall ceiling is 4,000,000,000 IRR and a gateway may have a lower ceiling [src: ipg.json]. The setup article states 200 million toman (= 2,000,000,000 IRR) per transaction and per national code per day, and 25 million toman per day for crypto-trading gateways [src: https://help.zibal.ir/article/how-get-and-set-up-online-payment-gateway/]. Sources disagree; the reference trusts the lower figure (2,000,000,000 IRR) as the safe default, and the per-gateway limit shown in the panel as the truth. See section 11.
- Adding fees on the merchant side: `amount` is the total charged to the customer; the adapter may add a surcharge before calling. Zibal fee deduction is separate: `feeMode` 0 deducts from the transaction, 1 deducts from the gateway's linked wallet [src: ipg.json]. Whether Zibal prohibits merchant-side customer surcharges: not documented (searched: ipg.json, help articles).
- Conversion for IRT-based invoices: multiply by 10 on request; on verify, check `amount` is the expected IRR value before dividing.

## 6. Operations

All JSON calls: `POST`, `Content-Type: application/json`, UTF-8. HTTP-level behaviour (status codes other than 200, rate limits, timeouts): not documented (searched: ipg.json); every documented response is HTTP 200 with a `result` field, so treat `result` as the status and non-200/network errors as `retryable`.

### 6.1 Token / request

- `POST https://gateway.zibal.ir/v1/request`, JSON [src: ipg.json]

| Field | Type | Req | Constraints | Meaning |
|---|---|---|---|---|
| `merchant` | string | yes | | Auth. `zibal` for test |
| `amount` | integer (int64) | yes | >= 1000, <= gateway ceiling | Total order amount in IRR |
| `callbackUrl` | string | yes | max 5,000 chars (result `117`), must start with http/https, domain must match the gateway's registered website (`106`), missing = `140` | Where the customer returns |
| `description` | string | no | | Order note shown in reports |
| `orderId` | string | no | Documented as "unique order id (optional, used in reports)". Whether uniqueness is enforced: not documented (searched: ipg.json) | Merchant order reference, echoed in callback, verify and inquiry |
| `mobile` | string | no | e.g. `09123456789` | Customer mobile; the payment page then offers the customer's saved cards |
| `allowedCards` | string[] | no | 16-digit card numbers | Restrict payment to these cards |
| `nationalCode` | string | no | 10 digits (`114` if invalid) | If sent, card owner's national code must match or the transaction is blocked |
| `checkMobileWithCard` | boolean | no | | Match `mobile` against the card |
| `percentMode` | integer | no | 0 or 1; default 0 (`107` otherwise) | 1 = multiplexing `amount` values are percentages |
| `feeMode` | integer | no | 0 or 1 (`116` if not an integer) | 0 = fee deducted from the transaction; 1 = deducted from gateway wallet (not supported in "پرداختیاری") |
| `multiplexingInfos` | object[] | no | each item needs `bankAccount` or `subMerchantId` (`118`) | Settlement split (تسهیم), see below |

`multiplexingInfos[]` item: `bankAccount` (string, beneficiary IBAN/sheba), `subMerchantId` (string, beneficiary id; `self` = the main merchant), `amount` (integer, amount or percent), `wagePayer` (boolean, who pays the fee; only effective with `feeMode: 0`; if none is set the fee comes from `subMerchantId: self`) [src: ipg.json]. Constraints: sum of shares must equal `amount` (`111`), beneficiaries must be valid (`108`) and active (`109`), with `feeMode: 0` a `wagePayer` or a `self` item must exist (`110`), the fee payer's share must cover the fee (`141`), wallet must cover the fee for `feeMode: 1` (`112`).

Response (HTTP 200):

| Field | Type | Meaning |
|---|---|---|
| `result` | integer | `100` = success; other values in section 8 |
| `trackId` | integer (int64, e.g. `15966442233311`) | Payment session id. Use for start, verify, inquiry |
| `message` | string | `success` or an error text |

Example [src: ipg.json]:
```json
// request
{"merchant":"zibal","amount":160000,"callbackUrl":"https://yourapiurl.com/callback.php","description":"Hello World!","orderId":"ZBL-7799","mobile":"09123456789"}
// response
{"trackId":15966442233311,"result":100,"message":"success"}
```
- Error shape: `result` != 100; `trackId` absent (shape on error: not documented, searched: ipg.json; the `message` field is documented as "پیغام حاوی نتیجه درخواست").
- Idempotency: not documented (searched: ipg.json). Each call is assumed to create a new session with a new `trackId`; the adapter must not retry blindly after a timeout, because a retry may create a second session. A session whose `trackId` is lost simply expires unpaid.
- Deadline: session expiry time for an unpaid `trackId`: not documented (searched: ipg.json, help.zibal.ir articles).

### 6.2 Redirect (start)

- `GET https://gateway.zibal.ir/start/{trackId}` [src: ipg.json]
- Path param `trackId` (string). Header `Referer` (required): its root domain must match the gateway's registered website; otherwise the customer is not taken to the payment page [src: ipg.json].
- Matching is on the root domain. Subdomains and paths are ignored (`api.test.ir` equals `test.ir`). Three values must agree: the registered domain, the `callbackUrl` domain, the `/start` Referer. The purpose is Shaparak transaction logging [src: https://help.zibal.ir/article/why-referrer-header-is-required].
- Apps and bots (no automatic Referer): OpenAPI says set the header manually (example value `android-app://com.example.yourapp`) [src: ipg.json]. Zibal's later troubleshooting article says the opposite for a pure server-side value: do not set the Referer on the backend, the browser must generate it; use an intermediate page on the registered domain that renders in the browser and sends the user on, and a server-side 301/302 alone is not enough [src: https://help.zibal.ir/article/referer-error-payment-gateway/]. The reference trusts the troubleshooting article for end-user browser flows (it is the newer, more specific text) and the OpenAPI note only for native app WebViews.
- Redirect URL the adapter returns: `https://gateway.zibal.ir/start/{trackId}`.
- `/start/{trackId}/direct` exists in the shetabit driver (`mode: direct`) [secondary: https://raw.githubusercontent.com/shetabit/multipay/master/src/Drivers/Zibal/Zibal.php]. Not in the primary docs; do not use without confirming.
- Response: browser lands on Zibal's payment page; on a Referer failure the page shows "Referer خالی یا نامعتبر" [src: https://help.zibal.ir/article/referer-error-payment-gateway/]. No JSON.

### 6.3 Callback

See section 7.

### 6.4 Verify

- `POST https://gateway.zibal.ir/v1/verify`, JSON [src: ipg.json]

| Field | Type | Req | Meaning |
|---|---|---|---|
| `merchant` | string | yes | Auth |
| `trackId` | integer (int64) | yes | Session to confirm |

Response:

| Field | Type | Meaning |
|---|---|---|
| `result` | integer | `100` verified now, `201` already verified, others in section 8 |
| `message` | string | `success` or error text |
| `status` | integer | Payment status table (section 8). `1` = paid and verified |
| `amount` | integer | Order amount, IRR |
| `paidAt` | string | ISO date-time, only when paid, e.g. `2018-03-25T23:43:01.053000` |
| `refNumber` | integer | Bank reference, only when paid |
| `cardNumber` | string | Masked payer card, e.g. `62741****44` |
| `description` | string | Order description, only when paid |
| `orderId` | string | Order id, only when paid |
| `multiplexingInfos` | array | Split info, only for split transactions |

Example [src: ipg.json]:
```json
// request
{"merchant":"zibal","trackId":15966442233311}
// response
{"paidAt":"2018-03-25T23:43:01.053000","amount":1600,"result":100,"status":1,"refNumber":12312,"description":"Hello World!","cardNumber":"62741****44","orderId":"2211","message":"success"}
```
- Idempotency: yes. A second call returns `result: 201` ("قبلا تایید شده") [src: ipg.json]. Whether a 201 response also carries the full paid fields (`amount`, `refNumber`, `paidAt`): not documented (searched: ipg.json); shetabit treats 201 as "previously verified" with no receipt [secondary: https://raw.githubusercontent.com/shetabit/multipay/master/src/Drivers/Zibal/Zibal.php]. For a safe `already-verified` outcome, follow a `201` with an inquiry (6.5) to read the amount.
- Deadline: for the normal flow, how long Zibal waits for verify before it reverses the payment: not documented (searched: ipg.json, help.zibal.ir articles). The Lazy flow documents 20 minutes (6.6). Verify as soon as the callback arrives.
- The verified `amount` must be compared by the adapter with the expected amount. Do not trust the callback's `success`.

### 6.5 Inquiry

- `POST https://gateway.zibal.ir/v1/inquiry`, JSON [src: ipg.json]
- Request: `merchant` (string, required), `trackId` (integer, required).
- Response: all verify fields except it adds `createdAt` (ISO, session creation), `verifiedAt` (ISO, verification time), `wage` (integer, fee in IRR). `result` values: `100` (report created), `102`, `103`, `104`, `203`. `status` as in the status table. `multiplexingInfos` items may include `walletID`.
- Example response [src: ipg.json]:
```json
{"message":"success","result":100,"refNumber":12312,"paidAt":"2022-07-06T14:18:21.742000","verifiedAt":"2022-07-06T14:18:21.742000","status":1,"amount":10000,"orderId":"231","description":"Hello World !","cardNumber":"62741****44","multiplexingInfos":null,"wage":0,"createdAt":"2022-07-06T14:17:52.918000"}
```
- Read-only and idempotent. Does not verify; it reports. Docs say call it "in any step of payment when you need information and status". Use it for the reconciler.

### 6.6 Lazy mode (alternate request/verify pair)

Lazy exists for merchants who verify on their side. If the merchant does not send the confirmation within 20 minutes after the customer pays at the bank, the amount is returned to the payer's card ("در صورتی که پس از ۲۰ دقیقه پس از پرداخت ... تاییدیه پرداخت ارسال نشود، مبلغ تراکنش به شماره کارت پرداختی بازگشت داده می‌شود") [src: ipg.json]. Other differences from the normal flow are in the sent and received parameters (callback body, status handling).

- Request: `POST https://gateway.zibal.ir/request/lazy` (note: no `/v1`). Same body as 6.1; `allowedCards` together with Lazy "is not recommended". Response same shape (`trackId`, `result`, `message`). Result table is identical to the normal request table.
- Start: same `/start/{trackId}` [src: ipg.json documents only one start path].
- Callback: HTTP `POST` with JSON body, see section 7.
- Verify: `POST https://gateway.zibal.ir/verify` (no `/v1`), body `merchant`, `trackId`; response same fields as 6.4 without `wage`. Result table adds `-1` ("another request for this transaction is being processed").
- Idempotency: `201` on repeat; `-1` when two verify calls overlap.
- Whether the normal (non-Lazy) flow also auto-refunds unverified payments: not documented (searched: ipg.json, help.zibal.ir). Whether a merchant must enable Lazy in the panel before the `/lazy` paths work: not documented (searched: ipg.json).
- The adapter should support normal mode only in v1 unless the engine needs the 20-minute auto-refund; Lazy changes the callback to POST JSON.

### 6.7 Eligibility, settle/confirm, cancel, update, reverse

Not applicable. Zibal is not BNPL; verify is the only confirmation step. No cancel, update or reverse endpoint is documented in the IPG OpenAPI (searched: ipg.json, help.zibal.ir/IPG/API/, help.zibal.ir search for refund/reverse).

### 6.8 Refund

- Refund exists as a product feature: one click from the panel, or "through web service", full or partial, back to the payer's card, no card number or sheba needed, at any hour, with unique ids to prevent duplicate refunds. It requires Zibal corporate banking (بانکداری شرکتی) to be connected first [src: https://zibal.ir/ipg/refund].
- Cancelling a mistaken transaction is possible only before funds are transferred and within 60 minutes [src: https://zibal.ir/ipg/refund].
- API endpoint, request and response fields, error codes: not documented (searched: ipg.json, https://zibal.ir/ipg/refund, help.zibal.ir/ai/zibal-payment-skill/). The refund page links to help.zibal.ir/#docs but gives no path. The IPG OpenAPI has no refund path. Treat refund as manual (panel) for the adapter: in line with section 7.7 of the engine spec ("Manual (Zibal...)"). Ask Zibal support (02191007053) for the refund/"ebank" API spec before building `capabilities.refund`.
- Status codes `15` (refunded), `16` (refunding), `18` (reversed) appear in the status table, so inquiry shows refund state.

## 7. Callback

Normal flow [src: ipg.json]:
- Method: `GET` to `callbackUrl`, parameters in the query string. The customer's browser performs the redirect.
- Example: `https://yourcallbackurl.com/callback?trackId=9900&success=1&status=2&orderId=1`

| Parameter | Meaning |
|---|---|
| `success` | `1` if the transaction succeeded, otherwise `0` |
| `trackId` | Payment session id (use this to look up the attempt) |
| `orderId` | The `orderId` sent in request, if any |
| `status` | Payment status code (status table). After a successful payment it is `2` (paid, not verified) |

- Success vs cancel: `success=1` with `status=2` means paid, pending verify. `success=0` with `status=3` is a user cancel by the status table meaning; other status values (4-12, 21) are card or switch failures. The docs do not give a mapping per `success`/`status` pair beyond the tables (searched: ipg.json).
- shetabit accepts `success` in `[1, 2]` and treats anything else as failed [secondary: https://raw.githubusercontent.com/shetabit/multipay/master/src/Drivers/Zibal/Zibal.php]. The primary docs only define 1 and 0, so the adapter should not special-case 2; it should call verify whenever `trackId` is known and let `result`/`status` decide.
- Trust: all four values are untrusted query data. Only the verify (or inquiry) response is authoritative for paid state and `amount`. Zibal's own skill page also says never trust `success=1` and compare the verified amount with the order [src: https://help.zibal.ir/ai/zibal-payment-skill/].
- The callback authenticates by nothing (no signature). Verify with `trackId` plus the stored attempt.
- Repeat callbacks: the browser can hit the URL twice; verify `201` makes this safe.

Lazy flow [src: ipg.json]: `POST` with a JSON body.
```json
{"success":"1","trackId":"15966442233311","orderId":"1234","status":null,"cardNumber":"62741****44","hashedCardNumber":"432DA439OSD345"}
```
`status` is null ("the merchant decides the order status; the order has no status until verified"). Adds `cardNumber` (masked) and `hashedCardNumber`. Values arrive as strings. `parseCallback` must accept both GET query and POST JSON if Lazy is ever enabled.

## 8. Status and error codes

Adapter outcomes: `paid | already-verified | pending | failed | cancelled | retryable`. Persian text is the docs' wording. [src: ipg.json] for every row unless noted.

### 8.1 Payment status (`status`, in callback, verify, inquiry)

| Code | Meaning (English) | Persian | Outcome |
|---|---|---|---|
| -1 | Waiting for payment | در انتظار پرداخت | pending |
| -2 | Internal error | خطای داخلی | retryable (re-inquire; fail after the reconciler threshold) |
| 1 | Paid and verified | پرداخت شده - تاییدشده | paid |
| 2 | Paid, not yet verified | پرداخت شده - تاییدنشده | pending (call verify now) |
| 3 | Cancelled by user | لغوشده توسط کاربر | cancelled |
| 4 | Invalid card number | شماره کارت نامعتبر می‌باشد. | failed |
| 5 | Insufficient balance | موجودی حساب کافی نمی‌باشد. | failed |
| 6 | Wrong password | رمز واردشده اشتباه می‌باشد. | failed |
| 7 | Too many requests | تعداد درخواست‌ها بیش از حد مجاز می‌باشد. | failed |
| 8 | Daily online payment count exceeded | تعداد پرداخت اینترنتی روزانه بیش از حد مجاز می‌باشد. | failed |
| 9 | Daily online payment amount exceeded | مبلغ پرداخت اینترنتی روزانه بیش از حد مجاز می‌باشد. | failed |
| 10 | Invalid card issuer | صادرکننده‌ی کارت نامعتبر می‌باشد. | failed |
| 11 | Switch error | خطای سوییچ | failed |
| 12 | Card unreachable | کارت قابل دسترسی نمی‌باشد. | failed |
| 15 | Transaction refunded | تراکنش استرداد شده | failed (money returned; record as refunded) |
| 16 | Transaction being refunded | تراکنش در حال استرداد | pending (re-inquire) |
| 18 | Transaction reversed | تراکنش ریورس شده | failed (money returned) |
| 21 | Invalid merchant | پذیرنده نامعتبر است | failed |

Codes 13, 14, 17, 19, 20 are not in the table (searched: ipg.json). Treat unknown status as `failed` if `success=0`, else `pending` and inquire.

### 8.2 Request result codes (`/v1/request`, also `/request/lazy`)

| Code | Meaning | Persian | Outcome |
|---|---|---|---|
| 100 | Success | با موفقیت انجام شد. | paid (request succeeded; continue to redirect) |
| 102 | merchant not found | merchant یافت نشد. | failed (config) |
| 103 | merchant inactive / contract not signed | merchant غیرفعال / عدم امضا قرارداد درگاه مربوطه | failed (config) |
| 104 | merchant invalid | merchant نامعتبر | failed (config) |
| 105 | amount below 1,000 IRR | amount باید حداقل 1,000 ریال باشد. | failed |
| 106 | callbackUrl invalid (needs http/https, domain must match registered site) | callbackUrl نامعتبر می‌باشد. (باید با http یا https شروع شود و دامنه آن با وب‌سایت ثبت‌شده برای درگاه مرتبط باشد) | failed (config) |
| 107 | percentMode invalid (0 or 1 only) | percentMode نامعتبر می‌باشد. (تنها 0 و 1 قابل قبول هستند) | failed |
| 108 | One or more multiplexing beneficiaries invalid | یک یا چند ذی‌نفع در multiplexingInfos نامعتبر می‌باشند. | failed |
| 109 | One or more beneficiaries inactive | یک یا چند ذی‌نفع در multiplexingInfos غیرفعال می‌باشند. | failed |
| 110 | feeMode 0 but no wagePayer and no `self` item | در حالت feeMode: 0، هیچ آیتمی در multiplexingInfos به‌عنوان wagePayer مشخص نشده و ذی‌نفع self هم در آن وجود ندارد. | failed |
| 111 | amount differs from sum of shares | amount با مجموع سهم‌ها در multiplexingInfos برابر نمی‌باشد. | failed |
| 112 | Fee wallet balance insufficient | موجودی کیف پول کارمزد جهت کسر کارمزد کافی نیست. | failed (ops: top up wallet) |
| 113 | amount above ceiling (global 4,000,000,000 IRR; gateway may be lower) | amount مبلغ تراکنش از سقف مجاز بیشتر است. (سقف کلی 4,000,000,000 ریال است و ممکن است برای درگاه شما سقف کمتری تعیین شده باشد) | failed |
| 114 | nationalCode invalid | کد ملی ارسالی نامعتبر است. | failed |
| 115 | Server IP not registered in panel | ip شما در پنل کاربری ثبت نشده است. | failed (config) |
| 116 | feeMode invalid (integer only) | feeMode نامعتبر می‌باشد. (تنها عدد صحیح قابل قبول است) | failed |
| 117 | callbackUrl longer than 5,000 chars | طول callbackUrl بیش از حد مجاز است. (حداکثر 5,000 کاراکتر) | failed |
| 118 | multiplexingInfos structure invalid (each item needs `bankAccount` or `subMerchantId`) | ساختار multiplexingInfos نامعتبر است. (هر آیتم باید یکی از فیلدهای bankAccount یا subMerchantId را داشته باشد) | failed |
| 140 | callbackUrl not sent | callbackUrl ارسال نشده است. | failed |
| 141 | Fee payer's share smaller than the fee | سهم ذی‌نفعی که کارمزد از آن کسر می‌شود (wagePayer یا self) از مبلغ کارمزد کمتر است. | failed |

For request, only `100` is success; any other code is `failed`. Network errors, timeouts and non-200 HTTP are `retryable` (but see the request idempotency note in 6.1).

### 8.3 Verify result codes (`/v1/verify`)

| Code | Meaning | Persian | Outcome |
|---|---|---|---|
| 100 | Verified now | با موفقیت تایید شد. | paid |
| 102 | merchant not found | merchant یافت نشد. | failed (config) |
| 103 | merchant inactive | merchant غیرفعال | failed (config) |
| 104 | merchant invalid | merchant نامعتبر | failed (config) |
| 115 | IP not registered | ip شما در پنل کاربری ثبت نشده است. | failed (config) |
| 201 | Already verified | قبلا تایید شده | already-verified |
| 202 | Order unpaid or failed (see status table) | سفارش پرداخت نشده یا ناموفق بوده است. (جهت اطلاعات بیشتر جدول وضعیت‌ها را مطالعه کنید) | failed. Use `status` from the same response: `-1`/`2` read as pending, `3` as cancelled |
| 203 | trackId invalid | trackId نامعتبر می‌باشد. | failed |

### 8.4 Inquiry result codes (`/v1/inquiry`)

| Code | Meaning | Persian | Outcome |
|---|---|---|---|
| 100 | Report created | با موفقیت گزارش ایجاد شد. | map by `status` (8.1) |
| 102 | merchant not found | merchant یافت نشد. | failed (config) |
| 103 | merchant inactive | merchant غیرفعال | failed (config) |
| 104 | merchant invalid | merchant نامعتبر | failed (config) |
| 203 | trackId invalid | trackId نامعتبر می‌باشد. | failed |

### 8.5 Lazy verify result codes (`/verify`)

Same as 8.3 plus:

| Code | Meaning | Persian | Outcome |
|---|---|---|---|
| -1 | Another request for this transaction is being processed | درخواست دیگری برای این تراکنش در حال پردازش است. | retryable |

Lazy request codes: identical to 8.2 [src: ipg.json].

Lead check: the old parked spec (docs/superpowers/specs/2026-11-22-payment-module-design.md section 1.2) lists 100, 201, 102-106, 113, 202, 203 and statuses -1, -2, 1, 2, 3, 4-18. All confirmed by ipg.json. It lists "Status 4 through 18 (Card/Switch failures, refunds, reversals)" as a range; the real table skips 13, 14, 17 and adds 21. It omits 107-112, 114-118, 140, 141, and Lazy `-1`. Its `min 100 IRT` equals 1,000 IRR (confirmed).

## 9. BNPL specifics

Not applicable.

## 10. Gotchas

1. `/start` needs `Referer`, matching the root domain of the registered site and of `callbackUrl`; the browser sets it, apps/bots/WebViews and `Referrer-Policy` headers break it [src: https://help.zibal.ir/article/why-referrer-header-is-required] [src: https://help.zibal.ir/article/referer-error-payment-gateway/]. Docs differ on whether a server may set it (see 6.2).
2. `callbackUrl` domain must equal the registered gateway domain, else `106`; the gateway's domain cannot be changed after creation [src: ipg.json] [src: https://help.zibal.ir/article/how-get-and-set-up-online-payment-gateway/]. The engine's `PAYMENT_CALLBACK_URL` domain must be the gateway domain.
3. Verify is mandatory. The callback only reports; the payment is finished by `/v1/verify` [src: ipg.json]. Lazy mode auto-refunds after 20 minutes without verify [src: ipg.json].
4. `201` on verify means success already recorded. Do not throw [src: ipg.json].
5. `trackId` is an int64 (example `15966442233311`, 14 digits). It is below 2^53, but parse it as a number carefully or keep it as a string internally and send as JSON number in verify. Callback delivers it as a string.
6. `status` `2` in the callback means "paid but unverified". It does not mean paid-and-final [src: ipg.json].
7. IP allowlist and Iran-only access: calls from non-allowlisted or non-Iranian IPs fail with `115` [src: ipg.json] [src: https://help.zibal.ir/article/how-get-and-set-up-online-payment-gateway/]. A reverse proxy, serverless or foreign host will fail.
8. Lazy endpoints have different paths: `/request/lazy` and `/verify`, with no `/v1` prefix [src: ipg.json].
9. Callback in Lazy mode is POST JSON; normal mode is GET query [src: ipg.json].
10. Amount unit is IRR, while the engine invoice may be IRT. Convert on request; compare verify `amount` after conversion [src: ipg.json].
11. Test merchant `zibal` is shared by everyone, so `orderId`/`trackId` lookups against it are not private; the engine already refuses it in live mode (engine spec section 8) [src: ipg.json].
12. Shaparak ceiling: per-transaction and per-national-code-per-day limits are set by policy (200 million toman) [src: https://help.zibal.ir/article/how-get-and-set-up-online-payment-gateway/].
13. `merchant`-only authentication: no request signing, so a leaked merchant code lets anyone with an allowed IP create sessions. Keep it sealed.

## 11. Open questions

1. Refund API: endpoint, auth, fields. The refund page says a web service exists but gives no path. Ask Zibal support or request the corporate-banking/ebank API docs.
2. Does the normal (non-Lazy) flow also auto-refund unverified payments, and after how long? Only Lazy documents 20 minutes.
3. Lazy: is it enabled per merchant in the panel, or open to all, and does the normal `/start` page work for lazy `trackId`s?
4. Does verify `201` return the full paid payload (`amount`, `refNumber`, `paidAt`)? Test against a sandbox session verified twice.
5. Per-transaction maximum: 4,000,000,000 IRR (code 113 text) vs 200 million toman = 2,000,000,000 IRR (setup article). Confirm the real gateway limit in the panel.
6. Behaviour of test merchant `zibal`: fake bank page, test cards, failure simulation, whether Referer/IP/domain rules apply.
7. Session expiry of an unpaid `trackId`, and whether `orderId` must be unique.
8. Referer: can a backend-fetched `/start` with a manual `Referer` header work for browser flows, or only for native apps? The two Zibal pages disagree.
9. `/start/{trackId}/direct` (seen only in shetabit multipay): what it does.
10. HTTP status codes and error body shape on malformed JSON or missing `merchant`.

## 12. Sources

Primary (accessed 2026-12-12):
- https://api.zibal.ir/static/helpdocs/ipg.json (OpenAPI 3.1.1 file behind https://help.zibal.ir/IPG/API/; all endpoints, schemas, callback text, status and result tables)
- https://help.zibal.ir/IPG/API/ (JS viewer for the file above; the rendered page alone shows only a loading message)
- https://help.zibal.ir/article/why-referrer-header-is-required
- https://help.zibal.ir/article/referer-error-payment-gateway/
- https://help.zibal.ir/article/what_is_invalid_ip/
- https://help.zibal.ir/article/how-get-and-set-up-online-payment-gateway/
- https://zibal.ir/ipg/refund
- https://help.zibal.ir/ai/zibal-payment-skill/ (provider-published agent skill, `zibalco/zibal-payment-skill`)

Secondary (accessed 2026-12-12):
- https://raw.githubusercontent.com/shetabit/multipay/master/src/Drivers/Zibal/Zibal.php
- https://raw.githubusercontent.com/shetabit/multipay/master/config/payment.php

Not reachable: https://docs.zibal.ir (DNS failure).

Internal lead (not a source): docs/superpowers/specs/2026-11-22-payment-module-design.md section 1.2, checked against the primary sources above.
