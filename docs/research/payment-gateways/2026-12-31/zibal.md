# Zibal integration report

Provider: Zibal (زیبال). All sources accessed 2026-12-30. No Zibal API was called and no credential was used to produce this report.

**Scope and reading choices**

- Covered: the card payment gateway, ordinary flow (`/v1/request`, `/start`, `/v1/verify`, `/v1/inquiry`), plus refund and reversal on the platform API.
- Left out: split payments (`multiplexingInfos`), PolPay account payments (`apsp: true`), payment links. "Lazy" verification is described only where it affects a decision.
- Source ids: `S` = graded A, B or C; `L` = lead. Section 14 lists them. Zibal's marketing pages and blog are treated as leads.
- A fact is CONFIRMED when a Zibal document agrees with Zibal's code or an independent integration. Zibal's AI "payment skill" and the Rust crate were written from the documents, so they are not used to confirm one.
- "The six results" for refund calls describe the refund request, not the payment: `paid` = money sent back, `pending` = accepted or running, `failed` = rejected, nothing moved, `retryable` = unknown.

---

## 1. Verdict

**READY WITH LIMITS**

- Buildable now: create, redirect, GET callback, verify, inquiry, full code mapping; API refund as an option (second credential and corporate banking needed).
- Not documented: the verify deadline of the ordinary flow and what happens to unverified money; the body of a "already verified" answer; payment page lifetime; gateway error HTTP status; how long inquiry works.
- Conflicts: maximum amount, minimum boundary, Referer rules.
- Safe defaults: never fail a paid-but-unverified payment; prove a `201` by inquiry; trust nothing in the callback; never auto-retry a refund.
- Deployment needs: a registered Iranian server IP, and redirect from a page on the registered domain.

## 2. Flow

| # | Step | Deadline |
|---|---|---|
| 1 | Server stores the attempt: id, amount in IRR, `orderId`. | none |
| 2 | Server calls `POST /v1/request` with `callbackUrl=https://merchant.example/payment/callback/<attemptId>`. | none from Zibal |
| 3 | Server stores `trackId`. Only after this write may the browser get the start URL. | before redirect |
| 4 | Browser opens `GET https://gateway.zibal.ir/start/{trackId}` from a page on the registered domain, with a `Referer`. | page lifetime NOT DOCUMENTED |
| 5 | Customer pays or cancels. | NOT DOCUMENTED |
| 6 | Zibal sends the browser to `callbackUrl?success=…&trackId=…&orderId=…&status=…` (GET). | none stated |
| 7 | Server finds the attempt **by the path**, then calls `POST /v1/verify` with the **stored** `trackId`. | NOT DOCUMENTED for this flow. Verify at once. |
| 8 | `result=100`, `status=1` and `amount` equal to the stored amount → `paid`. `201` or `202` → call inquiry (section 6). | — |
| 9 | Background job calls `POST /v1/inquiry`; on `status=2` it calls verify. | section 10 |

There is no settle call [S1+S13, CONFIRMED]. Successful payments go to the gateway's Zibal wallet at once; default bank payout is the next business day at 09:45 for transactions up to 21:00 [S8, SINGLE-SOURCE].

## 3. Environments and credentials

| Use | Base URL | Status |
|---|---|---|
| Gateway, production and test | `https://gateway.zibal.ir` | [S1+S13+S18, CONFIRMED] |
| Platform API (report, refund) | `https://api.zibal.ir` | [S2, SINGLE-SOURCE] |

- No separate sandbox host is documented. Test mode is the value `merchant: "zibal"` [S1+S13, CONFIRMED]. The documents read do not say how the test page simulates success or failure.
- HTTPS only [S1, SINGLE-SOURCE].
- Version: path `/v1`; both OpenAPI files say version 1.0.0. They carry no date or changelog. No deprecation of the gateway operations is announced in them.
- The WooCommerce plugin falls back to `https://gateway.zibal.io` [S14, SINGLE-SOURCE]. No document mentions that host. Do not use it.

| Credential | Format | Secret | Used by | Test value |
|---|---|---|---|---|
| `merchant` | string per gateway, format NOT DOCUMENTED | treat as secret | all gateway calls, in the JSON body | `zibal` |
| API access token | `Authorization: Bearer <token>`, created in the panel, shown once [S2+S9] | yes | report, refund | none |
| `accountId` | id of the connected corporate banking account | sensitive | refund | none |
| `merchantId` | gateway code; equality with `merchant` is not stated | sensitive | transaction report | none |

**Merchant setup**

1. Register, add the website (domain) and sign the facilitator contract [S5, SINGLE-SOURCE].
2. Register every outbound IP of the server. A wrong IP gives result `115` [S1+S6, CONFIRMED].
3. The server IP must be in Iran; other and unregistered IPs cannot connect [S5, SINGLE-SOURCE].
4. Choose the fee mode: deducted from the transaction, or from a fee wallet [S11, SINGLE-SOURCE]. Keep the fee wallet funded: if it falls to −1,000,000 IRR, or stays negative over 24 hours, wallet-linked services are cut [S11].
5. For API refunds only: activate corporate banking, create an API token (shown once [S9]) and restrict it by IP [S2].

## 4. Operations

**Common rules for the gateway.** `POST` with `Content-Type: application/json`, JSON response, no auth header. Only HTTP 200 is documented; the outcome is the `result` field [S1+S12]. No idempotency key exists. Platform API: 200 for success, 400 for invalid requests, 500 for server errors [S2, SINGLE-SOURCE].

In the raw exchanges, success bodies are copied from the source; the HTTP framing is assembled. Error exchanges are **CONSTRUCTED** unless stated: HTTP status, and the text of `message`, are assumed.

### 4.1 Create payment

`POST https://gateway.zibal.ir/v1/request` [S1+S13, CONFIRMED]

| Request field | Type | Required | Rules |
|---|---|---|---|
| `merchant` | string | yes | `zibal` for test |
| `amount` | integer (int64) | yes | **IRR**. Limits: section 7 |
| `callbackUrl` | string | yes | ≤ 5,000 chars; http or https; domain related to the registered site |
| `orderId` | string | no | described as your unique order id; length and charset NOT DOCUMENTED |
| `description` | string | no | length NOT DOCUMENTED |
| `mobile` | string | no | example `09123456789` |
| `allowedCards` | string[] | no | 16-digit card numbers |
| `nationalCode` | string | no | 10 digits |
| `checkMobileWithCard` | boolean | no | |
| `feeMode` | integer | no | 0 deduct from transaction, 1 from fee wallet |
| `percentMode`, `multiplexingInfos` | integer, array | no | split payments; do not send |

Code also sends fields that the specification does not list (`linkToPay`, `sms` [S13], `email` [S14]). Do not send them.

| Response field | Type | Notes |
|---|---|---|
| `result` | integer | `100` = created |
| `trackId` | integer (int64) | payment id; store as string |
| `message` | string | |

Success:

```http
POST /v1/request HTTP/1.1
Host: gateway.zibal.ir
Content-Type: application/json

{"merchant":"zibal","amount":160000,"callbackUrl":"https://yourapiurl.com/callback.php","description":"Hello World!","orderId":"ZBL-7799","mobile":"09123456789"}

HTTP/1.1 200 OK

{"trackId":15966442233311,"result":100,"message":"success"}
```

Error (CONSTRUCTED, amount 500):

