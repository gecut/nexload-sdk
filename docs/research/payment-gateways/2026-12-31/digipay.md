# Digipay integration report

**Scope and reading choices.** Product researched: Digipay UPG (Unified Payment Gateway) for online checkout on the merchant's own site: wallet (`11`), CPG credit (`5`), BNPL (`13`), CREDIT-CARD (`24`). Wallet is included because it uses the same API. In-store and marketplace sales are out. "Settle" is read as "the step that finalises a verified payment"; Digipay documents no separate settle call. The six consumer results are applied to verification as written; for refunds `cancelled` = refund completed, for delivery `paid` = report accepted. Refund and delivery results describe that operation; a failed delivery report never changes a paid payment.

**Legend.** `[S1, CONFIRMED]` = source id (section 15) and status. CONFIRMED = official document plus one agreeing source separate from it: third-party code, or the official plugin (same publisher, separately written running code). SINGLE-SOURCE = one official or provider-published source. UNVERIFIED = only third-party or lead. CONFLICT and NOT DOCUMENTED as named. CONSTRUCTED = example built by the researcher, not copied from a source. No Digipay API was called; all behaviour below comes from documents and code.

---

## 1. Verdict

**READY WITH LIMITS.** Access: **PUBLIC** (docs and official plugin are readable; live use needs a merchant account).

- Buildable now: login, create, redirect, callback, verify, delivery report, full and partial refund, refund inquiry.
- **Required change in the consumer:** there is no purchase-status call, and verify needs `trackingCode` and `type`, which arrive only in the callback. Persist both at callback time and give them to the background job. Without this, a lost verify response cannot be resolved by software.
- Not offered or not documented: eligibility check, amount limits, payment-page lifetime, delivery deadline, test-access procedure.
- A payment-method surcharge conflicts with Digipay's published price rule.

---

## 2. Flow

| # | Step | Who | Deadline |
|---|---|---|---|
| 1 | Get access token (cache it) | server | token lives `expires_in` s (sample 3599) `[S1, SINGLE-SOURCE]` |
| 2 | Create ticket `POST tickets/business?type=11`; store `providerId`, amount, `redirectUrl` | server | none documented |
| 3 | Redirect browser to `redirectUrl` | browser | page lifetime **not documented** `[S1,S2, NOT DOCUMENTED]` |
| 4 | Customer chooses wallet / credit / BNPL and pays on Digipay | customer | not documented |
| 5 | Browser returns to `callbackUrl` (POST on success; possibly empty GET on cancel) | browser | — |
| 6 | Check `providerId` and `amount`; **persist `trackingCode`, `type`**; then verify | server | **3 minutes after successful payment**, else auto-reverse `[S1,S3, CONFIRMED]` |
| 7 | Verify `POST purchases/verify?type=<callback type>`; record `paid` only if response amount matches | server | same 3 minutes |
| 8 | Delivery report `POST purchases/deliver?type=` (types 5 and 13 only), after goods are delivered | server | **not documented** `[S1, NOT DOCUMENTED]` |
| 9 | Refund, if needed: `POST refunds?type=`, then poll `GET refunds/{id}?type=` until status ≠ 2 | server | refund window and time-to-final **not documented** |

There is no eligibility step, no purchase inquiry, no settle step and no cancel call.

---

## 3. Environments and credentials

| Environment | Base URL | Status |
|---|---|---|
| Production | `https://api.mydigipay.com/digipay/api` | `[S1,S2,S3, CONFIRMED]` |
| Test (UAT) | `https://uat.mydigipay.info/digipay/api` | `[S2, SINGLE-SOURCE]` (official plugin code; also S4, S11, S12). The current docs list only production. |

- Allow outbound traffic to `api.mydigipay.com` and call it by host name, not IP (a CDN is used) `[S1, SINGLE-SOURCE]`.
- Test access procedure: **NOT DOCUMENTED**. Digipay's integration article tells sellers to test only with the method Digipay defines for them `[S8, SINGLE-SOURCE]`. The plugin hard-codes `liveApi = true`, so it never uses the test host `[S2]`.

| Credential | Format | Secret | Used in |
|---|---|---|---|
| `username` | string, format not documented | treat as secret | login body |
| `password` | string | yes | login body |
| `client_id` | string | treat as secret | `Authorization: Basic base64(client_id:client_secret)` |
| `client_secret` | string | yes | same header |

Status of the four credentials and how to get them (merchant panel or support): `[S1,S2,S6, CONFIRMED]`.

**Published test values:** none. The docs show only placeholders (`sampleUsername`).

**Merchant setup**
1. Register at `https://merchant.mydigipay.com/` (sign-up link on the docs page; the link was not opened) and complete the store registration and contract `[S1,S6]`.
2. Obtain the four credentials `[S1, S6]`.
3. Server IP, domain, callback URL registration, Referer check, Iran-only access: **NOT DOCUMENTED** (looked in S1, S2, S6, S8). Ask support before launch (section 14).

---

## 4. Operations

Common headers for every JSON call:

```
Authorization: Bearer <access_token>
Content-Type: application/json; charset=UTF-8
Agent: WEB
Digipay-Version: 2022-02-02
```

`Agent: WEB` and `Digipay-Version` (format `yyyy-MM-dd`; the docs say it is the implementation date, not one fixed value; the plugin sends `2022-02-02`) `[S1,S2,S3, CONFIRMED]`. The docs require the full header set for create, and at least `Authorization` and `Content-Type` for verify, deliver and refund `[S1]`.

### 4.1 Login

`POST {base}/oauth/token` · `[S1,S2,S3, CONFIRMED]`
Headers: `Authorization: Basic base64(client_id:client_secret)`.
Body encoding: **CONFLICT** — docs say `form-data` (multipart) `[S1]`; the official plugin sends `application/x-www-form-urlencoded` `[S2]`. Use multipart (documented). With `fetch`, pass a `FormData` body and do not set `Content-Type` yourself. A wrong choice fails visibly at login and moves no money.

| Request field | Type | Required | Value |
|---|---|---|---|
| `username` | string | yes | |
| `password` | string | yes | |
| `grant_type` | string | yes | `password` |

| Response field | Type | Note |
|---|---|---|
| `access_token` | string | |
| `refresh_token` | string | |
| `token_type` | string | `bearer` |
| `expires_in` | int, seconds | sample 3599; docs state access-token TTL 3600 s |
| `scope`, `jti` | string | present in the sample |

Success (copied from S1):

```
POST /digipay/api/oauth/token
Authorization: Basic aXV5cml3eTg4OmpoczY1ZGZn
(form) username=sampleUsername&password=samplePassword&grant_type=password

200
{"access_token":"eyJhbGciOiJSUzI1NiIsInR5cCI6Ikxxx","token_type":"bearer",
 "refresh_token":"eyJhbGciOiJSUzI1NiIsInR5cCI6xxxx","expires_in":3599,
 "scope":"USER WALLET_BUSINESS_INTEGRATION BUSINESS_API test Permission_Test",
 "jti":"RkuR_-p7mSP4VJzYrxZpRvGI5ww"}
```

Error — CONSTRUCTED. HTTP 401 for bad credentials is documented; the body is not. The plugin reads either `result.message` or `error` `[S2]`. Assumed field: `error` and its value.

```
401
{"error":"invalid_grant"}
```

Repeat behaviour: tokens may be reused until expiry `[S1]`. Whether a new login invalidates older tokens is not documented. Use single-flight login.
Deadline: none documented.

### 4.2 Refresh token

`POST {base}/oauth/token` · header and body encoding as 4.1 `[S1,S2, CONFIRMED]`.

| Request field | Type | Required | Value |
|---|---|---|---|
| `grant_type` | string | yes | `refresh_token` |
| `refresh_token` | string | yes | from login |

| Response field | Type | Note |
|---|---|---|
| `access_token` | string | replace the old one |
| `refresh_token` | string | replace if returned |
| `token_type`, `expires_in` | string, int | as 4.1 |

Request (copied from S1):

