# Zibal gateway reference

- Slug: `zibal` · Kind: intermediary IPG
- Researched: 2026-12-12 · Primary docs: https://help.zibal.ir/IPG/API/ (JS viewer over the OpenAPI file https://api.zibal.ir/static/helpdocs/ipg.json), https://help.zibal.ir/platform/ (JS viewer over https://api.zibal.ir/static/helpdocs/platform.json, refund API) · API version: OpenAPI `info.version` `1.0.0` for both files. Checkout paths are `/v1/*`, except the two Lazy endpoints, which have no version prefix.

Citation shorthand. Both help.zibal.ir viewers render only a loading message without JavaScript. Their entire content is a JSON file, read directly on 2026-12-12.
- `[src: ipg.json]` = `[src: https://api.zibal.ir/static/helpdocs/ipg.json]` (IPG checkout reference, code tables, callback text).
- `[src: platform.json]` = `[src: https://api.zibal.ir/static/helpdocs/platform.json]` (platform API: refund, reverse, reports; Bearer-token auth).
- `[src: skill/<file>]` = `[src: https://raw.githubusercontent.com/zibalco/zibal-payment-skill/main/<file>]` (provider-published agent skill, docs snapshot 2026-11-02).
- `[observed: <what>]` = a live probe on 2026-12-12 against `https://gateway.zibal.ir` with the public test merchant `zibal` and the test payment page. It shows what the test environment does. It is not documentation. Production behaviour may differ.
- Persian messages are quoted from the code tables in ipg.json / platform.json.

## 1. Summary