```http
POST /v1/request HTTP/1.1
Host: gateway.zibal.ir
Content-Type: application/json

{"merchant":"zibal","amount":500,"callbackUrl":"https://merchant.example/payment/callback/a1"}

HTTP/1.1 200 OK

{"result":105,"message":"<not documented>"}
```

- **Repeated call:** no idempotency is documented; assume each call makes a new session. Whether a reused `orderId` is rejected is NOT DOCUMENTED. Use a new `orderId` per attempt.
- **Timeout:** the customer was never redirected, so nobody holds that session's `trackId`.
- **Deadline:** none.

### 4.2 Start (payment page)

`GET https://gateway.zibal.ir/start/{trackId}` [S1+S13, CONFIRMED]

| Input | Where | Required | Notes |
|---|---|---|---|
| `trackId` | path | yes | from 4.1 |
| `Referer` | header | yes [S1+S3+S13, CONFIRMED] | domain of the registered website; otherwise the customer is not sent to the gateway |

The response is the HTML payment page; it has no API fields.

```http
GET /start/15966442233311 HTTP/1.1          (CONSTRUCTED)
Host: gateway.zibal.ir
Referer: https://merchant.example/
```

Error: without a valid `Referer` the customer does not reach the bank page [S1+S4]. The exact response is NOT DOCUMENTED.

**Referer rules** (status CONFLICT)

| Question | S3 (published 2026-08-09, changed 2026-10-31) | S4 (published 2026-10-17, changed 2026-11-15, newer) |
|---|---|---|
| Subdomain of the registered domain | ignored by the Shaparak match, so allowed | not allowed |
| Apps and bots set the header by hand | yes (also S1, S13) | a value made by a server is not valid |

**Do this:** navigate the browser from a rendered page on the exact registered domain (link, `location.assign`, or a GET form). A bare server 301/302 is not enough per S4. Use `Referrer-Policy: strict-origin-when-cross-origin` or `origin` [R1]. `no-referrer`, `same-origin` and `rel="noreferrer"` remove the header [S4+R1]. Helmet's default is `no-referrer` [S12]. S4 gives a browser test page: `https://gateway.zibal.ir/referer/check`.

- `/start/{trackId}/direct` appears in code only [S17+S18]; do not rely on it.
- **Repeated call / deadline:** NOT DOCUMENTED.

### 4.3 Verify

`POST https://gateway.zibal.ir/v1/verify` [S1+S13+S18, CONFIRMED]

| Request field | Type | Required |
|---|---|---|
| `merchant` | string | yes |
| `trackId` | integer (int64) | yes |

| Response field | Type | Notes |
|---|---|---|
| `result` | integer | `100` verified now, `201` verified earlier |
| `message` | string | |
| `status` | integer | payment status, table 6.4 |
| `amount` | integer (int64) | **IRR** [S1+S13, CONFIRMED] |
| `orderId` | string | |
| `refNumber` | integer in S1 | bank reference. Code also types it as string [S13+S20]; store `String(value)` |
| `paidAt` | ISO date-time string | time zone NOT DOCUMENTED; store as received |
| `cardNumber` | string, masked | |
| `description` | string | |
| `multiplexingInfos` | array | ignore |

Success:

```http
POST /v1/verify HTTP/1.1
Host: gateway.zibal.ir
Content-Type: application/json

{"merchant":"zibal","trackId":15966442233311}

HTTP/1.1 200 OK

{"paidAt":"2018-03-25T23:43:01.053000","amount":1600,"result":100,"status":1,"refNumber":12312,"description":"Hello World!","cardNumber":"62741****44","orderId":"2211","message":"success"}
```

Error (CONSTRUCTED, unpaid session; request as in the success exchange):

```http
HTTP/1.1 200 OK

{"result":202,"message":"<not documented>"}
```

- **Repeated call:** returns `201` "قبلا تایید شده" [S1+S18, CONFIRMED]. Whether that body still holds `amount`, `refNumber` or `cardNumber` is not documented; two third-party sources say it holds only the code and message [S20+S21, UNVERIFIED]. Always follow `201` with inquiry.
- **Two calls at the same moment:** NOT DOCUMENTED.
- **Deadline:** NOT DOCUMENTED for the ordinary flow (section 13, item 1).

### 4.4 Inquiry

`POST https://gateway.zibal.ir/v1/inquiry` [S1+S20, CONFIRMED]. Request body as in verify. The only lookup key is `trackId` [S1, SINGLE-SOURCE].

| Response field | Type | Notes |
|---|---|---|
| `result` | integer | `100` = report made; says nothing about payment success |
| `status` | integer | payment state, table 6.4 |
| `amount` | integer (int64) | IRR [S1+S20, CONFIRMED] |
| `orderId`, `description`, `cardNumber`, `message` | string | |
| `refNumber` | integer | |
| `createdAt`, `paidAt`, `verifiedAt` | ISO date-time | |
| `wage` | integer | fee, IRR |
| `multiplexingInfos` | array | |

Success:

```http
POST /v1/inquiry HTTP/1.1
Host: gateway.zibal.ir
Content-Type: application/json

{"merchant":"zibal","trackId":15966442233311}

HTTP/1.1 200 OK

{"message":"success","result":100,"refNumber":12312,"paidAt":"2022-07-06T14:18:21.742000","verifiedAt":"2022-07-06T14:18:21.742000","status":1,"amount":10000,"orderId":"231","description":"Hello World !","cardNumber":"62741****44","multiplexingInfos":[],"wage":0,"createdAt":"2022-07-06T14:17:52.918000"}
```

Error (CONSTRUCTED): request `{"merchant":"zibal","trackId":1}`, answer `HTTP/1.1 200 OK` with `{"result":203,"message":"<not documented>"}`.

- **Repeated call:** read-only. **How long it works:** NOT DOCUMENTED.

### 4.5 Gateway transaction report (optional recovery)

`POST https://api.zibal.ir/v1/gateway/report/transaction`, Bearer token [S2, SINGLE-SOURCE].

| Request field | Type | Required |
|---|---|---|
| `merchantId` | string | yes |
| `orderId` | string | no, filter |
| `trackId`, `status` (1 verified, 2 paid unverified), `amount` | integer | no |
| `mobile`, `cardNumber`, `iban`, `fromDate`, `toDate` | string | no |
| `page` (default 1), `size` (default 100), `transactionType` | integer | no |
| `verbose` | boolean | no, default false |

| Response field | Type | Notes |
|---|---|---|
| `result` | integer | `1` = success |
| `message` | string | |
| `total`, `sum` | integer | count and sum of amounts |
| `data[].trackId`, `data[].amount` | integer | amount in IRR |
| `data[].orderId`, `data[].paidAt` | string | |
| `data[].status`, `data[].transactionType` | integer | |
| `data[].refNumber`, `description`, `mobile`, `cardNumber`, `iban` | string | only with `verbose: true` |
| `data[].multiplexingInfos` | array | only with `verbose: true` |

The documented `status` values cover paid transactions only (1, 2); whether unpaid ones are listed is not stated. Deadline and history depth: NOT DOCUMENTED.

Success (trimmed):

```http
POST /v1/gateway/report/transaction HTTP/1.1
Host: api.zibal.ir
Authorization: Bearer ACCESS_TOKEN
Content-Type: application/json

{"size":10,"page":1,"merchantId":"5b86d252f92ea1048015ae35","verbose":false}

HTTP/1.1 200 OK

{"total":1,"result":1,"sum":1000000,"message":"موفق","data":[{"amount":1000000,"trackId":3719987,"orderId":"","status":1,"paidAt":"2019-04-18T18:28:39.342000","refNumber":"12355070545","transactionType":0}]}
```