```
POST /digipay/api/oauth/token
Authorization: Basic aXV5cml3eTg4OmpoczY1ZGZn
(form) grant_type=refresh_token&refresh_token=YtMDc4ZC00MDQ0LTgxNmQtNzQ3NTYwOTU0Y2M3IiwiYX
```

Success — CONSTRUCTED from the docs' statement that the fields match login.

```
200
{"access_token":"eyJ-new","token_type":"bearer","refresh_token":"eyJ-new","expires_in":3599}
```

Error — CONSTRUCTED. HTTP 401 is documented; the body and the field `error` are assumed.

```
401
{"error":"invalid_grant"}
```

Repeat behaviour: whether a refresh token is single-use is not documented. Deadline: refresh-token lifetime not documented. On 401, log in again `[S1]`.

**Expired or invalid access token:** HTTP 401 `[S1,S2, CONFIRMED]`. Get a new token (refresh, or log in again) and repeat the failed call once. The official plugin logs in again and repeats once for every JSON call, refunds included `[S2, SINGLE-SOURCE]`.

### 4.3 Create ticket

`POST {base}/tickets/business?type=11` — `11` for every UPG product `[S1,S2,S3, CONFIRMED]`.

| Field | Type | Required | Rule | Status |
|---|---|---|---|---|
| `amount` | Long | yes | rials | `[S1,S2,S3, CONFIRMED]` |
| `cellNumber` | String | yes | `09xxxxxxxxx` | `[S1,S2, CONFIRMED]` |
| `providerId` | String | yes | unique per purchase, ≤ 100 chars | name `[S1,S2,S3, CONFIRMED]`; length `[S1, SINGLE-SOURCE]` |
| `callbackUrl` | String | yes | plugin adds a query string, so query strings work `[S2]` | `[S1,S2, CONFIRMED]` |
| `basketDetailsDto` | Object | depends on product (Credit, BNPL) | | `[S1, SINGLE-SOURCE]` |
| `basketDetailsDto.basketId` | String | | **≤ 30 chars** | `[S1, SINGLE-SOURCE]` |
| `basketDetailsDto.items[].productCode` | String | | | `[S1,S2, CONFIRMED]` |
| `…items[].brand` | String | | | `[S1,S2, CONFIRMED]` |
| `…items[].productType` | Number (integer) | | 1 durable, 2 consumable, 3 service, 4 consumable-durable | `[S1,S2, CONFIRMED]` |
| `…items[].count` | Integer | | | `[S1,S2, CONFIRMED]` |
| `…items[].sellerId`, `supplierId`, `categoryId` | | not in docs | plugin sends `1`, `1`, first category or `"0"` | `[S2, SINGLE-SOURCE]` |

| Response field | Type |
|---|---|
| `redirectUrl` | String |
| `ticket` | String |
| `result.status` | Integer (`0` = success) |
| `result.title`, `result.message`, `result.level` | String |

`redirectUrl` + `result.status == 0` `[S1,S2, CONFIRMED]`.

Success (copied from S1):

```
POST /digipay/api/tickets/business?type=11
{"cellNumber":"09190070450","amount":100000000,"providerId":"order-1106111147",
 "callbackUrl":"https://www.example.com/callback",
 "basketDetailsDto":{"basketId":"basket-1106111147",
   "items":[{"productCode":"SKU-1001","brand":"SampleBrand","productType":1,"count":1}]}}

200
{"result":{"title":"SUCCESS","status":0,"message":"عملیات با موفقیت انجام شد","level":"INFO"},
 "ticket":"v2:ab17ec383d654be3b009f9fc45202f80",
 "redirectUrl":"https://www.mydigipay.com/web-pay/tgs/v2:ab17ec383d654be3b009f9fc45202f80"}
```

Error — CONSTRUCTED from the documented code table. Assumed: HTTP 422, `level`, absence of other fields.

```
422
{"result":{"status":9031,"message":"اعطای تیکت برای کاربر مورد نظر امکان‌پذیر نمی‌باشد","level":"ERROR"}}
```

Repeat behaviour: reusing a `providerId` with different data may give `9008` / `6024` `[S1]`. Behaviour for identical data is not documented. Use a new `providerId` for every attempt.
Deadline: none documented.

### 4.4 Redirect

Send the browser to `redirectUrl` with a plain GET (302 or link) `[S1,S2]`. No form post is needed.

### 4.5 Verify

`POST {base}/purchases/verify?type={callback type}` with a JSON body `[S1,S2,S3, CONFIRMED]`.
Older integrations call `purchases/verify/{trackingCode}` (S11; S3 before 2026-12-18). Do not copy that form.