Flow: `POST /v1/request` returns a `trackId` -> redirect the customer's browser to `GET https://gateway.zibal.ir/start/{trackId}` (the `Referer` header must match the gateway's registered domain) -> after payment Zibal sends the browser back to `callbackUrl` with a GET query string (`success`, `status`, `trackId`, `orderId`) -> the merchant calls `POST /v1/verify` with `trackId` -> `POST /v1/inquiry` any time. [src: ipg.json]
Wire unit is IRR (rials), JSON integer. Auth is the `merchant` string in every JSON body, plus an optional (setup article: required) server-IP allowlist. [src: ipg.json] [src: https://help.zibal.ir/article/how-get-and-set-up-online-payment-gateway/]
Biggest gotchas: (1) `/start` needs a `Referer` whose root domain matches the registered domain and the `callbackUrl` domain, so native apps, bots and `Referrer-Policy: no-referrer` break it; (2) verify `201` is a success-already-verified signal and, in the test environment, carries no amount; (3) the callback is unsigned, and only verify/inquiry decide payment; (4) a non-Lazy verify deadline is not documented, while Lazy auto-refunds after 20 minutes. [src: ipg.json] [src: https://help.zibal.ir/article/why-referrer-header-is-required]
Refund is an API: `POST https://api.zibal.ir/v1/account/refund` with a Bearer token, available only with corporate banking (بانکداری شرکتی) activated. See 6.10. [src: platform.json]

## 2. Environments

- Production API and payment page: `https://gateway.zibal.ir`. This is the only server in the IPG OpenAPI `servers` list. HTTPS only: "زیبال تنها به درخواست‌هایی که تحت دامنه https ارسال می‌شوند پاسخ خواهد داد" [src: ipg.json].
- Platform API (refund, reports): `https://api.zibal.ir` [src: platform.json].
- Foreign-hosted fallback: Zibal announced `gateway.zibal.io` and `api.zibal.io` ("سرور خارج از ایران") as alternates to `gateway.zibal.ir` and `api.zibal.ir` during connectivity problems; switch the host in the integration, then switch back [src: https://t.me/s/zibal_ir/588]. Zibal's WooCommerce plugin tries both gateway hosts [secondary: https://raw.githubusercontent.com/zibalco/zibal-payment-gateway-for-woocommerce/master/class-wc-gateway-zibal.php]. Whether a session created on one host can be started or verified on the other, and how the IP allowlist treats the fallback hosts: not documented (searched: ipg.json, https://t.me/s/zibal_ir/588).
- Sandbox: no separate host. Sending `merchant: "zibal"` to the production URLs uses a shared test account that exercises "all features and services" [src: ipg.json]. The provider skill repeats "برای تست از مقدار zibal استفاده کنید" [src: https://help.zibal.ir/ai/zibal-payment-skill/].
- Sandbox behaviour (observed, not documented):
  - `/start/{trackId}` for a test session renders a page "درگاه تست" with two buttons: "پرداخت تستی موفق" (test success) and "پرداخت تستی ناموفق" (test failure). Success continues to `callbackUrl?success=1&status=2&trackId=..&orderId=..`; failure/cancel to `callbackUrl?success=0&status=3&trackId=..&orderId=..`. The page states that no money moves. [observed: GET /start/{trackId}, then GET /redirect/{id} and /redirect/{id}?cancel=1]
  - The test merchant did not enforce the `Referer` rule (page rendered with and without a `Referer`), accepted a non-registered `callbackUrl` domain (`https://example.com/cb`) and an `ftp://` callbackUrl, accepted a repeated `orderId`, and did not reject a non-allowlisted IP. [observed: POST /v1/request and GET /start, merchant `zibal`]
  - A Lazy session (`/request/lazy`) on the test merchant still returned to `callbackUrl` with a GET query string, not the documented Lazy POST JSON; `/verify` and `/v1/verify` both verified it. [observed: POST /request/lazy, GET /redirect/{id}, POST /verify]
  - Test cards, forced-failure triggers other than the two buttons, and a stable sandbox for the production-only rules (Referer, IP, domain match): not documented (searched: ipg.json, https://help.zibal.ir/article/how-get-and-set-up-online-payment-gateway/, https://help.zibal.ir/ai/zibal-payment-skill/).
- The test host was intermittently slow or erroring during probing (several timeouts; one HTTP 500, see section 6 intro). Do not size production timeouts from it. [observed]
- Referer self-check page: `https://gateway.zibal.ir/referer/check` shows the `Referer` Zibal received (registered domain = correct, empty = none sent, other domain = wrong) [src: https://help.zibal.ir/article/referer-error-payment-gateway/].

## 3. Credentials

| Name | Format | Secret | Where obtained |
|---|---|---|---|
| `merchant` | non-empty string, the gateway's "کد مرچنت" (test value `zibal`; production format and length not documented, searched: ipg.json, setup article) | yes for live values. It is the sole body authenticator, and the provider skill says never commit it [src: skill/SKILL.md] | Zibal panel, payment-gateway page. Issued right after final Shaparak approval of the gateway [src: https://help.zibal.ir/article/how-get-and-set-up-online-payment-gateway/] |
| `allowedIps` (not sent on the wire) | server IPs of the merchant backend | no | Panel gateway settings, "آدرس آی‌پی‌های مجاز". Operational prerequisite [src: https://help.zibal.ir/article/what_is_invalid_ip/] |
| registered website domain (not sent on the wire) | root domain, e.g. `zibal.ir` | no | Entered when the gateway is created. The site address and gateway name cannot be edited later; a new domain needs a new gateway [src: https://help.zibal.ir/article/how-get-and-set-up-online-payment-gateway/] |
| `accessToken` (optional, only for refund/report APIs) | Bearer API token | yes | Panel: account / developers / API Tokens. Unlimited tokens per account, each can carry IP restrictions and a permission scope [src: platform.json] |
| `corporateAccountId` (optional, only for refund) | string, e.g. `677b99b16f38030013011ed7` | no | The id of the linked corporate-banking account; sent as `accountId` in the refund call [src: platform.json] |

Zod sketch: `{ merchant: z.string().min(1), refund: z.object({ accessToken: z.string().min(1), accountId: z.string().min(1) }).optional() }`. The registered domain is a non-credential setting the adapter needs, so it can build a Referer-safe start page. The gateway's wallet/fee settings (`feeMode`, split recipients) are per-request, see 6.1.

## 4. Authentication

- Checkout JSON calls (`/v1/request`, `/v1/verify`, `/v1/inquiry`, `/request/lazy`, `/verify`): the `merchant` field in the JSON body. No header, signature or token [src: ipg.json].
- IP restriction: "امکان وجود دارد که درگاه خود را به IP (های) مشخصی محدود کنید" [src: ipg.json]. The setup article is firmer: the merchant must enter the site's server IPs, and connections from undefined IPs or from IPs outside Iran are not possible [src: https://help.zibal.ir/article/how-get-and-set-up-online-payment-gateway/]. Violation returns result `115` ("ip شما در پنل کاربری ثبت نشده است"). On an invalid-IP error Zibal shows the caller's egress IP, which can be copied into the allowlist [src: https://help.zibal.ir/article/what_is_invalid_ip/].
- `/start/{trackId}`: no credentials, but the `Referer` request header is mandatory (6.2).
- Platform API (refund, refund inquiry/list, transaction report): `Authorization: Bearer {ACCESS_TOKEN}`; Zibal answers only requests from IPs the merchant declared [src: platform.json].
- Callback signature or trusted source-IP list: not documented (searched: ipg.json, skill/references/callback.md). Treat all callback data as untrusted [src: skill/references/callback.md].
- No OAuth.

## 5. Money

- Wire unit: IRR (rials). "مبلغ کل سفارش (به ریال)" [src: ipg.json]; the provider skill: amount is always sent in rials [src: https://help.zibal.ir/ai/zibal-payment-skill/]. Verify and inquiry return `amount` in rials; inquiry `wage` is in rials. Refund `amount` is in rials [src: platform.json].
- Type: JSON integer, `int64` [src: ipg.json]. Fractions are not documented as valid; the test merchant accepted `1000.5` and returned a session [observed: POST /v1/request amount 1000.5]. Send integers only.
- Minimum: 1,000 IRR, inclusive ("amount باید حداقل 1,000 ریال باشد", result `105`) [src: ipg.json]. [observed: 1000 accepted, 999 gave `105` "amount<1000 IRR"]. An older PHP sample words `105` as "greater than 1,000"; ipg.json and the observation settle it as inclusive.
- Maximum: two documented figures that describe different layers.
  - Result `113`: the overall API ceiling is 4,000,000,000 IRR, and a gateway "may have a lower ceiling" [src: ipg.json]. [observed on the test merchant: 4,000,000,000 accepted, 4,000,000,001 gave `113` "amount>4000000000 IRR"].
  - Setup article: the per-transaction ceiling on the payment gateway is 200 million toman (= 2,000,000,000 IRR), and the per-national-code ceiling is also 200 million toman per day; Zibal sets a lower ceiling on a gateway whose business does not need the maximum; gateways in crypto trading are capped at 25 million toman per national code per day (Shaparak notice) [src: https://help.zibal.ir/article/how-get-and-set-up-online-payment-gateway/].
  - Reference position: 4e9 is the protocol ceiling, not a safe default. Default the adapter's per-attempt maximum to 2,000,000,000 IRR, make it configurable, and treat `113` as the authority. The real per-gateway ceiling is in the panel (section 11).
- Fees on the merchant side: `amount` is the total charged to the payer. Zibal's own fee is separate: `feeMode: 0` deducts it from the transaction, `feeMode: 1` from the gateway's linked fee wallet (not supported for "پرداختیاری" gateways) [src: ipg.json]. Whether Zibal prohibits merchant-side customer surcharges, and fee rounding: not documented (searched: ipg.json, setup article).
- IRT invoices: multiply by 10 exactly once on request; compare the verified rial `amount` with the stored rial amount.

## 6. Operations

All checkout calls: `POST`, `Content-Type: application/json`, UTF-8. ipg.json documents only HTTP 200 responses with the outcome in `result` [src: ipg.json]. HTTP-level behaviour otherwise: not documented for the checkout API (searched: ipg.json, skill/references/api.md). The platform API documents 200 for success, 400 for invalid requests and 500 for Zibal internal errors [src: platform.json]. On the test host a request once returned HTTP 500 with body `{"message":"<Persian internal-error text>","status":false,"result":-1,"traceId":"<id>"}` [observed: POST /v1/inquiry, HTTP 500]. Adapter rule: read `result`; treat a non-200 status, a `result` of `-1`, a timeout and a network error as `retryable`; never treat HTTP 200 alone as payment.

### 6.1 Request (create session)

`POST https://gateway.zibal.ir/v1/request`, JSON [src: ipg.json]

| Field | Type | Req | Constraints | Meaning |
|---|---|---|---|---|
| `merchant` | string | yes | | Auth. `zibal` for test |
| `amount` | integer (int64) | yes | >= 1,000 (`105`); <= ceiling (`113`) | Total order amount, IRR |
| `callbackUrl` | string | yes | max 5,000 chars (`117`); starts with http/https and domain matches the registered site (`106`); missing = `140` | Where the payer returns |
| `description` | string | no | length not documented | Order note shown in reports |
| `orderId` | string | no | documented as "unique order id (optional, used in reports)"; uniqueness not enforced on the test merchant [observed: same `orderId` sent twice, two sessions] | Merchant reference; echoed in callback, verify and inquiry |
| `mobile` | string | no | sample `09123456789`; format rule not documented | Payer mobile; the payment page then offers the payer's saved cards |
| `allowedCards` | string[] | no | 16-digit card numbers; "not recommended" with Lazy | Restricts payment to these cards |
| `nationalCode` | string | no | 10 digits (`114` if invalid) | If sent, the card owner's national code must match or the transaction is blocked |
| `checkMobileWithCard` | boolean | no | behaviour without `mobile` not documented | Matches `mobile` against the card |
| `percentMode` | integer | no | 0 (default) or 1 (`107` otherwise) | 1 = split `amount` values are percentages |
| `feeMode` | integer | no | 0 or 1; non-integer gives `116` | 0 = fee deducted from the transaction; 1 = from the gateway wallet (not for "پرداختیاری") |
| `multiplexingInfos` | object[] | no | each item needs `bankAccount` or `subMerchantId` (`118`) | Settlement split (تسهیم) |

`multiplexingInfos[]` item: `bankAccount` (string, beneficiary sheba), `subMerchantId` (string, beneficiary id; `self` is the main beneficiary), `amount` (int64, amount or percent), `wagePayer` (boolean, fee taken from this item; effective only with `feeMode: 0`; if none is set the fee is taken from the `self` beneficiary) [src: ipg.json]. Rules by result code: share total must equal `amount` (`111`); beneficiaries valid (`108`) and active (`109`); with `feeMode: 0` a `wagePayer` or `self` item must exist (`110`); the fee payer's share must cover the fee (`141`); the fee wallet must cover the fee for `feeMode: 1` (`112`). An older official PHP sample used `id: "self"` and an integer `orderId`; use the schema names above [secondary: https://raw.githubusercontent.com/zibalco/gateway-php-sample/master/requestAdvanced.php].

Response (HTTP 200):

| Field | Type | Meaning |
|---|---|---|
| `result` | integer | `100` = success; other values in 8.2 |
| `trackId` | integer (int64, e.g. `15966442233311`) | Session id for start, verify, inquiry, reports |
| `message` | string | `success` or an error text |

```json
// request [src: ipg.json]
{"merchant":"zibal","amount":160000,"callbackUrl":"https://yourapiurl.com/callback.php","description":"Hello World!","orderId":"ZBL-7799","mobile":"09123456789"}
// response
{"trackId":15966442233311,"result":100,"message":"success"}
```

- Error shape: `{"message":"amount<1000 IRR","result":105}`; `trackId` absent [observed]. Documented only as "message = پیغام حاوی نتیجه درخواست" [src: ipg.json]. Observed English test messages: `105` "amount<1000 IRR", `113` "amount>4000000000 IRR", `140` "callBackUrl is required", `104` "invalid merchant". Do not match on message text.
- Idempotency: none documented (searched: ipg.json). Every successful call created a new `trackId`, also for an identical `orderId` [observed]. Do not blindly retry after a timeout; a retry can create a second session. A lost `trackId` is simply abandoned.
- Deadline: session expiry of an unpaid `trackId`: not documented (searched: ipg.json, help.zibal.ir articles).

### 6.2 Redirect (start)

`GET https://gateway.zibal.ir/start/{trackId}` [src: ipg.json]

- Path param `trackId` (string, decimal). Header `Referer` (required): its domain must match the website registered for the gateway; otherwise the payer is not taken to the payment page [src: ipg.json].
- Matching is on the root domain; subdomain and path are ignored (`api.test.ir` equals `test.ir`, `test.ir/callback/php` equals `test.ir`). Three values must agree: the registered domain, the `callbackUrl` domain, the `/start` Referer. Reason: Shaparak transaction logging [src: https://help.zibal.ir/article/why-referrer-header-is-required]. That article names the start URL `https://zibal.ir/start/trackId`; ipg.json and every code sample use `https://gateway.zibal.ir/start/{trackId}`, which this reference trusts.
- Zibal's own pages disagree on how a non-browser caller supplies the header (conflict: unresolved, section 13):
  - ipg.json and the article above: mobile apps and bots do not send a `Referer`, so set it manually to the registered domain; for an in-app WebView inject it when loading the URL; for a direct server HTTP client add it to the request. Example value `android-app://com.example.yourapp` [src: ipg.json] [src: https://help.zibal.ir/article/why-referrer-header-is-required].
  - Troubleshooting article: the browser generates `Referer`; a value built on a server is "not valid"; do not place the bare start link in an app or bot. Use an intermediate page on the registered domain (not a subdomain) that actually renders in the browser, and send the payer on from it; a server-side 301/302 is not enough; `Referrer-Policy: no-referrer`, `same-origin` and `rel="noreferrer"` break it [src: https://help.zibal.ir/article/referer-error-payment-gateway/].
  - The test merchant ignores the header, so a sandbox run cannot settle it [observed].
  - Reference position: build an intermediate page on the registered root domain and navigate from it with a `Referrer-Policy` that keeps the origin (the WooCommerce plugin sends `Referrer-Policy: origin`) [secondary: https://raw.githubusercontent.com/zibalco/zibal-payment-gateway-for-woocommerce/master/class-wc-gateway-zibal.php]. This satisfies both Zibal texts. Use a manual header only for native WebViews, and only after confirming with Zibal.
- On failure the page shows "Referer خالی یا نامعتبر" [src: https://help.zibal.ir/article/referer-error-payment-gateway/]. HTTP status and body on failure: not documented (searched: ipg.json, both Referer articles). Success: HTML payment page (observed HTTP 200 `text/html`).
- `/start/{trackId}/direct` appears only in the shetabit driver (`mode: direct`) [secondary: https://raw.githubusercontent.com/shetabit/multipay/master/src/Drivers/Zibal/Zibal.php]. It is not in any Zibal document; do not use.
- Repeat/reopen of the same `trackId`, and page lifetime: not documented (searched: ipg.json).
- Standard and Lazy sessions both use this start URL [src: ipg.json].

### 6.3 Callback

See section 7.

### 6.4 Verify

`POST https://gateway.zibal.ir/v1/verify`, JSON [src: ipg.json]. Confirms the payment and ends the session.

| Field | Type | Req | Meaning |
|---|---|---|---|
| `merchant` | string | yes | Auth |
| `trackId` | integer (int64) | yes | Session to confirm; send as a JSON integer |

| Response field | Type | Meaning |
|---|---|---|
| `result` | integer | `100` verified now; `201` already verified; others in 8.3 |
| `message` | string | `success` or error text |
| `status` | integer | Payment status (8.1). `1` = paid and verified |
| `amount` | integer (int64) | Order amount, IRR |
| `paidAt` | string (ISO date-time) | Only when paid, e.g. `2018-03-25T23:43:01.053000`; timezone not documented [src: skill/references/callback.md] |
| `refNumber` | integer | Bank reference; only when paid |
| `cardNumber` | string | Masked payer card, e.g. `62741****44` |
| `description` | string | Order description; only when paid |
| `orderId` | string | Order id; only when paid |
| `multiplexingInfos` | array | Split info, only for split transactions; items carry `amount` and `bankAccount` |

```json
// request [src: ipg.json]
{"merchant":"zibal","trackId":15966442233311}
// response
{"paidAt":"2018-03-25T23:43:01.053000","amount":1600,"result":100,"status":1,"refNumber":12312,"description":"Hello World!","cardNumber":"62741****44","orderId":"2211","message":"success"}
```

- Idempotency: a repeat call returns `result: 201` ("قبلا تایید شده") [src: ipg.json]. In the test environment the `201` body is only `{"message":"previously verifed","result":201}` (sic): no `amount`, `status`, `refNumber` or `paidAt` [observed: second POST /v1/verify, also second POST /verify]. The provider's handling algorithm therefore follows `201` with `POST /v1/inquiry` and checks status and amount from that answer; if inquiry does not return `100`, flag for review [src: skill/references/callback.md]. Zibal's WooCommerce plugin sends an unresolved `201` to review; shetabit throws "previously verified" [secondary: https://raw.githubusercontent.com/zibalco/zibal-payment-gateway-for-woocommerce/master/class-wc-gateway-zibal.php] [secondary: https://raw.githubusercontent.com/shetabit/multipay/master/src/Drivers/Zibal/Zibal.php].
- Unpaid or failed session: `result: 202` ("سفارش پرداخت نشده یا ناموفق بوده است"). The test environment returned `{"message":"transaction failed","result":202}` with no `status` field, for both an unpaid and a cancelled session [observed]. Read the reason from inquiry. A `202` can follow a forged or early callback, so the attempt must stay eligible for a later successful verify [src: skill/references/callback.md].
- Deadline (non-Lazy): how long Zibal waits for verify before it returns the money: not documented (searched: ipg.json, skill/SKILL.md, skill/references/callback.md, https://help.zibal.ir/article/how-get-and-set-up-online-payment-gateway/, https://zibal.ir/ipg). The skill states the 20-minute limit "is documented only for lazy mode" [src: skill/references/callback.md]. Verify as soon as the callback arrives and run a reconciler. See 6.7 and section 11.
- Trust: after `100`, require `status == 1` and `amount ==` the stored attempt amount; check `orderId` if sent. Do not trust callback `success` [src: skill/references/callback.md] [src: https://help.zibal.ir/ai/zibal-payment-skill/].
- A client may send the verify request without any `Referer`; the shetabit driver only adds one if configured [secondary: https://raw.githubusercontent.com/shetabit/multipay/master/src/Drivers/Zibal/Zibal.php]. No Referer requirement on verify is documented.

### 6.5 Inquiry

`POST https://gateway.zibal.ir/v1/inquiry`, JSON [src: ipg.json]. Request: `merchant` (string, required), `trackId` (integer, required). Docs: call it "in any step of payment" to get the full state.

Response fields: all verify fields, plus `createdAt` (ISO date-time, session creation), `verifiedAt` (ISO date-time, verification time) and `wage` (integer, fee in IRR). `multiplexingInfos` items may include `walletID` (null in the sample). Result codes: `100`, `102`, `103`, `104`, `203` (8.4).

```json
// response [src: ipg.json]
{"message":"success","result":100,"refNumber":12312,"paidAt":"2022-07-06T14:18:21.742000","verifiedAt":"2022-07-06T14:18:21.742000","status":1,"amount":10000,"orderId":"231","description":"Hello World !","cardNumber":"62741****44","multiplexingInfos":[],"wage":0,"createdAt":"2022-07-06T14:17:52.918000"}
```

- Read-only, repeatable. It reports; it does not verify. The reported `status` moves as the payment advances: `-1` before payment, `2` after the payer pays and before verify, `1` after verify, `3` after the payer cancels [observed: inquiry at each step on the test merchant]. The test environment also returned undocumented fields `iban` and `shaparakFee` (2000) [observed]; ignore unknown fields.
- Whether inquiry covers Lazy sessions, query deadline and retention: not documented (searched: ipg.json, skill/references/callback.md). The test merchant has no Lazy-specific behaviour to confirm it.

### 6.6 Lazy request

`POST https://gateway.zibal.ir/request/lazy` (no `/v1`), JSON. Same body, response and result table as 6.1; using `allowedCards` together with Lazy is "not recommended" [src: ipg.json]. Intended for merchants who verify on their side: if verify is not sent within 20 minutes after the payer pays at the bank, the amount is returned to the paying card ("در صورتی که پس از ۲۰ دقیقه پس از پرداخت ... تاییدیه پرداخت ارسال نشود، مبلغ تراکنش به شماره کارت پرداختی بازگشت داده می‌شود") [src: ipg.json]. An older Zibal blog gives 15 minutes for the same mechanism and notes the merchant needs the technical infrastructure for it [secondary: https://zibal.ir/blog/zibal-reducing-fraud-and-phishing/]; this reference trusts the OpenAPI figure (20) and the provider skill [src: skill/references/callback.md]. Start: the same `/start/{trackId}` (6.2). Whether a merchant must enable Lazy in the panel first: not documented (searched: ipg.json, skill/SKILL.md).

### 6.7 Lazy callback and Lazy verify

- Lazy callback: `POST {callbackUrl}` with a JSON body; see section 7.
- Lazy verify: `POST https://gateway.zibal.ir/verify` (no `/v1`), JSON, body `merchant` + `trackId`, response fields as 6.4 (no `wage`). Result table is 8.5: 8.3 plus `-1` ("another request for this transaction is being processed") [src: ipg.json].
- Choosing a verify path: use the mode stored on the payment attempt, not the route that was hit [src: skill/references/callback.md]. On the test merchant `/verify` and `/v1/verify` returned identical results for a standard and for a Lazy session [observed]. Do not rely on that in production.
- Declining a Lazy payment = not calling verify; Zibal returns the money 20 minutes after payment. Retry pending Lazy verifications well inside that window [src: skill/references/callback.md].

### 6.8 Settle / confirm

Verify is the only confirmation step. Merchant payout/settlement is a separate Zibal product, not part of the IPG request flow (a payout API exists in the corporate-banking spec, https://api.zibal.ir/static/helpdocs/ebank.json, out of scope for the adapter). A checkout settle endpoint: not documented (searched: ipg.json).

### 6.9 Eligibility, update

Not applicable. Zibal is not BNPL. No update operation for an issued session is documented (searched: ipg.json, platform.json).

### 6.10 Refund and reverse

`POST https://api.zibal.ir/v1/account/refund`, JSON, `Authorization: Bearer {ACCESS_TOKEN}` [src: platform.json].

Availability: a refund needs corporate banking (بانکداری شرکتی) activated; the refund money is drawn from the linked corporate account, and the gateway payment itself still settles to the merchant normally. No refund without corporate banking [src: platform.json] [src: https://zibal.ir/ipg/refund]. The product page also advertises full or partial return to the payer's original card with no card or sheba needed, from the panel or by web service, with unique ids against duplicate refunds, instant transfer where the bank supports it and PAYA otherwise [src: https://zibal.ir/ipg/refund].

Two methods in one endpoint [src: platform.json]:
- Refund: money leaves the merchant's linked account and goes to the payer's card; the gateway payment still settles to the merchant. Partial amounts allowed. "No time or count limit" per transaction. Works for every successful transaction.
- Reverse: money returns through Shaparak to the source card; nothing is deposited to or taken from the merchant's account. Full amount only. Usually possible up to one hour after the payment. Only some terminals support it: today SEP (سپ), Sepehr (سپهر), AP (آپ) and Sadad (سداد).

| Field | Type | Req | Meaning |
|---|---|---|---|
| `trackId` | integer (int64) | yes | `trackId` of a successful gateway payment |
| `accountId` | string | yes | Id of the linked corporate-banking account |
| `tryReverse` | boolean | no | Default `false` = refund. `true` = try reverse first, fall back to refund |
| `amount` | integer (int64) | no | Rials; must be <= the transaction amount. Omitted = full amount. With `tryReverse: true` and a partial amount, a refund is done |
| `cardNumber` | string | no | If sent, the refund goes to this card |
| `description` | string | no | Refund note |

Response (HTTP 200): `status` (boolean), `result` (integer; `1` = refund request registered successfully), `message`, `data`. `data` for a reverse: `{"reversed": true}`. `data` for a refund: `reversed` (false), `remaining` (int64, refundable amount left) and `split[]` of `{wageAmount, amount, predictedTime, refundId}` [src: platform.json].

```json
// request (full refund or reverse)
{"trackId":2808993485,"accountId":"677b99b16f38030013011ed7","tryReverse":true}
// request (partial refund)
{"trackId":2808993485,"accountId":"677b99b16f38030013011ed7","amount":30000,"tryReverse":false}
// reverse response
{"status":true,"result":1,"message":"موفق","data":{"reversed":true}}
// refund response
{"status":true,"result":1,"message":"با موفقیت ثبت شد.","data":{"reversed":false,"remaining":49950000,"split":[{"wageAmount":0,"amount":30000,"predictedTime":"2025-05-13T10:45:00.898717","refundId":"184787"}]}}
```

- Result codes: 8.6. Idempotency: a second refund of the same payment while one is running returns `3` ("ریفاند این تراکنش در حال پردازش است"); once refunded, `4` ("ریفاند این تراکنش انجام شده است") [src: platform.json]. Whether the same body may be replayed safely, and whether a client-supplied idempotency key exists: not documented (searched: platform.json). Store the returned `refundId` before acting on the result.
- Constraints from the code table: not between 11:50 and 12:00 (`15`); the Middle East Bank source is unavailable from 12 to 2 at night (`16`); a refund from the corporate source is at most 100 million toman (`17`); a refund below 1000 toman is rejected (`10`) [src: platform.json].
- Payment status after a refund: `15` refunded, `16` refunding, `18` reversed appear in the payment-status table (8.1) [src: ipg.json].
- Deadline: none for Refund; about one hour for Reverse [src: platform.json]. The refund page says a mistaken or cancelled transaction can be cancelled before the money transfers and within 60 minutes [src: https://zibal.ir/ipg/refund].
- Adapter note: refund is gated by two extra credentials (3), and an unverified (`status 2`) payment is not a "successful gateway payment" for this call.

### 6.11 Refund inquiry

`POST https://api.zibal.ir/v1/account/refund/inquiry`, JSON, Bearer [src: platform.json]. Request: `refundId` (integer, from the refund response) or `transactionTrackId` (integer, the payment's `trackId`); send one.

Response: `result`, `message`, `data`. For a refund, `data` is an array of `{refundId, transactionDetail{amount, trackId, orderId, status, paidAt, refNumber, ...}, checkoutDetail{amount, subMerchant, refNumber, settlementDate, persianSettlementDate, ...}, amount, status, statusEn, statusFa, wage, description, createdAt, checkoutRequestId}`. For a reverse, `data` is `{reversed, reversedAt, reversedAtJalali}` [src: platform.json]. Refund `status` values: 8.7. `refundId` is typed integer in the request and string in responses; keep it as a string. Inquiry deadline and retention: not documented (searched: platform.json).

### 6.12 Refund list

`POST https://api.zibal.ir/v1/account/refund/list`, JSON, Bearer: report of refunds. Request fields (all optional): `status` (integer[], refund status), `type` (integer, refund type, 4 = via corporate banking), `page` (default 1), `size` (default 100), `fromDate`, `toDate` (ISO date-time). Response: `result`, `message`, `total`, `data[]` with the refund object of 6.11 [src: platform.json].

### 6.13 Transaction report (lookup)

`POST https://api.zibal.ir/v1/gateway/report/transaction`, JSON, Bearer. Required: `merchantId` (the gateway merchant code). Optional filters: `trackId`, `status` (1 verified, 2 paid not verified), `orderId`, `mobile`, `amount`, `cardNumber`, `fromDate`, `toDate`, `page`, `size`, `verbose` (adds masked card, description, mobile and split info) [src: platform.json]. Useful for a bulk reconciler; inquiry (6.5) is the per-attempt call.

### 6.14 Cancel

No cancel operation exists for an unpaid session; it expires on its own (expiry time not documented). Cancelling a paid transaction is the Reverse in 6.10. [src: platform.json] [src: https://zibal.ir/ipg/refund]

## 7. Callback

Standard flow [src: ipg.json]:
- Method: `GET` to `callbackUrl`, parameters in the query string; the payer's browser performs the redirect.
- Example: `https://yourcallbackurl.com/callback?trackId=9900&success=1&status=2&orderId=1`

| Parameter | Meaning |
|---|---|
| `success` | `1` if the transaction succeeded, otherwise `0` |
| `trackId` | Payment session id; use it to find the stored attempt |
| `orderId` | The `orderId` sent in the request, if any |
| `status` | Payment status code (8.1). After a successful payment it is `2` (paid, not yet verified) |

- Success vs cancel: `success=1&status=2` = paid, pending verify. `success=0&status=3` = cancelled by the payer. Other `status` values in 4-12 and 21 describe card or switch failures. [observed: the test page produced `success=1&status=2&trackId=..&orderId=..` and `success=0&status=3&trackId=..&orderId=..`] The docs give no mapping per `success`/`status` pair beyond the tables.
- Trust: all four values are untrusted query data. There is no signature or source-IP list (searched: ipg.json, skill/references/callback.md). Only a verify or inquiry response decides the payment state and amount. The provider's algorithm does not branch on `success` at all, because a forged `success=0` can arrive before the real callback; look the attempt up by `trackId`, verify, then require `status == 1` and the stored amount [src: skill/references/callback.md]. Use callback `status` only to word a failure message, such as `3` for a cancel.
- `trackId` in the query is a string; validate it is all digits and fits int64, and send it to verify as a JSON integer [src: skill/references/callback.md].
- The shetabit driver only calls verify when `success` is 1 or 2 [secondary: https://raw.githubusercontent.com/shetabit/multipay/master/src/Drivers/Zibal/Zibal.php]. Zibal defines only `1` and `0`; follow Zibal and verify whenever the `trackId` matches a stored attempt.
- Repeat/duplicate callbacks: a browser can hit the URL twice; verify `201` plus a conditional state update makes this safe [src: skill/references/callback.md]. Merchant response contract, retry schedule and delivery deadline: not documented (searched: ipg.json, skill/references/callback.md).

Lazy flow [src: ipg.json]: `POST` to `callbackUrl` with a JSON body; `success` and `trackId` arrive as strings.
```json
{"success":"1","trackId":"15966442233311","orderId":"1234","status":null,"cardNumber":"62741****44","hashedCardNumber":"432DA439OSD345"}
```
`status` is null: "the merchant decides the order status; the order has no status until verified". It adds `cardNumber` (masked) and `hashedCardNumber` (hash algorithm not documented). Whether the POST comes from the payer's browser or from Zibal's servers, and how the payer returns to the merchant site afterwards: not documented (searched: skill/references/callback.md) [src: skill/references/callback.md]. `parseCallback` must accept both a GET query and a POST JSON body if Lazy is ever enabled.

## 8. Status and error codes

Adapter outcomes: `paid | already-verified | pending | failed | cancelled | retryable`. Persian text is the docs' wording. `result` (API call outcome) and `status` (payment state) are separate number spaces; the same number can mean different things in each [src: skill/references/result-codes.md]. Every row is `[src: ipg.json]` unless marked. Any unlisted value is never a success: log it and keep the attempt pending for the reconciler.

### 8.1 Payment status (`status`: callback, verify, inquiry)

| Code | Meaning (English) | Persian | Outcome |
|---|---|---|---|
| -1 | Awaiting payment | در انتظار پرداخت | pending |
| -2 | Internal error | خطای داخلی | retryable (re-inquire) |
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
| 15 | Transaction refunded | تراکنش استرداد شده | failed (money returned; record against an already-recognised payment, never create a new one) |
| 16 | Transaction being refunded | تراکنش در حال استرداد | pending (re-inquire) |
| 18 | Transaction reversed | تراکنش ریورس شده | failed (money returned; same rule as 15) |
| 21 | Invalid merchant (acceptor) | پذیرنده نامعتبر است | failed |

Codes 13, 14, 17, 19, 20 are not in the table (searched: ipg.json, skill/references/result-codes.md). An older Zibal sample lists the range as "4 through 18"; the real table skips them and adds 21.

### 8.2 Request results (`/v1/request`, `/request/lazy`: identical table)

`100` means a session exists and the payment is `pending`. Every other code is `failed` (no session was created) and, for the config rows, is not retryable until the integration is fixed. Network errors, timeouts, HTTP non-200 and `result: -1` are `retryable`, but see the request idempotency note in 6.1.

| Code | Meaning | Persian | Outcome |
|---|---|---|---|
| 100 | Success, session created | با موفقیت انجام شد. | pending |
| 102 | merchant not found | merchant یافت نشد. | failed (config) |
| 103 | merchant inactive / gateway contract not signed | merchant غیرفعال / عدم امضا قرارداد درگاه مربوطه | failed (config) |
| 104 | merchant invalid | merchant نامعتبر | failed (config) |
| 105 | amount below 1,000 IRR | amount باید حداقل 1,000 ریال باشد. | failed |
| 106 | callbackUrl invalid (http/https; domain must match the registered site) | callbackUrl نامعتبر می‌باشد. (باید با http یا https شروع شود و دامنه آن با وب‌سایت ثبت‌شده برای درگاه مرتبط باشد) | failed (config) |
| 107 | percentMode invalid (0 or 1 only) | percentMode نامعتبر می‌باشد. (تنها 0 و 1 قابل قبول هستند) | failed |
| 108 | One or more split beneficiaries invalid | یک یا چند ذی‌نفع در multiplexingInfos نامعتبر می‌باشند. | failed |
| 109 | One or more split beneficiaries inactive | یک یا چند ذی‌نفع در multiplexingInfos غیرفعال می‌باشند. | failed |
| 110 | feeMode 0 but no `wagePayer` item and no `self` item | در حالت feeMode: 0، هیچ آیتمی در multiplexingInfos به‌عنوان wagePayer مشخص نشده و ذی‌نفع self هم در آن وجود ندارد. | failed |
| 111 | amount differs from the sum of the shares | amount با مجموع سهم‌ها در multiplexingInfos برابر نمی‌باشد. | failed |
| 112 | Fee wallet balance insufficient | موجودی کیف پول کارمزد جهت کسر کارمزد کافی نیست. | failed (ops: top up wallet) |
| 113 | amount above ceiling (global 4,000,000,000 IRR; the gateway may have a lower one) | amount مبلغ تراکنش از سقف مجاز بیشتر است. (سقف کلی 4,000,000,000 ریال است و ممکن است برای درگاه شما سقف کمتری تعیین شده باشد) | failed |
| 114 | nationalCode invalid | کد ملی ارسالی نامعتبر است. | failed |
| 115 | Server IP not registered in the panel | ip شما در پنل کاربری ثبت نشده است. | failed (config) |
| 116 | feeMode invalid (integer only) | feeMode نامعتبر می‌باشد. (تنها عدد صحیح قابل قبول است) | failed |
| 117 | callbackUrl longer than 5,000 characters | طول callbackUrl بیش از حد مجاز است. (حداکثر 5,000 کاراکتر) | failed |
| 118 | multiplexingInfos structure invalid (each item needs `bankAccount` or `subMerchantId`) | ساختار multiplexingInfos نامعتبر است. (هر آیتم باید یکی از فیلدهای bankAccount یا subMerchantId را داشته باشد) | failed |
| 140 | callbackUrl not sent | callbackUrl ارسال نشده است. | failed |
| 141 | Fee payer's share is smaller than the fee | سهم ذی‌نفعی که کارمزد از آن کسر می‌شود (wagePayer یا self) از مبلغ کارمزد کمتر است. | failed |

Code `117` is in ipg.json (both flows) but missing from the provider skill's table [src: skill/references/result-codes.md]; trust ipg.json.

### 8.3 Verify results (`/v1/verify`)

| Code | Meaning | Persian | Outcome |
|---|---|---|---|
| 100 | Verified now | با موفقیت تایید شد. | paid (only with `status == 1` and amount match; otherwise flag for review) |
| 102 | merchant not found | merchant یافت نشد. | retryable (config; the payment may be real, keep it pending) |
| 103 | merchant inactive | merchant غیرفعال | retryable (config) |
| 104 | merchant invalid | merchant نامعتبر | retryable (config) |
| 115 | IP not registered | ip شما در پنل کاربری ثبت نشده است. | retryable (config) |
| 201 | Already verified | قبلا تایید شده | already-verified (confirm status and amount with inquiry) |
| 202 | Order unpaid or failed (see status table) | سفارش پرداخت نشده یا ناموفق بوده است. (جهت اطلاعات بیشتر جدول وضعیت‌ها را مطالعه کنید) | failed, but keep eligible for a later successful verify; read the reason from inquiry (`3` = cancelled, `-1`/`2` = pending) |
| 203 | trackId invalid | trackId نامعتبر می‌باشد. | failed |

Verify config errors map to `retryable`, not `failed`: a payer may already have paid, and failing the attempt would hide a real payment [src: skill/references/result-codes.md].

### 8.4 Inquiry results (`/v1/inquiry`)

| Code | Meaning | Persian | Outcome |
|---|---|---|---|
| 100 | Report created | با موفقیت گزارش ایجاد شد. | map by `status` (8.1) |
| 102 | merchant not found | merchant یافت نشد. | retryable (config) |
| 103 | merchant inactive | merchant غیرفعال | retryable (config) |
| 104 | merchant invalid | merchant نامعتبر | retryable (config) |
| 203 | trackId invalid | trackId نامعتبر می‌باشد. | failed |

### 8.5 Lazy verify results (`POST /verify`)

Same as 8.3, plus:

| Code | Meaning | Persian | Outcome |
|---|---|---|---|
| -1 | Another request for this transaction is being processed | درخواست دیگری برای این تراکنش در حال پردازش است. | retryable (change nothing, recheck shortly) |

The `202` Persian text differs slightly in the Lazy table: "(به بخش جداول، جدول وضعیت‌ها مراجعه کنید)". Lazy request codes are identical to 8.2.

### 8.6 Refund result codes (`/v1/account/refund`, platform API) [src: platform.json]

`result: 1` = success (outcome: accepted, refund `pending` until inquiry shows `DONE`). Codes below are `failed` unless noted.

| Code | Meaning | Persian | Outcome |
|---|---|---|---|
| 1 | Refund table text: "no transaction found"; general table and endpoint text: success (see note) | تراکنشی یافت نشد / موفق | success only when `status: true`; otherwise failed |
| 2 | Wallet not found | کیف پول مورد نظر یافت نشد. | failed (config) |
| 3 | Refund of this transaction is in process | ریفاند این تراکنش در حال پردازش است | pending |
| 4 | Refund of this transaction is done | ریفاند این تراکنش انجام شده است | already-verified (already refunded) |
| 5 | The transaction was not successful | تراکنش درخواست شده موفق نبوده است | failed |
| 6 | Amount above the transaction amount | مبلغ وارد شده از مبلغ تراکنش بیشتر است | failed |
| 7 | Refund impossible, no card number available | امکان ریفاند این تراکنش به دلیل عدم دسترسی به شماره کارت میسر نیست. | failed (send `cardNumber`) |
| 8 | Card number invalid | شماره کارت معتبر نیست. | failed |
| 9 | Merchant balance insufficient | موجودی شما برای انجام این ریفاند کافی نیست | retryable (after top-up) |
| 10 | Refundable amount below 1000 toman | مبلغ ریفاند قابل انجام از 1000 تومان کمتر است. | failed |
| 11 | Wallet balance insufficient for the refund fee | موجودی کیف پول شما برای کسر کارمزد این ریفاند کافی نیست | retryable (after top-up) |
| 14 | Linked corporate-banking account not found | حساب متصل بانکداری شرکتی یافت نشد. | failed (config) |
| 15 | Corporate-banking refund not possible 11:50 to 12:00 | ریفاند از بانکداری شرکتی از ساعت ۱۱:۵۰ تا ۱۲ امکان پذیر نمی‌باشد. | retryable |
| 16 | Middle East Bank source unavailable 12 to 2 at night | ریفاند از منبع بانک خاورمیانه از ساعت ۱۲ تا ۲ شب امکان‌پذیر نمی‌باشد. | retryable |
| 17 | Corporate-source refund above 100 million toman | مبلغ ریفاند از منبع بانکداری شرکتی نمی‌تواند بیشتر از ۱۰۰ میلیون تومان باشد. | failed |
| 18 | Card-to-sheba conversion error | خطا در تبدیل شماره کارت به شبا ریفاند از منبع بانکداری شرکتی | failed |
| 19 | Corporate-source refund hit a problem, being reviewed for some hours | ریفاند از منبع بانکداری شرکتی این تراکنش به مشکل خورده است و تا ساعاتی دیگر این ریفاند بررسی می‌شود. | pending |
| 20 | Card-to-sheba: sheba could not be queried or paid | خطا در کارت به شبا: شبا قابل استعلام و واریز نبود | failed |
| 500 | Unknown error in corporate refund, under review | خطای ناشناخته در ریفاند بانکداری شرکتی - بررسی می‌کنیم. | retryable (check by inquiry before replay) |

Note on `1`: the platform file uses `1` both as the generic "موفق" in its general table and as "تراکنشی یافت نشد" in the refund table. The refund endpoint's own example and description say `result == 1` means the refund request was registered. The meaning of `1` in the refund table's "no transaction found" row is ambiguous; confirm with a live refund (section 11). `result: 1` together with `status: true` is the success signal.

General platform codes [src: platform.json]: `1` success; `2` API key not sent correctly; `3` API key incorrect; `4` no permission for this service; `5` callbackUrl invalid; `6` input value invalid; `7` caller IP invalid; `8` API key inactive; `9` minimum amount is 1000 IRR; `29` fee-wallet balance insufficient; `45` lookup providers unavailable. Auth/permission/IP codes (`2`, `3`, `4`, `7`, `8`) map to `failed` (config).

### 8.7 Refund status (refund inquiry/list `status`) [src: platform.json]

| Code | statusEn | Persian | Outcome |
|---|---|---|---|
| 0 | PENDING | در انتظار پردازش | pending |
| 1 | ALLOCATED | پردازش شده در انتظار واریز | pending |
| 2 | DONE | موفق | paid (refund completed) |
| 3 | FAILED | ناموفق | failed |

Refund type table: `4` = via corporate banking; `1` (instant) and `3` (PSP refund) are marked retired [src: platform.json].

## 9. BNPL specifics

Not applicable.

## 10. Gotchas

1. `/start` needs a `Referer` whose root domain matches the registered site and the `callbackUrl` domain; browsers set it, but apps, bots, some WebViews and `Referrer-Policy: no-referrer|same-origin` remove it. Zibal's two articles disagree on manual injection; use an intermediate page on the registered domain. A header-less sandbox run passes and proves nothing [src: ipg.json] [src: https://help.zibal.ir/article/why-referrer-header-is-required] [src: https://help.zibal.ir/article/referer-error-payment-gateway/] [observed].
2. `callbackUrl`'s domain must be the registered gateway domain (`106`); the domain cannot be edited after creation, a new domain needs a new gateway. Also the engine's callback base must be on that domain [src: ipg.json] [src: https://help.zibal.ir/article/how-get-and-set-up-online-payment-gateway/].
3. Verify is mandatory. The callback only tells the merchant to go and check, and the callback is unsigned. Treat `success=1` and `success=0` as hints [src: ipg.json] [src: skill/references/callback.md].
4. Verify `201` is "already verified", not an error. In the test environment it has no amount; confirm with inquiry before recognising payment [src: ipg.json] [observed].
5. Verify `202` can arrive while the payer is still paying (early or forged callback). Keep the attempt eligible for a later `100` [src: skill/references/callback.md].
6. Callback `status=2` is "paid, not verified", not final [src: ipg.json].
7. Standard verify has no documented deadline; Lazy returns the money after 20 minutes without verify (an older blog says 15) [src: ipg.json] [secondary: https://zibal.ir/blog/zibal-reducing-fraud-and-phishing/].
8. Lazy has different paths without `/v1` (`/request/lazy`, `/verify`), a POST JSON callback with `status: null`, and verify result `-1` [src: ipg.json].
9. `trackId` is an integer in API bodies and a string in callbacks. Store it as a decimal string; serialise as a JSON number on verify and inquiry (14-digit samples fit below 2^53) [src: skill/references/callback.md].
10. IP allowlist and Iran-only access: unlisted or foreign IPs get `115` (setup article: connection is impossible). A serverless or foreign host fails [src: ipg.json] [src: https://help.zibal.ir/article/how-get-and-set-up-online-payment-gateway/].
11. Amount unit is IRR; an IRT invoice multiplies by 10 once [src: ipg.json].
12. The test merchant `zibal` is shared by everyone; sessions and `orderId`s are not private, and it does not enforce Referer, domain, callback scheme, duplicate `orderId`, IP or the 2e9 limit. A passing sandbox run does not prove production readiness [src: ipg.json] [observed].
13. Per-transaction ceilings differ by layer: 4e9 IRR protocol ceiling vs 2e9 IRR per-gateway policy, plus 200 million toman per national code per day [src: ipg.json] [src: https://help.zibal.ir/article/how-get-and-set-up-online-payment-gateway/].
14. Refund is on a different host and credential (`api.zibal.ir`, Bearer token, `accountId`) and needs corporate banking. It does not use `merchant` [src: platform.json].
15. `merchant`-only auth has no signing; a leaked merchant code lets any allowed IP create sessions. Keep it server-side and out of logs, as well as `mobile` and `nationalCode` [src: skill/SKILL.md].
16. HTTP 500 with `result: -1` (not documented for the checkout API) can occur; do not mark an attempt failed on it [observed].

## 11. Open questions

1. Non-Lazy verify deadline: does Zibal auto-return an unverified standard payment, and after how long? Only Lazy documents 20 minutes. Ask Zibal; until then verify within minutes and alert on any `status 2` older than 10 minutes.
2. The real per-transaction ceiling of the production gateway (2e9 IRR per the setup article, or lower per gateway, or up to 4e9 per `113`). Read it in the panel and set the adapter default accordingly.
3. `/start` Referer: can a backend- or WebView-set header work in production, as ipg.json says, or only a browser-generated one, as the troubleshooting article says? Confirm with Zibal before shipping any non-browser start path.
4. Does verify `201` return the full payload in production? Only the test environment was observed (result and message only).
5. Lazy: is it enabled per merchant, does inquiry cover Lazy sessions, and who sends the POST callback (browser or Zibal)? How does the payer return to the merchant afterwards?
6. Refund: confirm `result` code `1` semantics in the refund table, whether replaying an identical refund body is safe, and whether a refund can target a `status 2` (unverified) payment.
7. Foreign fallback hosts (`gateway.zibal.io`, `api.zibal.io`): are sessions interchangeable across hosts, and how is the IP allowlist applied?
8. Production error behaviour: HTTP statuses, error body shape on malformed JSON or missing `merchant`, rate limits.
9. Session expiry of an unpaid `trackId`, and whether production enforces unique `orderId`.
10. Whether Zibal permits a merchant-side customer surcharge, and fee rounding.
11. Callback delivery: retry schedule, expected response from the merchant's callback route, source IPs.

## 12. Sources

Primary (accessed 2026-12-12):
- https://api.zibal.ir/static/helpdocs/ipg.json (OpenAPI 3.1.1 behind https://help.zibal.ir/IPG/API/: endpoints, schemas, callback text, status and result tables)
- https://api.zibal.ir/static/helpdocs/platform.json (OpenAPI behind https://help.zibal.ir/platform/: refund, reverse, refund inquiry/list, transaction report, Bearer auth, refund code tables)
- https://help.zibal.ir/IPG/API/ and https://help.zibal.ir/platform/ (JS viewers for the files above)
- https://help.zibal.ir/article/why-referrer-header-is-required
- https://help.zibal.ir/article/referer-error-payment-gateway/
- https://help.zibal.ir/article/what_is_invalid_ip/
- https://help.zibal.ir/article/how-get-and-set-up-online-payment-gateway/
- https://zibal.ir/ipg/refund
- https://help.zibal.ir/ai/zibal-payment-skill/ and the provider repo `zibalco/zibal-payment-skill`: https://raw.githubusercontent.com/zibalco/zibal-payment-skill/main/SKILL.md, .../references/api.md, .../references/callback.md, .../references/result-codes.md
- https://t.me/s/zibal_ir/588 (Zibal's channel; foreign fallback hosts)
- https://api.zibal.ir/static/helpdocs/ebank.json (corporate-banking OpenAPI; path list only, used to note that a payout API exists)
- https://zibal.ir/ipg (product page; searched for verify/refund deadlines, none found)
- Live probe of https://gateway.zibal.ir with merchant `zibal` (observations marked `[observed]`)

Secondary:
- https://raw.githubusercontent.com/zibalco/zibal-payment-gateway-for-woocommerce/master/class-wc-gateway-zibal.php (provider's WooCommerce plugin)
- https://raw.githubusercontent.com/shetabit/multipay/master/src/Drivers/Zibal/Zibal.php
- https://raw.githubusercontent.com/zibalco/gateway-php-sample/master/requestAdvanced.php
- https://zibal.ir/blog/zibal-reducing-fraud-and-phishing/ (older blog; Lazy window stated as 15 minutes)
- https://docs.rs/zibal/latest/zibal/struct.Client.html (unofficial Rust client; led to platform.json, not relied on)

Not reachable: https://docs.zibal.ir and https://pdocs.zibal.ir/IPG/API (no response).

## 13. Reconciliation log

Two drafts (`drafts/sonnet/zibal.md`, `drafts/codex/zibal.md`) were merged. Conflicts and one-sided facts, with the source that settled each:

1. **Refund availability.** Both drafts: refund API "not documented"; codex listed `POST /v1/account/refund` from the unofficial Rust client only. Settled: refund, refund inquiry, refund list and a reverse option are documented in platform.json (Bearer token, corporate banking, `accountId`); see 6.10-6.12, 8.6-8.7. Source: https://api.zibal.ir/static/helpdocs/platform.json (linked from the help.zibal.ir/platform viewer). Both drafts' "no cancel/reverse documented" statements are withdrawn.
2. **Per-transaction ceiling (4e9 vs 2e9 IRR).** sonnet trusted 2e9; codex gave both. Settled in meaning, open in value: `113` text names a 4e9 global API ceiling and lower per-gateway ceilings; the setup article states 200 million toman (2e9 IRR) per transaction. Live: the test merchant accepted 4,000,000,000 and rejected 4,000,000,001 with `113`. Sources: ipg.json, setup article, live probe. The real merchant ceiling is left to the panel (section 11, item 2).
3. **Non-Lazy verify deadline.** Both: not documented. Re-searched ipg.json, skill/SKILL.md, skill/references/callback.md, setup article, zibal.ir/ipg: still not documented. Confirmed by the skill ("documented only for lazy mode"). conflict: unresolved (open question 1).
4. **Lazy deadline, 20 vs 15 minutes.** Neither draft found the 15-minute figure. ipg.json and the skill say 20 minutes; an older Zibal blog says 15. Settled: ipg.json (primary) wins; the blog is secondary and older.
5. **`/start` Referer rule.** sonnet trusted the troubleshooting article (no manual header; intermediate page); codex followed ipg.json (set it manually for apps). Zibal's own sources disagree: ipg.json and "why-referrer-header-is-required" say set it manually for apps, bots, WebViews and server clients; "referer-error-payment-gateway" says a server-made value is not valid. The test merchant ignores the header, so a probe cannot settle it. conflict: unresolved at the wire level; both texts kept in 6.2 with a recommendation that satisfies both (open question 3). Also noted: the "why" article names `https://zibal.ir/start/..`, ipg.json `https://gateway.zibal.ir/start/..`; gateway host trusted.
6. **Verify `201` payload.** sonnet: not documented, shetabit shows no receipt; codex: not documented, recover via inquiry. Settled by live probe: the test environment returns only `result` and `message` (no amount, status). The provider's callback algorithm also routes `201` to inquiry. Production behaviour left open (question 4).
7. **Verify `202` carries `status`?** codex open question. Live probe: `status` absent on `202`. Settled for test only; reason read from inquiry.
8. **Minimum amount inclusive.** codex noted the older PHP code table says "greater than". ipg.json says "at least 1,000"; live probe accepted 1000 and rejected 999. Settled: inclusive.
9. **Request `100` outcome.** sonnet mapped it to `paid`, which is wrong; codex mapped `pending`. Settled: `pending` (session created, nothing paid). Basis: ipg.json meaning ("session created") and flow.
10. **Verify config errors (`102/103/104/115`).** sonnet: `failed (config)`; codex: `retryable`. Settled: `retryable`, because the payment may already be real and the attempt must not be failed. Source: skill/references/result-codes.md ("leave the order pending, verify again once fixed").
11. **Verify `202` outcome.** sonnet: `failed` with status-based refinement; codex: `failed`, keep eligible. Merged: `failed` but eligible for a later `100`; refine with inquiry. Source: skill/references/callback.md.
12. **Inquiry `multiplexingInfos` example.** sonnet showed `null`, codex `[]`. ipg.json example is `[]`; platform live inquiry also returned `[]`. Settled: `[]`.
13. **Result code `117`.** codex noted the skill table omits it. ipg.json includes it for both flows and both schemas declare `callbackUrl.maxLength: 5000`. Settled: `117` present.
14. **IP rule vs foreign fallback hosts.** sonnet: only allowlisted, Iranian IPs; codex: also a foreign fallback (`gateway.zibal.io`). Both cited sources are real (setup article; Telegram notice). Not contradictory in text but unclear in effect; both kept in sections 2 and 4, open question 7.
15. **Callback `success` handling (`[1,2]` in shetabit).** Both noted. Settled: Zibal defines `1`/`0`; verify on any `trackId` match, per skill/references/callback.md.
16. **Sandbox behaviour.** sonnet: test behaviour not documented; codex: same. Added from live probes (two-button test page, Referer/domain/IP not enforced, callback parameters, Lazy session returns by GET on the test merchant). Labelled `[observed]`, not documentation.
17. **HTTP-level behaviour.** Both: only HTTP 200 documented for checkout. Platform doc documents 200/400/500; a live HTTP 500 with `result: -1` was observed on the checkout host. Kept as a rule: non-200 and `-1` are `retryable`.
18. **Union check.** Operations: request, start, callback (standard and Lazy), verify (standard and Lazy), Lazy request, inquiry, refund, reverse, refund inquiry, refund list, transaction report (codex's refund inquiry/list leads promoted to primary-backed). Result and status codes: all rows of ipg.json (status table: 18 codes; request/Lazy request: 21 codes; verify: 8; Lazy verify: 9; inquiry: 5) plus the platform refund, refund-status and general code tables. No code from either draft was dropped.