Error (CONSTRUCTED, wrong token; request as above): `HTTP/1.1 400` with `{"result":3,"message":"<not documented>"}`. Read-only; safe to repeat.

### 4.6 Refund and reversal

`POST https://api.zibal.ir/v1/account/refund`, Bearer token [S2, SINGLE-SOURCE].

| Request field | Type | Required | Notes |
|---|---|---|---|
| `trackId` | integer | yes | a successful gateway transaction |
| `accountId` | string | yes | corporate banking account |
| `amount` | integer | no | IRR, ≤ transaction amount; omitted = full |
| `tryReverse` | boolean | no | default `false`; `true` = reverse if possible, else refund |
| `cardNumber` | string | no | refund to this card instead |
| `description` | string | no | |

| Response field | Type | Notes |
|---|---|---|
| `status` | boolean | request accepted |
| `result` | integer | tables 6.5, 6.6 |
| `message` | string | |
| `data.reversed` | boolean | `true` = reversed; `false` = refund registered |
| `data.remaining` | integer | with a refund |
| `data.split[].refundId` | string | keep it for 4.7 |
| `data.split[].amount`, `wageAmount` | integer | IRR |
| `data.split[].predictedTime` | string | expected transfer time |

Success, reversal and refund:

```http
POST /v1/account/refund HTTP/1.1
Host: api.zibal.ir
Authorization: Bearer ACCESS_TOKEN
Content-Type: application/json

{"trackId":2808993485,"accountId":"677b99b16f38030013011ed7","tryReverse":true}

HTTP/1.1 200 OK

{"status":true,"result":1,"message":"موفق","data":{"reversed":true}}
```

```json
{"status":true,"result":1,"message":"با موفقیت ثبت شد.","data":{"reversed":false,"remaining":49950000,"split":[{"wageAmount":0,"amount":30000,"predictedTime":"2025-05-13T10:45:00.898717","refundId":"184787"}]}}
```

Error (CONSTRUCTED, balance too low; request as above): `HTTP/1.1 400` with `{"status":false,"result":9,"message":"<not documented>"}`.

**Treat as success only when `status === true`, `result === 1` and `data` is present**, because result `1` also appears in the refund error table as "transaction not found".

- **Repeated call:** not safe to assume. There is no idempotency key, and several partial refunds look possible (`remaining`). After any unclear answer, call 4.7 with `transactionTrackId` before doing anything else.
- **Deadline:** section 9.

### 4.7 Refund inquiry

`POST https://api.zibal.ir/v1/account/refund/inquiry`, Bearer token [S2, SINGLE-SOURCE]. Send `{"refundId": <int>}` or `{"transactionTrackId": <int>}`.

| Response field | Type | Notes |
|---|---|---|
| `result`, `message` | integer, string | `1` = success |
| `data[].refundId` | string | |
| `data[].amount`, `wage` | integer | IRR |
| `data[].status`, `statusEn`, `statusFa` | integer, string, string | table 6.7 |
| `data[].createdAt`, `description` | string | |
| `data[].checkoutDetail` | object | `amount`, `status`, `type`, `refNumber`, `settlementDate`, `persianSettlementDate`, `subMerchant`, `details[]` |
| `data[].transactionDetail` | object | `amount`, `trackId`, `orderId`, `status`, `paidAt`, `refNumber`, `description`, `mobile`, `cardNumber` |
| `data.reversed`, `reversedAt`, `reversedAtJalali` | boolean, string, string | answer for a reversal |

Deadline: NOT DOCUMENTED.

Success (trimmed):

```http
POST /v1/account/refund/inquiry HTTP/1.1
Host: api.zibal.ir
Authorization: Bearer ACCESS_TOKEN
Content-Type: application/json

{"refundId":2859410818}

HTTP/1.1 200 OK

{"result":1,"data":[{"refundId":"188420","amount":30000,"status":2,"statusEn":"PAID","statusFa":"پرداخت شده","transactionDetail":{"trackId":273650645,"amount":806000,"status":15}}]}
```

Error (CONSTRUCTED): request `{"refundId":0}`, answer `HTTP/1.1 400` with `{"result":6,"message":"<not documented>"}`. Read-only.

### 4.8 Variants not to use

- **Lazy** (`/request/lazy`, `/verify` without `/v1`): the callback is a `POST` with a JSON body, and neither who sends it nor how the customer returns is documented [S1+S12]. It does not fit a browser-return flow. Its one advantage: unverified money is documented to return after 20 minutes [S1]; a Zibal blog says 15 minutes [L3] and another says under 30 [L1] (CONFLICT; assume 15).
- **PolPay** (`apsp: true`): account payment with its own limits and string `refNumber` [S10].

## 5. Callback

Method `GET`, fields in the query string, to your `callbackUrl` when the payment state changes [S1+S14, CONFIRMED].

| Field | Values |
|---|---|
| `success` | `1` successful, `0` otherwise |
| `trackId` | payment id, as text |
| `orderId` | present only if sent at creation |
| `status` | table 6.4 |

```text
Success (from S1):      ?trackId=9900&success=1&status=2&orderId=1
Cancel (CONSTRUCTED):   ?trackId=9900&success=0&status=3&orderId=1
Failure (CONSTRUCTED):  ?trackId=9900&success=0&status=5&orderId=1
```

- **Identify the payment** by `<attemptId>` in your path, then use the stored `trackId`. A different `trackId` or `orderId` in the query is a reason to log, never to switch records.
- **No signature is documented** [S1+S12, NOT DOCUMENTED]. No query value can be trusted. Call verify whatever `success` says.
- **May arrive more than once.** A Zibal blog describes a "Push Transaction" service that resends an unconfirmed result 5 times within 5 minutes [L1, UNVERIFIED]; a third party says these come from Zibal's servers without cookies or session [L6]. The route must work without a session and be idempotent.
- The HTTP response Zibal expects is NOT DOCUMENTED. Answer 200 or redirect to your result page.

## 6. Code map

### 6.1 Create (`result`) [S1; codes 100–116 and 140 also in S13 or S18]

At creation nothing can have been paid, so a rejected create is final.