| Request field | Type | Required |
|---|---|---|
| `trackingCode` | String | yes (from callback) |
| `providerId` | String | yes (**the stored one**, never the callback's) |

| Response field | Type | Required |
|---|---|---|
| `trackingCode` | String | yes |
| `providerId` | String | yes |
| `amount` | Long, rials | yes `[S1,S3, CONFIRMED]` |
| `paymentGateway` | Integer: 3 wallet, 4 CPG, 10 BPG | yes `[S1, SINGLE-SOURCE]` |
| `result.status`, `result.message`, `result.level` | | yes |
| `result.title`, `fpCode`, `fpName`, `terminalId`, `rrn`, `maskedPan`, `pspCode`, `pspName`, `bankAccount`, `hashedPan` | String | no |
| `additionalInfo.{prepaymentAmount,cashAmount,creditAmount}` | Long | no (`prepaymentAmount` = prepayment + fee) |
| `additionalInfo.{instantFinalization,generateInvoice}` | Boolean | no (`instantFinalization`: whether the customer's contract is finalised) |
| `finalizeDate` | Long, epoch ms | no |
| `creditProviderInfo.{creditAmount,cashAmount}` | Long, nullable | no |

Request (copied from S1):

```
POST /digipay/api/purchases/verify?type=5
{"trackingCode":"10357963991735727353649","providerId":"order-1106111147"}
```

Success (S1 BNPL sample; the docs say it is a different transaction from the request above; nulls omitted):

```
200
{"result":{"status":0,"message":"عملیات با موفقیت انجام شد","level":"INFO"},
 "trackingCode":"15536625891786271915844","providerId":"17207",
 "rrn":"6577996331786271957790","amount":42207000,"paymentGateway":10,
 "fpCode":"7","fpName":"DIGIPAY",
 "additionalInfo":{"prepaymentAmount":0,"cashAmount":10551750,"creditAmount":31655250,
                   "instantFinalization":false,"generateInvoice":false},
 "finalizeDate":1786271957814}
```

Error — CONSTRUCTED. Assumed: HTTP 422, `level`.

```
422
{"result":{"status":9009,"message":"محدوده زمانی تایید تراکنش گذشته است","level":"ERROR"}}
```

Success test: HTTP 200 **and** `result.status == 0` `[S1,S2,S3, CONFIRMED]`.
Repeat behaviour: verifying an already verified purchase returns HTTP 200 with the earlier success data `[S1, SINGLE-SOURCE]`. How long this holds is not documented.
Deadline: 3 minutes from successful payment; afterwards the transaction is auto-reversed, money returns to the customer, and verify errors `[S1,S3, CONFIRMED]`.

### 4.6 Delivery report

`POST {base}/purchases/deliver?type={callback type}` `[S1,S2,S3, CONFIRMED]`. Mandatory for CREDIT (5) and BNPL (13) only `[S1,S2,S3, CONFIRMED]`. Send after the goods or service are delivered `[S1]`.

| Field | Type | Required | Status |
|---|---|---|---|
| `deliveryDate` | Long, **epoch milliseconds** | yes | `[S1,S2, CONFIRMED]` (S11 sends `YYYY-MM-DD`; do not copy) |
| `invoiceNumber` | String | yes | `[S1,S2, CONFIRMED]` |
| `trackingCode` | String | yes | `[S1,S2, CONFIRMED]` |
| `products` | String[] (Persian product name and model) | yes | `[S1,S2, CONFIRMED]` |

Response: `result.status`, `result.message`, `result.level`.

Success (copied from S1):

```
POST /digipay/api/purchases/deliver?type=5
{"deliveryDate":1592502763000,"invoiceNumber":"7471288365484",
 "trackingCode":"5239470511667728782510",
 "products":["گوشی موبایل مدل Galaxy A54","کاور سیلیکونی مدل SoftCase"]}

200
{"result":{"status":0,"message":"عملیات با موفقیت انجام شد","level":"INFO"}}
```

Error — CONSTRUCTED. Assumed: HTTP 422, `level`.

```
422
{"result":{"status":9012,"message":"وضعیت خرید برای این درخواست صحیح نمی‌باشد","level":"ERROR"}}
```

Repeat: HTTP 200, the new body is **not** applied; a report cannot be corrected `[S1, SINGLE-SOURCE]`.
Deadline: **NOT DOCUMENTED** (S1, S2, S6, S7, S8, S9, S10).

### 4.7 Refund

`POST {base}/refunds?type={refund type}` `[S1,S2,S3, CONFIRMED]`.

| Refund type | Use for purchase type |
|---|---|
| 0 | Debit (automatic return) |
| 11 | Wallet |
| 5 | Credit |
| 13 | BNPL |
| other (24) | agree with Digipay support first `[S1, SINGLE-SOURCE]` |

The numbers equal the callback types `[S1,S2, CONFIRMED]`. Do not use the ticket type or `paymentGateway`.

| Field | Type | Required | Note |
|---|---|---|---|
| `providerId` | String | yes | unique id of **this refund request** |
| `amount` | Long, rials | yes | the amount to return now (not the new total) |
| `saleTrackingCode` | String | yes | purchase `trackingCode` |
| `customerName` | String | no | |
| `description` | String | no | |
| `additionalInfo` | Object | depends on type | `additionalInfo.saleOrderId` for Debit |

Response: `trackingCode` (refund), `result.{title,status,message,level}`.

Success (copied from S1):

```
POST /digipay/api/refunds?type=5
{"providerId":"refund-1592502763000","amount":50000,"saleTrackingCode":"5239470511667728782510"}

200
{"result":{"title":"SUCCESS","status":0,"message":"عملیات با موفقیت انجام شد","level":"INFO"},
 "trackingCode":"571000000098"}
```

Error — CONSTRUCTED. Assumed: HTTP 422, `level`.

```
422
{"result":{"status":9022,"message":"مجموع مبلغ Refund از مبلغ خرید بیشتر است","level":"ERROR"}}
```

- HTTP 200 means **registered**, not refunded `[S1, SINGLE-SOURCE]`.
- Partial refunds: several allowed; their sum must not exceed the purchase `[S1,S3, CONFIRMED]`.
- Repeat: same `providerId` **and same fields** returns the same refund `trackingCode`, whatever its state. Same `providerId` with different data → `6024`, nothing new is created `[S1, SINGLE-SOURCE]`. A new attempt after a final failure needs a new `providerId`.
- While a refund is Pending, send no new refund request for it `[S1]`.
- Deadline (refund window): **NOT DOCUMENTED**.

### 4.8 Refund inquiry

`GET {base}/refunds/{inquiryId}?type={same type as the request}` `[S1, CONFLICT]`.
`inquiryId` = refund `trackingCode` **or** refund `providerId`; never `saleTrackingCode` `[S1]`.
CONFLICT: S4, S5, S11, S12 use `POST`. The current official page (`GET`) is newer than S5's reading of 2026-10-03. Use `GET`; the call is read-only, so a wrong method only errors.

| Response field | Type |
|---|---|
| `providerId`, `trackingCode` | String |
| `status` | 0 success, 1 failed, 2 pending `[S1,S11, CONFIRMED]` |
| `resultCode` | Integer, failure cause |
| `transferDate` | Long, epoch ms |
| `destinationType` | 0 masked PAN, 1 IBAN, 2 wallet, 3 credit |
| `destination` | String (PAN/IBAN) |
| `bankRefNumbers` | String[], may be empty/null |
| `additionalInfo` | `prepaymentAmount`, `cashAmount`, `creditAmount`, `creditCashAmount` (Long), `needProviderSettlement` (Boolean) |
| `result.{title,status,message,level}` | `result.status` is the outcome of the inquiry call, not of the refund |

Success (copied from S1):

```
GET /digipay/api/refunds/571000000098?type=5

200
{"result":{"title":"SUCCESS","status":0,"message":"عملیات با موفقیت انجام شد","level":"INFO"},
 "providerId":"refund-1592502763000","trackingCode":"571000000098",
 "status":0,"resultCode":0,"transferDate":1592502763000,"destinationType":3}
```

Error — CONSTRUCTED. Assumed: HTTP 422, `level`.

```
422
{"result":{"status":1121,"message":"تراکنش یافت نشد","level":"ERROR"}}
```

Repeat: read-only. Deadline / time to final: **NOT DOCUMENTED**.

### 4.9 Operations that do not exist, or must not be used

| Operation | State |
|---|---|
| Eligibility | **NOT DOCUMENTED** (S1, S2, searches) |
| Purchase status / inquiry | **NOT DOCUMENTED** (S1, S2; S11 states there is none) |
| Settle / capture | **NOT DOCUMENTED**; verify is the last step before delivery |
| Cancel an unverified payment | none; do not verify and it auto-reverses `[S1]` |
| `POST /reverse` (manual reversal) | **CONFLICT**. Absent from the current docs. Implemented by S3, S4, S11, S12 and described by S5 (window 25 minutes, IPG/DPG only per S5, S12). Body field name also differs (`trackingCode` in S3/S11, `purchaseTrackingCode` in S4/S12). **Do not use it.** Use refund. |

---

## 5. Callback

Route must accept **both** cross-site `POST` and `GET`, be exempt from CSRF checks, and answer on the exact URL registered (a 301/302 turns a POST into an empty GET).

- Success: `POST` with data `[S1,S2, CONFIRMED]`. The plugin reads PHP `$_POST`, so the body is form-encoded `[S2, SINGLE-SOURCE]`. The docs show JSON-like representations and tell merchants to check the real format; accept urlencoded, multipart and JSON.
- Cancel: may be a `GET` with no body `[S1, SINGLE-SOURCE]`.
- Failure (credit/BNPL): `result=FAILURE` with fields `[S1, SINGLE-SOURCE]`.

| Field | Type | Success | Failure | Cancel | Note |
|---|---|---|---|---|---|
| `result` | `SUCCESS` / `FAILURE` | yes (may be absent for wallet, see below) | `FAILURE` | may be absent | |
| `trackingCode` | String (23 digits in samples; keep as string) | yes | yes | may be absent | needed for verify |
| `providerId` | String | yes | yes | may be absent | identifies the payment |
| `amount` | Long, rials | yes | yes | may be absent | |
| `type` | Integer 11/5/13/24 | yes | yes | may be absent | needed for verify, deliver, refund |
| `isCredit` | Boolean | credit/BNPL | true | | |
| `creditProvider` | e.g. `DIGIPAY`, `PARSIAN_BANK` | credit/BNPL | | | |
| `repaymentOption` | 0 single, 1 multi | may be absent | | | |
| `rrn` | String, nullable | some methods | | | |
| `psp` | Integer, nullable | some methods | | | |

Field names `trackingCode`, `providerId`, `amount`, `result`, `type`: `[S1,S2, CONFIRMED]`. Type codes 11/5/13/24: `[S1,S2, CONFIRMED]`. The plugin also knows `0` (IPG) and falls back to `0` when `type` is missing `[S2, SINGLE-SOURCE]`.

The wallet data sample has neither `result` nor `type`, although the docs say that sample is not a complete HTTP body `[S1]`.

**Rules**
- `trackingCode` present and `result` not `FAILURE`: validate and verify; verify is the authority.
- `type` missing: verify with `type=0`, as the official plugin does `[S2, SINGLE-SOURCE]`; on any error keep the attempt `retryable` and alert. Test one wallet payment before launch.
- `result=FAILURE` sets `failed` only if no verify has been sent for this attempt; after that, ignore it.
- Never overwrite a stored `trackingCode` with a different one. Keep each and verify each: a forged POST to the attempt URL can carry a false code.

**Signature:** none documented `[S1,S2, NOT DOCUMENTED]`. **Nothing in the callback is trustworthy before verify.** Identify the payment by the URL path (`<attemptId>`), then require `providerId` to equal the stored one.

Samples (copied from S1):

```
BNPL success:
{"result":"SUCCESS","creditProvider":"DIGIPAY","isCredit":true,"repaymentOption":0,
 "amount":8383200,"providerId":"27c10aca-f672-4d06-9222-8e3f87308d9c",
 "trackingCode":"14212206401785573880949","type":13}

Credit failure:
{"amount":233000000,"providerId":"6a774a16d086c3db89c4e5c8",
 "trackingCode":"10663656201786202661350","type":5,"isCredit":true,"result":"FAILURE"}
```

---

## 6. Code map

### 6.1 Body codes (`result.status`, normally with HTTP 422)

Messages and meanings are from S1. The result columns are this report's adapter policy.
`failed*` = use `failed` only if no earlier verify for this attempt ended with an unknown outcome (timeout, HTTP 5xx, unreadable body, `9011` or another non-final code); otherwise `retryable` and flag for manual check.

| Code | Original message | Meaning | Create | Verify | Deliver | Refund POST | Refund inquiry |
|---|---|---|---|---|---|---|---|
| 0 | عملیات با موفقیت انجام شد | success | pending | paid / already-verified | paid | pending | read `status` |
| 1054 | اطلاعات ورودی اشتباه می‌باشد | bad input | failed | retryable | failed | failed | retryable |
| 1103 | فیچر یافت نشد | feature not found (FAQ: store disabled `[S6]`) | failed | retryable | retryable | retryable | retryable |
| 1121 | تراکنش یافت نشد | not found (refund: sale; inquiry: refund) | retryable | retryable | retryable | failed | retryable; safe to POST again with the same `providerId` |
| 6024 | تراکنش تکراری است | duplicate id, different data | failed | retryable | retryable | retryable + manual check (note below) | retryable |
| 6312 | عودت برای این نوع درخواست غیرفعال است | refund disabled for this type | retryable | retryable | retryable | failed | retryable |
| 6313 | عودت شکست خورده و تلاش خودکار مجدد ممکن نیست | refund failed; check cause, then new request | retryable | retryable | retryable | failed | retryable |
| 9000 | اطلاعات خرید یافت نشد | purchase data not found | retryable | retryable | retryable | retryable | retryable |
| 9001 | توکن پرداخت معتبر نمی‌باشد | invalid payment token | retryable | retryable | retryable | retryable | retryable |
| 9003 | خرید مورد نظر منقضی شده است | purchase expired | failed | failed* | retryable | retryable | retryable |
| 9004 | خرید مورد نظر در حال انجام است | in progress | retryable | pending | retryable | retryable | retryable |
| 9005 | خرید قابل پرداخت نمی‌باشد | not payable | failed | failed* | retryable | retryable | retryable |
| 9006 | خطا در برقراری ارتباط با درگاه پرداخت | gateway communication error | retryable | retryable | retryable | retryable | retryable |
| 9007 | خرید با موفقیت انجام نشده است | purchase did not succeed | retryable | failed* | retryable | retryable | retryable |
| 9008 | این خرید با داده‌های متفاوتی قبلاً ثبت شده است | registered earlier with other data | failed | retryable | retryable | retryable | retryable |
| 9009 | محدوده زمانی تایید تراکنش گذشته است | verify window passed | retryable | failed* | retryable | retryable | retryable |
| 9010 | تایید خرید ناموفق بود | verify failed | retryable | failed* | retryable | retryable | retryable |
| 9011 | نتیجه تایید خرید نامشخص است | verify outcome unknown `[S1,S2, CONFIRMED]` | retryable | **retryable** | retryable | retryable | retryable |
| 9012 | وضعیت خرید برای این درخواست صحیح نمی‌باشد | wrong state for this request | retryable | retryable | retryable | retryable | retryable |
| 9022 | مجموع مبلغ Refund از مبلغ خرید بیشتر است | refunds exceed purchase | retryable | retryable | retryable | failed | retryable |
| 9030 | ورود شماره همراه برای کاربران ثبت‌نام‌شده الزامی است | mobile required | failed | retryable | retryable | retryable | retryable |
| 9031 | اعطای تیکت برای کاربر مورد نظر امکان‌پذیر نمی‌باشد | no ticket for this user | failed | retryable | retryable | retryable | retryable |
| 9035 | Refund برای این خرید مجاز نیست (refund table: عملیات مجاز نیست) | refund/operation not allowed, e.g. other merchant | retryable | retryable | retryable | failed | retryable |
| 9036 | کاربر مقصد توسط پذیرنده احراز نشده است | destination user not verified | retryable | retryable | retryable | failed | retryable |
| 10205 | مبلغ خارج از محدوده مجاز این نوع عودت است | amount outside refund-type limits | retryable | retryable | retryable | failed | retryable |
| any other | — | unknown | retryable | retryable | retryable | retryable (then inquire) | retryable |

Refund POST `6024`: an earlier request already holds this `providerId` with other data `[S1]`. Inquiry shows that older request and returns no total `amount` field, so never report the new request as refunded from it.

### 6.2 Transport and HTTP

| Condition | Login | Create | Verify | Deliver | Refund POST | Inquiry |
|---|---|---|---|---|---|---|
| 200, status 0 | ok | pending | paid after amount check | paid | pending | read `status` |
| 200, status ≠ 0 or missing | retryable | by table | by table | by table | by table | by table |
| 400 (malformed) | create → failed; other ops → retryable + alert | failed | retryable + alert | failed | retryable + alert | retryable |
| 401 | credentials wrong: create → failed; other ops → retryable | relogin, repeat once | relogin, repeat once | relogin, repeat once | relogin, repeat once | relogin, repeat once |
| 403 | retryable + alert | failed | retryable + alert | retryable | retryable | retryable |
| 404 | retryable | retryable | retryable | retryable | retryable | retryable |
| 422 without readable code | retryable | failed | retryable | retryable | retryable | retryable |
| 500 / 502 / 503 / 504 | retryable | retryable | retryable | retryable | retryable → inquire | retryable |
| Timeout / network error | retryable | retryable (new `providerId` next time) | **retryable** | retryable | retryable → inquire | retryable |
| Unreadable body | retryable | retryable | retryable | retryable | retryable → inquire | retryable |

HTTP meanings 200/400/401/403/404/422/500 are documented `[S1, SINGLE-SOURCE]`.

### 6.3 Refund inquiry `status` (only when `result.status == 0`)

| `status` | Meaning | Result |
|---|---|---|
| 0 | refunded | cancelled |
| 1 | failed; check `resultCode`. Documented cause: fix, then new `providerId`. Undocumented cause: ask support first | failed |
| 2 | not final; only inquire again | pending |
| other | — | retryable |

---

## 7. Money

| Operation | Field | Unit |
|---|---|---|
| Create | `amount` | IRR `[S1,S2,S3, CONFIRMED]` |
| Callback | `amount` | IRR |
| Verify response | `amount`, `additionalInfo.*Amount` | IRR |
| Refund | `amount` | IRR |
| Refund inquiry | `additionalInfo.*Amount` | IRR |

- IRT input: multiply by 10 before sending (the plugin does the same `[S2]`). Send integers.
- **Minimum / maximum transaction amounts: NOT DOCUMENTED** (S1, S2, S6, searches). Digipay's marketing pages quote per-user credit ceilings only, not API limits `[S14]`. Code `10205` shows that some refund types have amount limits, values unpublished `[S1]`. The plugin hides its "4 instalments" badge below 50,000 IRR; that is a display rule, not an API minimum `[S2]`.
- **Proof of paid amount:** verify returns HTTP 200, `result.status == 0`, `providerId` equal to the stored one, and `amount` exactly equal to the stored IRR amount `[S1,S3, CONFIRMED]`. Compare `amount`, not `cashAmount` or `creditAmount`.

---

## 8. Scenarios

| # | Scenario | What Digipay does | Adapter action → result |
|---|---|---|---|
| 1 | Success, callback, verify ok | POST with `SUCCESS`, `trackingCode`, `type`; verify 200/0 | check `providerId`, `amount` → persist → verify → compare → **paid**; queue delivery for type 5/13 |
| 2 | Customer cancels / credit refused | `FAILURE` POST, or empty GET `[S1]`. Which one for a refusal is not documented | never verify. `FAILURE` → **failed**. Empty GET → **pending**; the job fails it later |
| 3 | Paid, callback never arrives | Auto-reverse after 3 min `[S1,S3, CONFIRMED]`; no way to look it up | job: **pending**, then **failed** after the give-up time (section 11). Safe because money returns |
| 4 | Verify times out after Digipay processed it | Repeat verify returns the earlier success `[S1, SINGLE-SOURCE]` | retry verify in the same request; else **retryable**; job re-verifies with the persisted data. **Never failed** on a later error; flag for manual check |
| 5 | Callback twice / concurrent verifies | second verify → 200 success; overlapping calls not documented | lock per attempt. Record already paid → **already-verified** without calling. `9004`/`9011` → pending/retryable |
| 6 | Forged callback / another payment's identifiers | mismatched pair: answer not documented | path `attemptId` + `providerId` check; verify with stored `providerId`; check response `providerId` and `amount`. Anything else → **retryable**/pending, never paid. A forged `FAILURE` is honoured only before any verify was sent (section 5); then it only loses a sale, because the unverified real payment auto-reverses |
| 7 | Different or missing amount | — | callback amount differs: do not verify, do not persist the code → **pending** (auto-reverses). Amount absent: verify and check the response. **Verify succeeded with another amount:** money is captured → **retryable**, alert, refund manually |
| 8 | Verify ok, "settle" fails | no settle call exists | payment is **paid**. A failed delivery report is retried; it does not change the payment |
| 9 | Job asks while customer is still on the page | nothing to ask | no API call → **pending** |
| 10 | Job asks after the deadline | verify after window errors (`9009` expected) | no persisted callback → **failed**. Persisted, verify never sent → verify; a `failed*` code → **failed**, timeout/5xx/unreadable → **retryable**. Persisted with an earlier unknown outcome → verify; only status 0 is decisive, else **retryable** + manual |
| 11 | Token expires between calls | HTTP 401 | refresh or log in, repeat once. Verify and delivery are idempotent; refunds keep the same `providerId` |
| 12 | Surcharge / discount; items do not add up | cart has no price fields, so nothing is checked | send final `amount`. But a price difference breaks Digipay's rule (section 9) |
| 13 | Full cancel: before verify / after verify / after delivery | no cancel call | before: do not verify → auto-reverse. After verify: full refund (**acceptance before delivery is not documented**). After delivery: full refund |
| 14 | Partial, second partial, then full | several refunds allowed `[S1,S3, CONFIRMED]` | three requests, three `providerId`s, amounts = differences; the last = remaining total. Start the next only after the previous is final |
| 15 | Refund times out and runs again | same id + same fields → same refund `[S1, SINGLE-SOURCE]` | inquire by `providerId` first. `1121` → POST the identical stored request |
| 16 | Refund still pending after 15 min | status 2; duration unknown | keep **pending**; keep inquiring on a longer schedule; never a new `providerId`; never report as refunded |
| 17 | Delivery report missing / late / twice | consequence and deadline not documented; twice → 200, no change `[S1]` | retry until accepted; alert after 24 h. Send correct data the first time |

---

## 9. Credit and cart

**Eligibility:** no call exists `[NOT DOCUMENTED]`. Do not block method listing on a remote check. Judging the customer happens on Digipay's page. Show the method when the order has a mobile number and the currency converts to IRR; add your own min/max only if your contract states them.

**What the customer must be shown:** nothing documented. The plugin optionally shows a 4-instalment badge on product pages `[S2]`.

**Customer data:** `cellNumber` only, `09xxxxxxxxx`. National code is not sent. What happens if the payer's Digipay account uses another number is not documented. The documented errors about the mobile or the user are `9030` and `9031`.

**Instalment plans:** BNPL offers one-payment (end of period) and four-payment models `[S1]`; marketing also mentions other counts `[S14]`. The customer chooses on Digipay's page. No request field selects a plan `[NOT DOCUMENTED]`. The callback may return `repaymentOption` 0/1 `[S1, SINGLE-SOURCE]`.

**Cart rules**
- Documented item fields: `productCode`, `brand`, `productType`, `count`. **No unit price, title, discount, shipping or tax.** No arithmetic ties items to `amount`, and no rounding rule exists.
- Whether the cart is required depends on the product and service terms `[S1, SINGLE-SOURCE]`. Send it always, as the plugin does.
- Fields the consumer lacks, with the official plugin's neutral values `[S2, SINGLE-SOURCE]`: `brand: ""`, `productType: 1`, plus `sellerId: 1`, `supplierId: 1`, `categoryId: "0"`. Make `productType` a shop-level setting so services are not declared durable goods.
- `productCode` = item id. `count` = quantity (integer).
- `basketId` ≤ 30: a UUID is 36 (32 without dashes). Use the id if it fits, else the first 30 characters of its base64url SHA-256.

**Surcharge / discount:** Digipay's legal article requires equal price, shipping and after-sales terms for cash and credit sales `[S7, SINGLE-SOURCE]`; its wording: «در فروش نقدی و اعتباری باید یکسان باشد». A 5 % instalment surcharge breaks this. Configure **0 %** for Digipay, or get written permission.

### Worked example — CONSTRUCTED

Assumed: the three undocumented item fields are accepted; ids and mobile are invented. `basketId` is derived from `providerId` by the rule above.

| Item | Qty | Unit price (IRR) | Line |
|---|---|---|---|
| 101 | 2 | 1,000,000 | 2,000,000 |
| 202 | 1 | 500,000 | 500,000 |
| Items total | | | 2,500,000 |
| Surcharge 5 % | | | 125,000 |
| **Amount** | | | **2,625,000** |

```
POST /digipay/api/tickets/business?type=11
{"amount":2625000,"cellNumber":"09120000000",
 "providerId":"7f9c2a4e-1b3d-4c55-9a10-2f6b8d0e4a11",
 "callbackUrl":"https://merchant.example/payment/callback/7f9c2a4e-1b3d-4c55-9a10-2f6b8d0e4a11",
 "basketDetailsDto":{"basketId":"bkxkrZERjTsvVohLNImoY1AVH0ACtL","items":[
  {"productCode":"101","brand":"","productType":1,"count":2,"sellerId":1,"supplierId":1,"categoryId":"0"},
  {"productCode":"202","brand":"","productType":1,"count":1,"sellerId":1,"supplierId":1,"categoryId":"0"}]}}
```

Verify must return `amount: 2625000`. Returning one unit of item 101 gives a new total of 1,575,000, so refund **1,050,000**. A later full cancel refunds **1,575,000**. Sum: 2,625,000. With the compliant 0 % surcharge the figures are 2,500,000, then 1,000,000 and 1,500,000.

---

## 10. After payment

| Action | Allowed state | Deadline | Identifier | Safe to repeat | Effect on instalments |
|---|---|---|---|---|---|
| Settle | no such call | — | — | — | — |
| Leave unverified (cancel) | before verify | auto after 3 min | — | yes | money returns to customer `[S1]` |
| Delivery report | verified, goods delivered; type 5/13 | not documented | `trackingCode` | yes, no change `[S1, SINGLE-SOURCE]` | not documented |
| Full refund | verified purchase | not documented | refund `providerId` + `saleTrackingCode` | yes, identical request only `[S1, SINGLE-SOURCE]` | not documented |
| Partial change | same | not documented | same, one id per change | same | not documented |

- **Partial change** takes the **refunded amount**, not the new total, and no cart `[S1,S3, CONFIRMED]`.
- Refunds are **delayed**: registered first, then polled `[S1]`.
- The original payment decides where the money goes; the request has no destination field `[S1]`.
- The inquiry response splits a refund into prepayment, cash and credit shares `[S1]`; how instalments are recalculated is not documented.
- Merchants must not hand any of a customer's allocated credit back as cash `[S7, SINGLE-SOURCE]`. Return money only through this refund call for credit purchases.
- Whether settlement to the merchant waits for the delivery report: **UNVERIFIED** (a lead, L1, says it does). Settlement timing and fees follow the contract `[S6,S9]`.
- Keep your own proof of delivery; Digipay's terms require it `[S10, SINGLE-SOURCE]`.

---

## 11. Adapter recommendations

The timings here are engineering choices, not Digipay values.

**HTTP:** 10 s timeout per call. Cache the token until `expires_in − 60` s; single-flight refresh.

**Verify inside the callback request:** on timeout, 5xx, unreadable body or `9011`, retry up to 3 times, 5 s apart (the plugin also waits 5 s `[S2]`), total under 60 s. Its retry only runs if `9011` arrives with HTTP 200, because it throws on any other status; retry on 422 too.

**Background job**

| Case | Behaviour |
|---|---|
| No validated callback stored | no API call; `pending` until 60 min after creation, then `failed` |
| Callback stored, verify never sent | verify at once |
| Verify sent, no final answer (timeout, 5xx, unreadable body, `pending` or `retryable`) | every 1 min for 5 min, every 15 min to 24 h, then manual review. Never auto-fail |
| Refund pending | inquire at 1, 3, 7, 15 min, then hourly to 72 h, then manual |

Once an attempt is `failed`, the callback handler must not verify it (the payment then auto-reverses). Make the job's move to `failed` and the handler's `verifyAttemptedAt` write mutually exclusive (one conditional database update), so a payment cannot be failed while it is being verified.

**Store at creation:** `attemptId`, `providerId` (= attempt id), amount (IRR), `ticket`, `redirectUrl`, created time, cart sent.
**Store from callback, before verify:** `trackingCode`, `type`, `result`, `amount`, `isCredit`, `creditProvider`, `repaymentOption`, `rrn`, `psp`, `verifyAttemptedAt`. If this write fails, do not verify (the payment auto-reverses).
**Store from verify:** `amount`, `paymentGateway`, `fpName`, `additionalInfo`, `rrn`, `finalizeDate`.
**Store per refund, before sending:** `providerId`, `amount`, `saleTrackingCode`, `type`, every optional field. Resend byte-identical values. Suggested id: `<attemptId>-r-<newTotalIRR>` (full refund: `-r-0`); add `-2` only after a confirmed final failure. Keep the running refunded total.

**Redact in logs:** `Authorization`, `client_secret`, `password`, `username`, `access_token`, `refresh_token`, `cellNumber`, `maskedPan`, `hashedPan`, `bankAccount`, `destination`, `bankRefNumbers`, `customerName`, `ticket`, `redirectUrl`.

**Types:** keep `trackingCode` and `providerId` as strings; `trackingCode` exceeds JavaScript's safe integer range.

**Do not copy from the official plugin** `[S2]`: random refund `providerId` (`order___rand(1,1000)`), delivery report sent right after verify, no amount check on the verify response.

---

## 12. Problems for the consumer

| Consumer assumption | Failing case | Fix |
|---|---|---|
| Job needs only creation data | Verify succeeds at Digipay, response lost: job has no `trackingCode`; customer may hold a loan, merchant shows unpaid | persist callback data and pass it to the job; daily check of the merchant panel `[S6]` |
| Job can learn a payment's state | No status call: it cannot prove anything about a payment without a callback | rely on the 3-minute auto-reverse and a give-up time |
| `already-verified` comes from the provider | A repeated verify looks like the first success | derive it from your own record |
| Refund finishes within 5 tries / 15 min | Refund stays Pending longer | separate long-running poller |
| Partial refund gives new total | Digipay needs the amount to return; a rerun after success would compute 0 | persist each refund request and the running total |
| Refund and delivery need no payment data | Both need `trackingCode` and `type` | store them |
| Surcharge or discount per method | Breaks the equal-price rule `[S7]` | 0 % for Digipay |
| Mobile is optional | `cellNumber` is required at create | hide the method, or collect the mobile |
| Items have no brand / type | cart declares them | neutral values (section 9) |
| Ids are any string | `basketId` ≤ 30, `providerId` ≤ 100 | derive as above |
| Callback is one shape | POST or empty GET; no signature | accept both; trust only verify |
| Eligibility within 5 s | no call exists | list the method without it |

---

## 13. Critical facts

Evidence column: verbatim tokens from the source; prose is paraphrased, with at most one short sentence quoted per source. "§" = section number on the S1 page.

| # | Fact | Status | Evidence | Sources |
|---|---|---|---|---|
| F1 | Production base URL | CONFIRMED | `https://api.mydigipay.com/digipay/api` (§5) | S1,S2,S3 |
| F2 | Test host | SINGLE-SOURCE | `https://uat.mydigipay.info` (DPGateway.php l.48) | S2 |
| F3 | Test access procedure | NOT DOCUMENTED | «بدون هماهنگی، تراکنش واقعی را به‌عنوان تراکنش آزمایشی انجام ندهید» is all that is said | S8 |
| F4 | Login call | CONFIRMED | `oauth/token`, `grant_type=password`, `Basic` (§6) | S1,S2,S3 |
| F5 | Login body encoding | CONFLICT | `--form` vs `application/x-www-form-urlencoded` | S1,S2 |
| F6 | Token lifetime | SINGLE-SOURCE | `expires_in` 3599 (§6-1) | S1 |
| F7 | Refresh grant | CONFIRMED | `grant_type=refresh_token` (§6-2) | S1,S2 |
| F8 | Expired token → 401 | CONFIRMED | `401`; plugin `$responseCode == 401` | S1,S2 |
| F9 | Create call, type 11 | CONFIRMED | `tickets/business?type=11` | S1,S2,S3 |
| F10 | Headers | CONFIRMED | `Agent: WEB`, `Digipay-Version` | S1,S2,S3 |
| F11 | Create fields | CONFIRMED | `amount`, `cellNumber`, `providerId`, `callbackUrl` | S1,S2 |
| F12 | `providerId` ≤ 100 | SINGLE-SOURCE | 100 (table 6) | S1 |
| F13 | `basketId` ≤ 30 | SINGLE-SOURCE | 30 (table 7) | S1 |
| F14 | Cart item fields | CONFIRMED | `productCode`, `brand`, `productType`, `count` | S1,S2 |
| F15 | When cart is required | SINGLE-SOURCE | `Credit`, `BNPL` (§7-3) | S1 |
| F16 | Neutral cart values | SINGLE-SOURCE | `'brand' => ''`, `'productType' => 1` | S2 |
| F17 | Unit is IRR | CONFIRMED | `IRR` conversion in plugin; docs table 6 | S1,S2,S3 |
| F18 | Amount limits | NOT DOCUMENTED | — | — |
| F19 | Create success | CONFIRMED | `redirectUrl`, `status` 0 | S1,S2 |
| F20 | Page lifetime | NOT DOCUMENTED | — | — |
| F21 | Success callback is POST | CONFIRMED | `$_POST['trackingCode']` | S1,S2 |
| F22 | Cancel may be empty GET | SINGLE-SOURCE | `GET` (§8) | S1 |
| F23 | Callback fields | CONFIRMED | `result`, `amount`, `trackingCode`, `type` | S1,S2 |
| F24 | Callback signature | NOT DOCUMENTED | — | — |
| F25 | Type codes 11/5/13/24 | CONFIRMED | table 12; plugin option list | S1,S2 |
| F26 | Verify call and body | CONFIRMED | `purchases/verify?type=` | S1,S2,S3 |
| F27 | Verify `type` = callback type | CONFIRMED | `['type' => $digipayTicketType]` | S1,S2,S3 |
| F28 | 3-minute window, auto-reverse | CONFIRMED | «اگر Verify تا ۳ دقیقه پس از پرداخت موفق انجام نشود»; S3 comment says 3 minutes | S1,S3 |
| F29 | Auto-reverse releases loan and down payment per product | NOT DOCUMENTED | general statement only (§9) | S1 |
| F30 | Repeat verify is idempotent | SINGLE-SOURCE | `Idempotent`, `HTTP 200` (§9) | S1 |
| F31 | Verify returns `amount` | CONFIRMED | `$body['amount']` | S1,S3 |
| F32 | Success = 200 + status 0 | CONFIRMED | `getStatusCode() !== 200` | S1,S2,S3 |
| F33 | 9011 is unknown | CONFIRMED | `if ($status == 9011)` | S1,S2 |
| F34 | `paymentGateway` 3/4/10 | SINGLE-SOURCE | table 16 | S1 |
| F35 | Purchase status call | NOT DOCUMENTED | S11: `Digipay has no purchase inquiry` | S11 |
| F36 | Settle call | NOT DOCUMENTED | absent from §4 flow | S1 |
| F37 | Delivery call and fields | CONFIRMED | `purchases/deliver?type=` | S1,S2,S3 |
| F38 | `deliveryDate` epoch ms | CONFIRMED | `round(microtime(true) * 1000)` | S1,S2 |
| F39 | Delivery for 5 and 13 only | CONFIRMED | `['5', '13']` | S1,S2,S3 |
| F40 | Delivery deadline | NOT DOCUMENTED | — | — |
| F41 | Settlement waits for delivery | UNVERIFIED | blog claim | L1 |
| F42 | Repeat delivery: 200, no change | SINGLE-SOURCE | `HTTP 200` (§10) | S1 |
| F43 | Refund call and fields | CONFIRMED | `refunds?type=`, `saleTrackingCode` | S1,S2,S3 |
| F44 | Refund types 0/11/5/13 | CONFIRMED | §11 table; plugin option list | S1,S2 |
| F45 | Refund type for 24 | SINGLE-SOURCE | ask support (§11) | S1 |
| F46 | Partial refunds, sum ≤ purchase | CONFIRMED | `Partial Refund`; `supportsPartialRefunds` | S1,S3 |
| F47 | Refund 200 = registered only | SINGLE-SOURCE | `Pending` (§11) | S1 |
| F48 | Refund repeat by `providerId` | SINGLE-SOURCE | `6024` (§11) | S1 |
| F49 | Inquiry method | CONFLICT | `GET` vs `'post'` | S1; S4,S5,S11,S12 |
| F50 | Refund status 0/1/2 | CONFIRMED | `case "2"` = pending | S1,S11 |
| F51 | Refund window, time to final | NOT DOCUMENTED | — | — |
| F52 | Refund before delivery | NOT DOCUMENTED | — | — |
| F53 | Refund effect on instalments | NOT DOCUMENTED | — | — |
| F54 | No cash back from credit | SINGLE-SOURCE | no part of allocated credit is returned as cash | S7 |
| F55 | Manual reverse | CONFLICT | absent in S1; `/reverse` in code | S1; S3,S4,S5,S11,S12 |
| F56 | Eligibility call | NOT DOCUMENTED | — | — |
| F57 | Equal cash and credit price | SINGLE-SOURCE | quoted in section 9 | S7 |
| F58 | IP / domain / Referer registration | NOT DOCUMENTED | — | — |
| F59 | Call by host name, whitelist | SINGLE-SOURCE | `FQDN` (§5) | S1 |
| F60 | Credentials from panel/support | CONFIRMED | `client_id`, `client_secret` | S1,S2,S6 |
| F61 | Plan selection by request | NOT DOCUMENTED | — | — |
| F62 | Repeating create with identical data | NOT DOCUMENTED | only the different-data case has a code (`9008`) | S1 |
| F63 | HTTP codes, body result codes and meanings | SINGLE-SOURCE (`9011` confirmed, F33) | tables in §13 | S1 |
| F64 | Success callback body is form-encoded | SINGLE-SOURCE | `$_POST` | S2 |
| F65 | Failure sends `result=FAILURE` | SINGLE-SOURCE | `FAILURE` (§8) | S1 |
| F66 | Purchase type `0` = IPG | SINGLE-SOURCE | `value="0"` … `IPG` | S2 |

---

## 14. Open items

Run commands yourself; they were not run. Prefer the test host. On production they move real money.

```bash
export DP_BASE=https://uat.mydigipay.info/digipay/api   # prod: https://api.mydigipay.com/digipay/api
export DP_CLIENT_ID=... DP_CLIENT_SECRET=... DP_USERNAME=... DP_PASSWORD=...

curl -sS -i -X POST "$DP_BASE/oauth/token" -u "$DP_CLIENT_ID:$DP_CLIENT_SECRET" \
  --form-string "username=$DP_USERNAME" --form-string "password=$DP_PASSWORD" \
  --form-string "grant_type=password"
export TOKEN=...   # access_token from the answer

dp() { curl -sS -i -H "Authorization: Bearer $TOKEN" -H 'Agent: WEB' \
  -H 'Digipay-Version: 2022-02-02' -H 'Content-Type: application/json; charset=UTF-8' "$@"; }

# create
dp -X POST "$DP_BASE/tickets/business?type=11" -d '{"amount":<IRR>,"cellNumber":"<09...>",
 "providerId":"<unique>","callbackUrl":"<https url>","basketDetailsDto":{"basketId":"<=30>",
 "items":[{"productCode":"1","brand":"","productType":1,"count":1}]}}'
```

Ordered by possible harm.

| # | Item | Safe default | How to settle |
|---|---|---|---|
| 1 | F29 auto-reverse frees loan and down payment | reconcile panel daily | Pay by BNPL, do not verify, check the buyer's account after 10 min. Question Q1 |
| 2 | F30 repeat verify, and for how long | after an unanswered verify never auto-fail | **V** below, twice, 1 h apart. Q2 |
| 3 | F48 refund repeat safety | inquire before re-POST | **R** below, twice; then once with another `amount` (expect `6024`) |
| 4 | F35 status call | persist callback data | Q3 |
| 5 | Verify after window; mismatched pair (scenario 6) | check response `providerId` and `amount` | **V** after 5 min; **V** with another purchase's `providerId` |
| 6 | F52 refund before delivery | on refusal stop and ask support; never report a false delivery | **R** on an undelivered BNPL purchase. Q4 |
| 7 | F40, F41 delivery deadline and settlement hold | send on delivery day | Q5 |
| 8 | F53, F51 instalments, refund time | tell customers no fixed time | **I** below; Q6 |
| 9 | F45 refund type for 24 | manual refund | Q7 |
| 10 | F57 surcharge | 0 % | Q8 |
| 11 | F20 page lifetime | 60 min give-up | create, open `redirectUrl` after 10, 30, 60 min. Q9 |
| 12 | F18, F61 limits and plans | handle create errors | create with tiny and huge `amount`. Q9 |
| 13 | F58 registrations | fixed egress IP, one domain | Q10 |
| 14 | F2, F3 test access | do not test with customers' money | Q11 |
| 15 | F49 inquiry method | GET | **I** with `-X POST` and without |
| 16 | F55 manual reverse | do not use | Q12 |
| 17 | F5, F6 login encoding, lifetime | multipart; trust `expires_in` | login command above; repeat with `--data-urlencode` |
| 18 | F12, F13, F15, F16 field limits and cart rules | respect limits; send plugin values | create with a 31-char `basketId`; create without `brand`/extra fields |
| 19 | F63 code meanings | unknown or odd code → `retryable`, never `failed` | provoke errors in test; Q13 |
| 20 | F47 refund 200 is only registration | treat as `pending` until inquiry says 0 | **R**, then **I** |
| 21 | F42 repeated delivery | send correct data once | deliver twice with different `products`. Q5 |
| 22 | F62 create repeated | new `providerId` per attempt | run create twice with the same body |
| 23 | F22 cancel as empty GET; F24 no signature | empty return → `pending`; trust only verify | cancel on the payment page and log method and body. Q14 |
| 24 | F56 eligibility call | list the method without a remote check | Q15 |
| 25 | F36 settle call | verify is final | Q16 |
| 26 | F34, F54, F59 | never decide on `paymentGateway`; refund only by API; call by host name | observe in test; Q16 |
| 27 | F64 callback encoding, F65 failure value | accept urlencoded, multipart and JSON; anything but a validated success is not verified when it says `FAILURE` | log one success and one refusal. Q14 |
| 28 | F66 type `0`; wallet callback possibly without `type` | verify and refund with the `type` received; no delivery report for `0` | pay by wallet and by bank card inside Digipay; read both callbacks. Q17 |

```bash
# V (verify)
dp -X POST "$DP_BASE/purchases/verify?type=<type>" -d '{"trackingCode":"<tc>","providerId":"<pid>"}'
# R (refund)
dp -X POST "$DP_BASE/refunds?type=<type>" -d '{"providerId":"<refund-id>","amount":<IRR>,"saleTrackingCode":"<tc>"}'
# I (refund inquiry)
dp "$DP_BASE/refunds/<refund-id>?type=<type>"
```

**Questions for Digipay support (ready to send, Persian)**

- **Q1.** اگر خرید BNPL یا اعتباری در مهلت ۳ دقیقه Verify نشود، اعتبار تخصیصی و پیش‌پرداخت مشتری به‌طور کامل و خودکار برمی‌گردد؟ در چه مدت؟
- **Q2.** فراخوانی مجدد Verify تا چه زمانی داده‌های موفق قبلی را برمی‌گرداند؟
- **Q3.** آیا سرویسی برای استعلام وضعیت خرید با providerId (بدون Callback) وجود دارد؟
- **Q4.** آیا Refund خرید اعتباری/BNPL پیش از ثبت Delivery مجاز است؟
- **Q5.** مهلت ثبت Delivery چقدر است؟ آیا تسویه با پذیرنده تا ثبت آن متوقف می‌ماند و پس از مهلت چه اتفاقی می‌افتد؟
- **Q6.** حداکثر زمان نهایی شدن Refund و مهلت مجاز ثبت آن چقدر است؟ Refund جزئی چه اثری بر اقساط و پیش‌پرداخت دارد؟
- **Q7.** برای خرید با type=24 (CREDIT-CARD) مقدار type در Refund چیست؟
- **Q8.** آیا افزودن کارمزد یا تخفیف مخصوص روش پرداخت دیجی‌پی مجاز است؟
- **Q9.** حداقل و حداکثر مبلغ هر روش، مدت اعتبار redirectUrl و امکان تعیین تعداد اقساط در درخواست تیکت چیست؟
- **Q10.** آیا ثبت IP سرور، دامنه یا آدرس callback لازم است؟ آیا دسترسی API فقط از IP ایران ممکن است؟
- **Q11.** دسترسی محیط تست (uat) و کاربر/مشتری آزمایشی را چطور دریافت کنیم؟ آیا فایل OpenAPI/Swagger ارائه می‌دهید؟
- **Q12.** آیا سرویس `/reverse` هنوز پشتیبانی می‌شود؟ برای کدام روش‌ها و با چه مهلتی؟
- **Q13.** کدام کدهای خطای Verify قطعی هستند (مبلغ برمی‌گردد) و کدام‌ها باید دوباره تلاش شوند؟
- **Q14.** آیا Callback امضا یا روشی برای اعتبارسنجی مبدأ دارد؟ در انصراف و رد اعتبار دقیقاً چه متد و فیلدهایی ارسال می‌شود؟
- **Q15.** آیا سرویسی برای بررسی امکان خرید اعتباری مشتری پیش از ایجاد تیکت وجود دارد؟
- **Q16.** آیا پس از Verify (و Delivery) مرحله‌ی تسویه‌ی جداگانه‌ای لازم است؟ مقدار `paymentGateway` چه کاربردی برای پذیرنده دارد؟
- **Q17.** آیا پرداخت با کارت بانکی در UPG با type=0 در Callback برمی‌گردد؟ آیا در پرداخت کیف پول، فیلد type همیشه ارسال می‌شود؟

(S13, a third-party test double, mentions a Digipay swagger; no official copy was found.)

**Not opened or left out:** `https://merchant.mydigipay.com/`; `https://docs.mydigipay.com/upg.html` (older official documentation host: access refused or unreachable, so not read and not used); any live API call; the merchant panel and contract; non-PHP files of the plugin; S10 was read only for merchant-related paragraphs; Digipay's insurance and vehicle APIs linked from S1.

---

## 15. Sources

All accessed 2026-12-30.

| Id | Title / publisher | Version, commit, date | Grade | URL |
|---|---|---|---|---|
| S1 | مستندات پلتفرم پذیرندگان دیجی‌پی (UPG) / Digipay | no version or date shown | A | https://www.mydigipay.com/developers/docs/upg/ |
| S2 | WooCommerce gateway plugin / Digipay | 1.7.2; archive modified 2026-10-19 | B | https://www.mydigipay.com/api/website/proxy/get-file/public/2026/10/wp-digipay-V1.7.2.zip |
| S3 | shetabit/multipay, `src/Drivers/Digipay` | `059df38`, 2026-12-27 | C | https://github.com/shetabit/multipay |
| S4 | ebrahimsalahi/digipay-php | `183810a`, 2026-06-21 | C | https://github.com/ebrahimsalahi/digipay-php |
| S5 | digipay-nodejs-sdk (npm, author rezamadani) | 1.0.4, 2026-10-05; says it read S1 on 2026-10-03 | C | https://registry.npmjs.org/digipay-nodejs-sdk/-/digipay-nodejs-sdk-1.0.4.tgz |
| S6 | Business academy FAQ / Digipay | undated | A (non-technical) | https://www.mydigipay.com/academy/faq/ |
| S7 | Five legal points of cooperating with Digipay / Digipay | 2025-08-04, modified 2025-09-09 | A (non-technical) | https://www.mydigipay.com/academy/%D9%85%D9%87%D9%85%D8%AA%D8%B1%DB%8C%D9%86-%D9%86%DA%A9%D8%A7%D8%AA-%D8%AD%D9%82%D9%88%D9%82%DB%8C-%D9%87%D9%85%DA%A9%D8%A7%D8%B1%DB%8C-%D8%AF%DB%8C%D8%AC%DB%8C%D9%BE%DB%8C-%D8%A8/ |
| S8 | UPG integration article / Digipay | 2025-09-29 | A (non-technical) | https://www.mydigipay.com/academy/digipay-upg-integration/ |
| S9 | Gateway registration article / Digipay | undated | A (non-technical) | https://www.mydigipay.com/academy/registration-digipay-payment-gateway/ |
| S10 | Terms of use of Digipay services | undated | A (legal) | https://www.mydigipay.com/rules/ |
| S11 | amiranmanesh/payvand, `gateway/digipay` | `621c989`, 2026-11-05 | C | https://github.com/amiranmanesh/payvand |
| S12 | eamirgh/digipay-laravel | `2e8b4c7`, 2026-10-31 | C | https://github.com/eamirgh/digipay-laravel |
| S13 | 47vigen/fakeGateway (test double) | `565bfe6`, 2026-12-26 | C | https://github.com/47vigen/fakeGateway |
| S14 | Business academy education feed (marketing) / Digipay | feed | A (non-technical) | https://www.mydigipay.com/academy/category/education/feed/ |
| L1 | Instalment payment for online stores / Shopiran blog | 1405-07-28 | Lead | https://shopiran.app/blog/installment-payment-online-store |