| Code | Original message | Meaning | Result |
|---|---|---|---|
| 100 | با موفقیت انجام شد. | created | `pending` |
| 102 | `merchant`یافت نشد. | unknown merchant | `failed` + alert |
| 103 | `merchant`غیرفعال / عدم امضا قرارداد درگاه مربوطه | inactive or unsigned contract | `failed` + alert |
| 104 | `merchant`نامعتبر | invalid merchant | `failed` + alert |
| 105 | `amount` باید حداقل 1,000 ریال باشد. | under minimum | `failed` |
| 106 | `callbackUrl`نامعتبر می‌باشد. (باید با http یا https شروع شود و دامنه آن با وب‌سایت ثبت‌شده برای درگاه مرتبط باشد) | bad scheme or domain | `failed` + alert |
| 107 | `percentMode`نامعتبر می‌باشد. (تنها 0 و 1 قابل قبول هستند) | only 0 or 1 | `failed` |
| 108 | یک یا چند ذی‌نفع در `multiplexingInfos` نامعتبر می‌باشند. | split payee invalid | `failed` |
| 109 | یک یا چند ذی‌نفع در `multiplexingInfos` غیرفعال می‌باشند. | split payee inactive | `failed` |
| 110 | در حالت `feeMode: 0`، هیچ آیتمی در `multiplexingInfos` به‌عنوان `wagePayer` مشخص نشده و ذی‌نفع `self` هم در آن وجود ندارد. | no fee payer in split | `failed` |
| 111 | `amount` با مجموع سهم‌ها در `multiplexingInfos` برابر نمی‌باشد. | split sum differs | `failed` |
| 112 | موجودی کیف پول کارمزد جهت کسر کارمزد کافی نیست. | fee wallet empty | `failed` + alert |
| 113 | `amount` مبلغ تراکنش از سقف مجاز بیشتر است. (سقف کلی 4,000,000,000 ریال است و ممکن است برای درگاه شما سقف کمتری تعیین شده باشد) | over maximum | `failed` |
| 114 | کد ملی ارسالی نامعتبر است. | bad national code | `failed` |
| 115 | ip شما در پنل کاربری ثبت نشده است. | IP not registered | `failed` + alert |
| 116 | `feeMode` نامعتبر می‌باشد. (تنها عدد صحیح قابل قبول است) | bad fee mode | `failed` |
| 117 | طول `callbackUrl` بیش از حد مجاز است. (حداکثر 5,000 کاراکتر) | over 5,000 chars [S1 only] | `failed` |
| 118 | ساختار `multiplexingInfos` نامعتبر است. (هر آیتم باید یکی از فیلدهای `bankAccount` یا `subMerchantId` را داشته باشد) | bad split item [S1 only] | `failed` |
| 140 | `callbackUrl` ارسال نشده است. | missing callback | `failed` |
| 141 | سهم ذی‌نفعی که کارمزد از آن کسر می‌شود (`wagePayer` یا `self`) از مبلغ کارمزد کمتر است. | share under fee [S1 only] | `failed` |

### 6.2 Verify (`result`) [S1+S13+S18, CONFIRMED]

| Code | Original message | Meaning and action | Result |
|---|---|---|---|
| 100 | با موفقیت تایید شد. | with `status=1` and equal amount | `paid` |
| 100 | (same) | amount differs or missing, or `status≠1`: inquiry, then manual review | `retryable` |
| 102 | `merchant` یافت نشد. | configuration; money may exist | `retryable` + alert |
| 103 | `merchant` غیرفعال | same | `retryable` + alert |
| 104 | `merchant` نامعتبر | same | `retryable` + alert |
| 115 | ip شما در پنل کاربری ثبت نشده است. | same | `retryable` + alert |
| 201 | قبلا تایید شده | inquiry; `status=1` and equal amount (otherwise table 6.4) | `already-verified` |
| 202 | سفارش پرداخت نشده یا ناموفق بوده است. (جهت اطلاعات بیشتر جدول وضعیت‌ها را مطالعه کنید) | **not final by itself**: inquiry, then table 6.4 | from 6.4; no inquiry answer → `retryable` |
| 203 | `trackId` نامعتبر می‌باشد. | unexpected for a stored id | `retryable` + alert |

Lazy verify adds `-1` "درخواست دیگری برای این تراکنش در حال پردازش است" (another request is running): `retryable` [S1].

### 6.3 Inquiry (`result`) [S1]

| Code | Original message | Meaning | Result |
|---|---|---|---|
| 100 | با موفقیت گزارش ایجاد شد. | report created | from `status`, table 6.4 |
| 102 | `merchant` یافت نشد. | unknown merchant | `retryable` + alert |
| 103 | `merchant` غیرفعال | inactive merchant | `retryable` + alert |
| 104 | `merchant` نامعتبر | invalid merchant | `retryable` + alert |
| 203 | `trackId` نامعتبر می‌باشد. | invalid `trackId` | `retryable` + alert |

### 6.4 Payment status (`status`) [S1+S13, CONFIRMED]

"30-min rule": the background job returns `pending` instead of a final result while the attempt is younger than 30 minutes, because nothing says a session cannot still succeed. The 30 minutes is a recommendation of this report. In the callback request (the customer is back) these statuses are final at once; the provider's plugin likewise closes an unsuccessful callback at once [S14].

| Status | Original message | Meaning | Result |
|---|---|---|---|
| -1 | در انتظار پرداخت | not paid yet | `pending` |
| -2 | خطای داخلی | internal error | `retryable`; manual after 72 h, never auto-fail |
| 1 | پرداخت شده - تاییدشده | paid, verified; check amount | `already-verified` |
| 2 | پرداخت شده - تاییدنشده | paid, **not verified**: call verify now | `pending` until verify answers |
| 3 | لغوشده توسط کاربر | cancelled by customer | `cancelled` (30-min rule) |
| 4 | شماره کارت نامعتبر می‌باشد. | invalid card | `failed` (30-min rule) |
| 5 | موجودی حساب کافی نمی‌باشد. | insufficient funds | `failed` (30-min rule) |
| 6 | رمز واردشده اشتباه می‌باشد. | wrong password | `failed` (30-min rule) |
| 7 | تعداد درخواست‌ها بیش از حد مجاز می‌باشد. | too many requests | `failed` (30-min rule) |
| 8 | تعداد پرداخت اینترنتی روزانه بیش از حد مجاز می‌باشد. | daily count limit | `failed` (30-min rule) |
| 9 | مبلغ پرداخت اینترنتی روزانه بیش از حد مجاز می‌باشد. | daily amount limit | `failed` (30-min rule) |
| 10 | صادرکننده‌ی کارت نامعتبر می‌باشد. | invalid issuer | `failed` (30-min rule) |
| 11 | خطای سوییچ | bank switch error | `retryable`; `failed` if unchanged after 72 h [S7] |
| 12 | کارت قابل دسترسی نمی‌باشد. | card unreachable | `failed` (30-min rule) |
| 15 | تراکنش استرداد شده | refunded | if recorded paid: keep, note refund. Else `retryable` + manual (may be partial) |
| 16 | تراکنش در حال استرداد | refund in progress | `retryable` |
| 18 | تراکنش ریورس شده | reversed, full amount returns | `failed` |
| 21 | پذیرنده نامعتبر است | invalid acceptor | `failed` (30-min rule) + alert |

Money taken on a payment shown as failed usually returns within 72 working hours [S7, SINGLE-SOURCE; also L2].

### 6.5 Refund-specific codes (refund endpoint) [S2, SINGLE-SOURCE]

Codes 1–9 collide with the general table (6.6); the document does not say which applies.

| Code | Original message | Meaning | Result |
|---|---|---|---|
| 1 (with `status:false`) | تراکنشی یافت نشد | transaction not found | `failed` |
| 2 | کیف پول مورد نظر یافت نشد. | wallet not found | `retryable` → refund inquiry |
| 3 | ریفاند این تراکنش در حال پردازش است | refund already processing | `pending` → refund inquiry |
| 4 | ریفاند این تراکنش انجام شده است | refund already done | `pending` → refund inquiry |
| 5 | تراکنش درخواست شده موفق نبوده است | transaction was not successful | `retryable` → refund inquiry |
| 6 | مبلغ وارد شده از مبلغ تراکنش بیشتر است | amount above transaction | `retryable` → refund inquiry |
| 7 | امکان ریفاند این تراکنش به دلیل عدم دسترسی به شماره کارت میسر نیست. | card number unavailable | `retryable` → refund inquiry |
| 8 | شماره کارت معتبر نیست. | invalid card number | `retryable` → refund inquiry |
| 9 | موجودی شما برای انجام این ریفاند کافی نیست | balance too low | `retryable` → refund inquiry |
| 10 | مبلغ ریفاند قابل انجام از 1000 تومان کمتر است. | under 1,000 toman | `failed` |
| 11 | موجودی کیف پول شما برای کسر کارمزد این ریفاند کافی نیست | fee wallet too low | `failed` |
| 14 | حساب متصل بانکداری شرکتی یافت نشد. | no connected bank account | `failed` |
| 15 | ریفاند از بانکداری شرکتی از ساعت ۱۱:۵۰ تا ۱۲ امکان پذیر نمی‌باشد. | daily blackout | `retryable` after 12:00 |
| 16 | ریفاند از منبع بانک خاورمیانه از ساعت ۱۲ تا ۲ شب امکان‌پذیر نمی‌باشد. | night blackout (Middle East Bank) | `retryable` after 02:00 |
| 17 | مبلغ ریفاند از منبع بانکداری شرکتی نمی‌تواند بیشتر از ۱۰۰ میلیون تومان باشد. | over 100,000,000 toman | `failed` |
| 18 | خطا در تبدیل شماره کارت به شبا ریفاند از منبع بانکداری شرکتی | card to IBAN conversion failed | `failed` |
| 19 | ریفاند از منبع بانکداری شرکتی این تراکنش به مشکل خورده است و تا ساعاتی دیگر این ریفاند بررسی می‌شود. | bank problem, under review | `pending` |
| 20 | خطا در کارت به شبا: شبا قابل استعلام و واریز نبود | IBAN cannot be paid | `failed` |
| 500 | خطای ناشناخته در ریفاند بانکداری شرکتی - بررسی می‌کنیم. | unknown error, under review | `retryable` → refund inquiry |

### 6.6 Platform general codes (report, refund, refund inquiry) [S2]

For the report and refund inquiry: `1` = success; every other code → `retryable` (configuration codes also alert). For the refund endpoint use the row in 6.5 when the number appears there.

| Code | Original message | Meaning | Result |
|---|---|---|---|
| 1 | موفق | success | success |
| 2 | API Key به درستی ارسال نشده است. | token not sent correctly | `retryable` + alert |
| 3 | API Key صحیح نیست. | wrong token | `retryable` + alert |
| 4 | اجازه دسترسی به این سرویس صادر نشده‌است. | no access to this service | `retryable` + alert |
| 5 | callbackUrl نامعتبر است. | invalid `callbackUrl` | `retryable` |
| 6 | مقدار ورودی نامعتبر است | invalid input | `retryable` |
| 7 | IP ارسال‌کننده درخواست نامعتبر می‌باشد. | IP not allowed | `retryable` + alert |
| 8 | API Key غیرفعال است. | token disabled | `retryable` + alert |
| 9 | حداقل مبلغ باید 1000 ریال باشد. | under 1,000 IRR | `retryable` |
| 21 | شماره شبای وارد شده معتبر نیست.( 26 کاراکتر و شروع با IR و بدون خط تیره (-) و فاصله) | invalid IBAN | `failed` |
| 29 | موجودی کیف‌پول کارمزد برای این عملیات کافی نیست | fee wallet too low | `failed` |
| 44 | با ورودی های داده شده شبای مورد نظر یافت نشد | IBAN not found | `failed` |
| 45 | سرویس دهنده ها برای استعلام در دسترس نیستند | inquiry providers unavailable | `retryable` |

The specification also has a wallet code table (10–18); no operation here uses wallets.

### 6.7 Refund states [S2]

| Field | Value | Meaning | Result |
|---|---|---|---|
| `data[].status` | 0 `PENDING` | waiting | `pending` |
| | 1 `ALLOCATED` | waiting for bank transfer | `pending` |
| | 2 `DONE` (the example says `PAID`: CONFLICT, match the number) | done | `paid` |
| | 3 `FAILED` | failed | `failed` |
| `checkoutDetail.status` | 0 | transfer succeeded | `paid` |
| | 1 | returned by bank | `failed` |
| | 2 | moved back to wallet | `failed` |

Refund `type`: 4 = corporate banking; 1 and 3 are marked out of service.

### 6.8 Transport and unknown cases (every operation)

| Case | Result |
|---|---|
| Unknown `result` or `status` | `retryable` + alert |
| HTTP 5xx | `retryable` |
| Other non-2xx | parse the body; a known `result` follows its table, else `retryable` |
| Timeout, connection reset, TLS error | `retryable` |
| Unreadable or non-object body, missing `result` | `retryable` |

A transport failure at **create** may be closed as `failed` by the job when no `trackId` was stored: the start URL was never issued.

## 7. Money

| Operation | Field | Unit |
|---|---|---|
| Create | `amount` | IRR [S1+S13+S20, CONFIRMED] |
| Verify | `amount` | IRR [S1+S13, CONFIRMED] |
| Inquiry | `amount`, `wage` | IRR [S1+S20 for amount, CONFIRMED] |
| Callback | — | carries no amount |
| Report | `amount` | IRR [S2] |
| Refund | `amount` | IRR [S2]; its error texts speak of toman |

Convert once: `rial = currency === "IRT" ? value * 10 : value`; require `Number.isSafeInteger(rial)`.

| Limit | Value | Status |
|---|---|---|
| Minimum | `≥ 1,000` IRR in S1; `> 1,000` in the SDK check [S13] and code messages [S16+S18] | CONFLICT. Either reading is harmless: check `≥ 1,000`, handle `105` |
| Maximum in API spec | 4,000,000,000 IRR; a gateway may be set lower [S1] | CONFLICT |
| Maximum in help article | 200,000,000 toman = 2,000,000,000 IRR; lower per gateway possible [S5, 2026-10-17] | CONFLICT |
| Daily per national id | 200,000,000 toman; crypto businesses 25,000,000 toman | [S5, SINGLE-SOURCE] |
| Refund minimum / maximum | 1,000 toman / 100,000,000 toman (corporate banking) | [S2, SINGLE-SOURCE] |

Recommendation: a configurable maximum, default 2,000,000,000 IRR, and handle `113`. The real cap is set by Zibal per gateway, within the national rule.

**Proof of the paid amount.** Verify returns `amount`. Record `paid` only if `result=100`, `status=1`, `amount` equals the stored IRR amount and `orderId` (if present) equals yours. For `201`, apply the same checks to the inquiry answer. The fee mode changes what the merchant receives, not what the customer pays [S11].

## 8. Scenarios

| # | Case | Provider answer | Adapter action |
|---|---|---|---|
| 1 | Success | callback `success=1&status=2`; verify `100`, `status 1` | check amount → `paid`; store `refNumber`, `paidAt`, `cardNumber` |
| 2 | Cancel | callback `success=0&status=3`; verify `202`; inquiry `status 3` | `cancelled`. If inquiry says `-1`: `pending` |
| 3 | Paid, no callback | inquiry `status 2` | verify → `paid`. Works only if `trackId` was stored. If verify is refused: `retryable`, alert a human |
| 4 | Verify times out after processing | retry gives `201`; inquiry `status 1` | amount equal → `already-verified` (record paid once) |
| 5 | Two callbacks or two verifies | one `100`, the other `201` (truly concurrent behaviour NOT DOCUMENTED) | lock per attempt; `UPDATE … WHERE state <> 'paid'`; fulfil only if a row changed |
| 6 | Forged or foreign identifiers | verify of the stored `trackId` gives `202`, inquiry `-1` | ignore query ids; `pending`, never `failed`. Rate-limit the route |
| 7 | Different or missing amount | verify or inquiry amount ≠ stored | never `paid`, never `failed`: `retryable` + manual review; refund by hand |
| 8 | Settle fails | no settle operation exists | not applicable |
| 9 | Job asks while customer is on the page | inquiry `status -1` (verify would give `202`) | `pending`. A decline status inside 30 minutes: `pending` |
| 10 | Job asks after the deadline | deadline and answer NOT DOCUMENTED | follow the status: `2` → verify, else `retryable` + manual; `15/16/18` → table 6.4; `203` → `retryable` + manual; old `-1` → stays `pending` |

## 9. Reversal and refund

| | Reversal | Refund |
|---|---|---|
| How | `tryReverse: true` | `tryReverse: false` (default), or automatic fallback |
| Money source | the transaction itself | your corporate banking account |
| Allowed | successful transaction; only PSPs SEP, Sepehr, AP (آپ), Sadad | successful transaction |
| Deadline | usually up to about 1 hour [S2; L5 says 60 minutes] | no time or count limit |
| Amount | full only; a partial amount becomes a refund | full or partial |
| Blackouts | — | 11:50–12:00; 00:00–02:00 for Middle East Bank source |

All [S2, SINGLE-SOURCE].

- Prerequisites: active corporate banking, API token. A refund by hand outside this system stays your fallback.
- S2 does not say whether a paid but **unverified** payment can be refunded.
- **Repeated calls are not safe.** Store a refund intent before calling; on any unclear answer, ask refund inquiry by `transactionTrackId`; never retry automatically.

## 10. Adapter recommendations

All numbers here are recommendations of this report, not provider rules.

**Timeouts and retries.** 10 s per call in the callback request, one immediate retry on network error or 5xx (a repeat returns `201`). Then answer the customer "pending" and leave it to the job.

**Job schedule** (minutes after creation): 2, 4, 7, 10, 14, 20, 30, 60, 120, 360, 720, 1440. After a failed verify, also at +30 s, +1 min, +2 min, +5 min. The early checks matter because the deadline is unknown; the shortest documented one for any Zibal mode is 15 minutes.

**Giving up**

| Last known state | Rule |
|---|---|
| `-1` | stop polling after 24 h; **keep `pending`**, flag as abandoned; a late callback still verifies |
| `2`, or verify unknown | never give up automatically; alert at 15 min; continue every 6 h to 72 h; then a person decides (verify or refund) |
| `-2`, `11` | as in table 6.4 |
| 3–10, 12, 21 | final (the job applies the 30-min rule) |
| 18 | final |

**Store at creation:** attempt id, `trackId` (string), `orderId`, amount in IRR, original currency, which merchant configuration (and test flag), `callbackUrl`, creation time.

**From the callback:** nothing is required for correctness. Log arrival time, `success`, `status`, and whether `trackId` matched.

**From verify or inquiry:** `result`, `status`, `amount`, `refNumber` (string), `paidAt`, `verifiedAt`, masked `cardNumber`.

**Hide in logs:** `merchant`, `Authorization`, `accountId`, `mobile`, `nationalCode`, `allowedCards`, `cardNumber`, `hashedCardNumber`, `iban`, `description`.

**Identifiers.** `orderId` is a string, so number, UUID and 24-hex ids fit; keep it unique per attempt. `trackId` is int64 in the API and text in the callback; documented examples have up to 14 digits, under 2^53, but no bound is stated. After parsing, require `Number.isSafeInteger`; otherwise stop and alert (or take the digits from the raw body). Send it as a JSON number.

**Decision procedure**

```ts
// trackId always comes from storage, never from the request
async function resolve(a: Attempt, from: "callback" | "job"): Promise<Outcome> {
  let fromVerify = from === "callback";
  let r = fromVerify ? await verify(a.trackId) : await inquiry(a.trackId);
  if (!fromVerify && r.result === 100 && r.status === 2) {
    r = await verify(a.trackId);
    fromVerify = true;
  }
  if (fromVerify && (r.result === 201 || r.result === 202)) {
    r = await inquiry(a.trackId);
    fromVerify = false;
  }
  if (r.result !== 100) return "retryable";                  // alert on 102-104, 115, 203
  if (fromVerify && r.status !== 1) return "retryable";      // manual review
  if (r.status === 1) {
    const ok = r.amount === a.amountRial && (r.orderId == null || String(r.orderId) === a.orderId);
    if (!ok) return "retryable";                             // manual review
    return fromVerify ? "paid" : "already-verified";
  }
  return mapStatus(r.status, a.ageMinutes, from);            // table 6.4
}
```

Record a payment as paid only once, whichever of the two success results arrives. Catch transport and parse errors around the whole function and return `retryable`.

## 11. Problems for the consumer

| Requirement | Problem | Failing case |
|---|---|---|
| A background job settles unfinished payments | No documented deadline or money rule for unverified payments | Job or server is down after payment; money may stay with the merchant (or return) while the record stays `pending` |
| Final results only `failed` / `cancelled` | No "expired" state: an abandoned session can stay `-1` | Customer closes the page; record stays `pending` for good |
| One answer → one result | `201` and `202` alone decide nothing | Both need a second call (inquiry) |
| Job knows only creation data | Inquiry needs `trackId` | `trackId` write lost after create: only the report API (second credential) can find it by `orderId`, once paid |
| Plain server calls | Registered Iranian IP required | Foreign or changing outbound IP → `115` or no connection; during verify that leaves paid money unverified |
| Redirect by link or auto-submit | `Referer` must match the registered domain | Server 302, `no-referrer`, app or bot, other domain or subdomain |
| Per-installation callback domain | Domain must relate to the gateway's website | One merchant key used from another domain → `106` |
| Optional API refund | Separate token, corporate banking, no idempotency | A retried partial refund may pay twice |

The per-payment callback path, string ids and IRT prices fit.

## 12. Critical facts

"SS" (standard set) for NOT DOCUMENTED rows = Zibal's documents (S1–S11), Zibal's code (S12–S17), the third-party code (S18–S21) and targeted web searches in Persian and English.

| # | Fact | Status | Shortest quote | Sources |
|---|---|---|---|---|
| 1 | Gateway `https://gateway.zibal.ir` | CONFIRMED | `https://gateway.zibal.ir` | S1, S13, S18 |
| 2 | Create `POST /v1/request` | CONFIRMED | `/v1/request` | S1, S13 |
| 3 | Start `GET /start/{trackId}` | CONFIRMED | `/start/{trackId}` | S1, S13 |
| 4 | Verify `POST /v1/verify` | CONFIRMED | `/v1/verify` | S1, S13, S18 |
| 5 | Inquiry `POST /v1/inquiry` | CONFIRMED | `/v1/inquiry` | S1, S20 |
| 6 | Test merchant `zibal` | CONFIRMED | `merchant: zibal` | S1, S13 |
| 7 | Amounts are rial | CONFIRMED | «(به ریال)» | S1, S13, S20 |
| 8 | Minimum 1,000 | CONFLICT | «حداقل 1,000 ریال» / `amount <= MIN_AMOUNT` rejected | S1; S13 |
| 9 | Maximum | CONFLICT | «سقف کلی 4,000,000,000 ریال» / «200 میلیون تومان» | S1; S5 |
| 10 | Success `result=100` | CONFIRMED | «با موفقیت تایید شد» | S1, S13 |
| 11 | Repeat verify → `201` | CONFIRMED | «قبلا تایید شده» | S1, S18 |
| 12 | `201` body has no amount | UNVERIFIED | "omits the reference number and the amount" | S20, S21 |
| 13 | Concurrent verify behaviour | NOT DOCUMENTED | — | SS |
| 14 | Status values | CONFIRMED | «پرداخت شده - تاییدنشده» | S1, S13 |
| 15 | Create codes 117, 118, 141 | SINGLE-SOURCE | `117`, `118`, `141` | S1 |
| 16 | Other create and verify codes | CONFIRMED | `105`, `202`, `203` | S1, S13, S18 |
| 17 | Callback is GET with 4 fields | CONFIRMED | «متد `GET`» / `$_GET['success']` | S1, S14 |
| 18 | Callback signature | NOT DOCUMENTED | "no signature on callbacks" | S1, S12; SS |
| 19 | `trackId` int64 in API | CONFIRMED | `int64` / `(int)` | S1, S18 |
| 20 | `trackId` upper bound | NOT DOCUMENTED | — | SS |
| 21 | `orderId` optional string | CONFIRMED | «(اختیاری» | S1, S13 |
| 22 | Ordinary-flow verify deadline | NOT DOCUMENTED | "documented only for lazy mode" | S12; SS |
| 23 | Fate of unverified money, ordinary flow | CONFLICT (no official statement) | «بازگشت داده نمی‌شوند» / "is reversed to the payer" | L1; S20 |
| 24 | Lazy window | CONFLICT | «۲۰ دقیقه» / «۱۵ دقیقه» | S1; L3 |
| 25 | Payment page lifetime (card) | NOT DOCUMENTED | — (PolPay only: «حداکثر ۱۵ دقیقه») | SS; S10, L4 |
| 26 | `Referer` required | CONFIRMED | «ارسال Referer الزامی است» | S1, S3, S13 |
| 27 | Referer: subdomain, manual value | CONFLICT | «نه ساب‌دامین» / «نادیده می‌گیرد» | S4; S3 |
| 28 | Callback domain must match site | CONFIRMED | «دامنه آن با وب‌سایت ثبت‌شده» | S1, S10 |
| 29 | IP registration (`115`) | CONFIRMED | «آی‌پی‌های مجاز» | S1, S6 |
| 30 | Iran IP only | SINGLE-SOURCE | «IP خارج از ایران» | S5 |
| 31 | Inquiry only by `trackId`; report by `orderId` | SINGLE-SOURCE | «فیلتر شماره سفارش» | S1, S2 |
| 32 | How long inquiry works | NOT DOCUMENTED | — | SS |
| 33 | Gateway error HTTP status and body | NOT DOCUMENTED | "Only HTTP 200 is documented" | S12; SS |
| 34 | Refund endpoint, fields, unit | SINGLE-SOURCE | `tryReverse` | S2 |
| 35 | Reversal about 1 h, four PSPs | SINGLE-SOURCE | «تا یک ساعت» | S2 (L5) |
| 36 | Refund has no time limit | SINGLE-SOURCE | «محدودیت زمانی» … «وجود ندارد» | S2 |
| 37 | Repeated refund safety | NOT DOCUMENTED | — | S2, S12; web searches |
| 38 | No settle operation | CONFIRMED | only `request`, `verify` | S1, S13 |
| 39 | Wallet credit and payout timing | SINGLE-SOURCE | «بلافاصله پس از انجام تراکنش» | S8 |
| 40 | Callback resend (Push Transaction) | UNVERIFIED | «5 بار» | L1, L6 |
| 41 | Reused `orderId` | NOT DOCUMENTED | — | SS |
| 42 | `refNumber` type | CONFLICT | `integer` / `string` | S1; S20 |

## 13. Open items (most harmful first)

Commands use the public test merchant; replace `ZM`, `TOKEN` and ids with your own. Run them yourself from an allowed IP.

```bash
ZM=zibal
GW=https://gateway.zibal.ir
J='Content-Type: application/json'
```

**1. Unverified payment in the ordinary flow** (#22, #23)
Default: verify at once, retry as in section 10, never mark `failed`, assume the money does not come back.
پرسش از پشتیبانی:
> در روش عادی (غیر Lazy) درگاه، اگر تراکنش موفق وریفای نشود، وجه خودکار به کارت پرداخت‌کننده برمی‌گردد؟ پس از چه مدت و از چه لحظه‌ای؟ تا چه زمانی `/v1/verify` برای آن تراکنش پذیرفته می‌شود و پس از آن چه `result` و `status` برمی‌گردد؟

A live check needs a real gateway and a small real payment left unverified, then inquiry at 15 min, 1 h, 24 h, 72 h:
```bash
curl -sS -i $GW/v1/inquiry -H "$J" -d "{\"merchant\":\"$ZM\",\"trackId\":<TRACK_ID>}"
```

**2. Body of `201`, and concurrent verify** (#12, #13)
Default: inquiry after every `201`; one lock per attempt.
```bash
# after completing a test payment for <TRACK_ID>: three parallel calls, then one more
for i in 1 2 3; do curl -sS -i $GW/v1/verify -H "$J" -d "{\"merchant\":\"$ZM\",\"trackId\":<TRACK_ID>}" & done; wait
curl -sS -i $GW/v1/verify -H "$J" -d "{\"merchant\":\"$ZM\",\"trackId\":<TRACK_ID>}"
```

**3. Can a declined or cancelled session still succeed; page lifetime** (#25)
Default: 30-minute rule; keep old `-1` as `pending`. Hints only: PolPay pages last at most 15 minutes [S10]; a blog puts payment page timeouts in general at 10–15 minutes [L4].
> صفحهٔ پرداخت یک `trackId` تا چند دقیقه معتبر است؟ آیا `trackId` که وضعیت ۳ تا ۱۲ گرفته، بعداً می‌تواند موفق شود؟

**4. Status 15/16 after a partial refund**
Default: never turn a paid record into `failed`.
> پس از استرداد بخشی از مبلغ، `status` در `/v1/inquiry` چه مقداری می‌شود؟ ۱۵، ۱ یا چیز دیگر؟

**5. Refund idempotency and code table** (#34, #37)
Default: no automatic retry; check by `transactionTrackId`.
```bash
curl -sS -i https://api.zibal.ir/v1/account/refund/inquiry -H "Authorization: Bearer $TOKEN" -H "$J" -d '{"transactionTrackId":<TRACK_ID>}'
```
> آیا ارسال دوبارهٔ یک درخواست استرداد جزئی، استرداد دوم ثبت می‌کند؟ در `/v1/account/refund` کدهای ۱ تا ۹ از جدول عمومی‌اند یا جدول استرداد؟

**6. Error format of the gateway** (#33)
Default: read `result` at any status; unreadable → `retryable`.
```bash
curl -sS -i $GW/v1/verify -H "$J" -d "{\"merchant\":\"$ZM\",\"trackId\":1}"
curl -sS -i $GW/v1/verify -H "$J" -d '{'
curl -sS -i $GW/v1/verify -H "$J" -d '{}'
```

**7. How long inquiry works** (#32)
Default: `203` on a stored id → `retryable` + manual.
> `/v1/inquiry` تا چه مدت پس از ایجاد تراکنش پاسخ می‌دهد؟

**8. Maximum and minimum** (#8, #9)
Default: check 1,000 to 2,000,000,000 IRR (configurable); handle `105`, `113`. Creating a session moves no money:
```bash
for A in 999 1000 1001 2000000001 4000000001; do
  curl -sS -i $GW/v1/request -H "$J" -d "{\"merchant\":\"$ZM\",\"amount\":$A,\"callbackUrl\":\"https://YOUR_DOMAIN/cb\"}"; echo; done
```
The test merchant may not enforce your gateway's cap; repeat with your own.

**9. Referer rules** (#27)
Default: exact registered domain, browser navigation from a page. Test at `https://gateway.zibal.ir/referer/check`.
> آیا شروع پرداخت از زیردامنهٔ سایت ثبت‌شده مجاز است؟ اپلیکیشن موبایل و بات چه `Referer` بفرستند؟

**10. Ids** (#20, #42, #41)
Default: safe-integer check; `refNumber` as string; unique `orderId`.
```bash
for i in 1 2; do curl -sS $GW/v1/request -H "$J" -d "{\"merchant\":\"$ZM\",\"amount\":10000,\"callbackUrl\":\"https://YOUR_DOMAIN/cb\",\"orderId\":\"probe-1\"}"; echo; done
```
> بیشینهٔ مقدار `trackId` و طول مجاز `orderId` چیست؟

**11. Callback signature and Push Transaction** (#18, #40)
Default: trust nothing; idempotent, session-free callback route.
> آیا callback امضا یا IP مشخصی دارد؟ سرویس Push Transaction پیش‌فرض فعال است؟ درخواست تکراری از مرورگر می‌آید یا سرور زیبال و با چه متدی؟

**12. Other single-source facts** (#15, #30, #31, #34–#36, #39; platform base URL, HTTPS-only, daily caps, fee wallet rules, refund limits and states, platform codes; report `merchantId`; `gateway.zibal.io`)
Default: handle the extra codes as written; host in Iran; do not depend on the report API, the `.io` host, or reversal being available; read refund rules as limits, not promises.
> `merchantId` در گزارش تراکنش‌ها همان `merchant` درگاه است؟ دامنهٔ `gateway.zibal.io` برای استفادهٔ پذیرنده پشتیبانی می‌شود؟

**13. Lazy window** (#24). Only if Lazy is ever used: treat it as 15 minutes.
> مهلت وریفای در روش Lazy دقیقاً ۱۵ دقیقه است یا ۲۰ دقیقه، و از چه لحظه‌ای محاسبه می‌شود؟

## 14. Sources

Access date for all: 2026-12-30.

| Id | URL | Title / publisher | Version or date | Grade |
|---|---|---|---|---|
| S1 | https://api.zibal.ir/static/helpdocs/ipg.json (shown at https://help.zibal.ir/ipg/) | Zibal IPG API, OpenAPI 3.1.1 / Zibal | 1.0.0, undated | A |
| S2 | https://api.zibal.ir/static/helpdocs/platform.json | مستندات پلتفرم جامع پرداختی زیبال / Zibal | 1.0.0, undated | A |
| S3 | https://help.zibal.ir/article/why-referrer-header-is-required/ | Referer header article / Zibal | 2026-08-09, changed 2026-10-31 | A |
| S4 | https://help.zibal.ir/article/referer-error-payment-gateway/ | Referer error article / Zibal | 2026-10-17, changed 2026-11-15 | A |
| S5 | https://help.zibal.ir/article/how-get-and-set-up-online-payment-gateway/ | Gateway setup / Zibal | changed 2026-10-17 | A |
| S6 | https://help.zibal.ir/article/what_is_invalid_ip/ | Invalid IP / Zibal | changed 2026-09-06 | A |
| S7 | https://help.zibal.ir/article/online-payment-guide/ | Online payment guide / Zibal | changed 2026-10-17 | A |
| S8 | https://help.zibal.ir/article/settlement-payment-gateway-transactions/ | Settlement / Zibal | changed 2026-10-17 | A |
| S9 | https://help.zibal.ir/article/web-service-activation/ | Web service activation / Zibal | undated | A |
| S10 | https://api.zibal.ir/static/helpdocs/apsp.json (read in part) | Zibal PolPay API / Zibal | 1.0.0, undated | A |
| S11 | https://help.zibal.ir/article/payment-fees-guide/ | Fee collection / Zibal | 2026-04-11, changed 2026-10-17 | A |
| S12 | https://github.com/zibalco/zibal-payment-skill (also https://help.zibal.ir/ai/zibal-payment-skill/) | Payment skill / Zibal | 55daebe, 2026-11-02 | B |
| S13 | https://registry.npmjs.org/zibal/-/zibal-2.0.0.tgz | `zibal` Node SDK / zibalco | 2.0.0, 2026-08-22 | B |
| S14 | https://github.com/zibalco/zibal-payment-gateway-for-woocommerce | WooCommerce plugin / Zibal | 2.1.0, 715673a, 2026-09-02 | B |
| S15 | https://github.com/zibalco/zibal-whmcs-9 | WHMCS module / Zibal | e5a0b63, 2026-12-16 | B |
| S16 | https://github.com/zibalco/gateway-php-sample | PHP sample / Zibal | cabeb22, 2020-06-30 | B |
| S17 | https://github.com/zibalco/zibal-gateway-csharp-sample | C# sample / Zibal | 9e2eafb, 2020-05-31 | B |
| S18 | https://github.com/shetabit/multipay (`src/Drivers/Zibal/Zibal.php`) | multipay / shetabit | 059df38, 2026-12-27 | C |
| S19 | https://github.com/alitnk/monopay (`packages/monopay/src/drivers/zibal/`) | monopay / alitnk | ba8881b, 2024-09-13 | C |
| S20 | https://github.com/amiranmanesh/payvand (`gateway/zibal/`) | payvand / amiranmanesh | 621c989, 2026-11-05 | C |
| S21 | https://static.crates.io/crates/zibal/zibal-0.1.0.crate | unofficial Rust client / F. Vahedi | 0.1.0 (docs as of December 2026) | C |
| R1 | https://developer.mozilla.org/en-US/docs/Web/HTTP/Reference/Headers/Referrer-Policy | Referrer-Policy / MDN | — | web standard reference |
| L1 | https://zibal.ir/blog/zibal-more-successful-transactions/ | blog / Zibal | 1400-08-17, changed 1404-09-05 | Lead |
| L2 | https://zibal.ir/blog/payment-transaction-tracking/ | blog / Zibal | — | Lead |
| L3 | https://zibal.ir/blog/zibal-reducing-fraud-and-phishing/ | blog / Zibal | 1400-08-09, changed 1404-09-05 | Lead |
| L4 | https://zibal.ir/blog/transaction-failed-error/ | blog / Zibal | — | Lead |
| L5 | https://zibal.ir/ipg/refund | refund product page / Zibal | — | Lead |
| L6 | https://github.com/SalamLang/Salam/pull/3108 | third-party pull request | — | Lead |

**Not opened or not used**

- `https://gateway.zibal.ir/referer/check`: named by S4, not opened.
- Old documentation at `pdocs.zibal.ir` and `docs.zibal.ir`: not opened. It may state a verify deadline; any such statement would be old.
- `https://help.zibal.ir/article/59`: redirected to the home page.
- Not read in full, so nothing rests on them: zibalco's Go sample, WooCommerce multiplexing plugin, Magento 2 module and banking skill; `mohammadv184/gopayment`.
- S15 and S19 were read; they show the same endpoints and IRR amounts.
