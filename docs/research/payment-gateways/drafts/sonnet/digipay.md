# Digipay gateway reference

- Slug: `digipay` · Kind: BNPL (unified gateway "UPG": wallet, credit and BNPL under one flow)
- Researched: 2026-12-12 · Primary docs: https://www.mydigipay.com/developers/docs/upg/ (the same content is mirrored at https://docs.mydigipay.com/upg.html, which returns HTTP 403 to automated fetches) · API version: header `Digipay-Version: 2022-02-02` (doc: "fixed value, not unique"); no semantic API version is published

Source labels: `[src: ...]` is the official Digipay merchant doc fetched 2026-12-12 (Persian, section numbers refer to it). `[secondary: ...]` is a third-party integration. Where the two disagree the reference trusts the official doc, because it is the provider's own text and is the newest.

## 1. Summary

1. Login: `POST /oauth/token` (Basic client auth + username/password) gives a bearer token valid about 1 hour. [src: https://www.mydigipay.com/developers/docs/upg/ §6]
2. Create ticket: `POST /tickets/business?type=11` with amount (IRR), mobile, `providerId`, `callbackUrl`, and a basket for credit/BNPL. Redirect the customer to `redirectUrl`. [src: §7]
3. Callback (usually POST, GET with empty body on cancel). Store `trackingCode`, `providerId`, `type`. The callback proves nothing. [src: §8]
4. Verify: `POST /purchases/verify?type={callback type}` within 3 minutes, else Auto Reverse. Then, for credit (5) and BNPL (13) only, call Delivery (`/purchases/deliver`) after goods are delivered. [src: §9, §10]
5. Wire unit is IRR (rial). Biggest gotcha: the `type` query value changes per step. The ticket always uses `type=11`, but verify, deliver and refund use the purchase type reported by the callback (11 wallet, 5 credit, 13 BNPL, 24 credit-card, 0 debit refund). Using the ticket type for everything breaks credit and BNPL. [src: §8]

## 2. Environments

- Production base URL: `https://api.mydigipay.com/digipay/api`. Relative paths are appended; do not repeat `/digipay/api`. [src: §5]
- Use the FQDN (CDN in front); never call by IP. The merchant firewall must whitelist `api.mydigipay.com`. [src: §5]
- Sandbox: not documented in the official doc (searched: https://www.mydigipay.com/developers/docs/upg/ full text for sandbox, staging, test; the only hit is OAuth `scope` text containing "test"). The doc says all scenarios "must be tested before publishing to production" but gives no test environment, test merchant or test credentials. [src: §4]
- Unofficial lead: a community Laravel package defaults a staging base URL to `https://uat.mydigipay.info/digipay/api`. [secondary: https://raw.githubusercontent.com/eamirgh/digipay-laravel/master/config/digipay.php] Unverified, access is presumably granted by Digipay support only. Treat as open question.
- Credentials are issued by Digipay support or the merchant panel. [src: §6]

## 3. Credentials

All four are issued per merchant by Digipay support or the panel. [src: §6]

| Name | Format | Secret | Used for |
|---|---|---|---|
| `clientId` | string | no (treat as sensitive) | Basic auth user for `oauth/token` |
| `clientSecret` | string | yes | Basic auth password for `oauth/token` |
| `username` | string | yes (treat as credential) | OAuth password grant |
| `password` | string | yes | OAuth password grant |

Not credentials but adapter config: `baseUrl` (default production URL above). Doc example values: client id `iuyriwy88`, secret `jhs65dfg`, username `sampleUserName`; these are illustrative only. [src: §6]

## 4. Authentication

- Every business call sends `Authorization: Bearer <access_token>`. [src: §6.1]
- Token endpoint: `POST {base}/oauth/token`, body `form-data` (the official curl and .NET examples use multipart `--form`; the Java example sends urlencoded, so both are evidently accepted). Header `Authorization: Basic base64(client_id:client_secret)`. [src: §6]
- Login fields: `username`, `password`, `grant_type=password`. [src: §6 table 1]
- Success HTTP 200: `access_token`, `refresh_token`, `token_type` ("bearer"), `expires_in` (int seconds, example 3599), plus `scope`, `jti` in the sample. Invalid credentials: HTTP 401. [src: §6 table 2]
- Access token TTL default 3600 s (about `expires_in`). [src: §6.1]
- Refresh: same URL and Basic header, fields `grant_type=refresh_token`, `refresh_token=<value>`. Response has the same shape as login; replace both tokens. If refresh returns 401, log in again. [src: §6.2]
- Any business call with an expired or invalid token returns HTTP 401. [src: §6.1]
- Adapter note: cache the token per credentials set, refresh before `expires_in`, and on 401 re-login once and retry. Refresh-token lifetime: not documented (searched: official doc §6).

## 5. Money

- Wire unit: IRR (rial). "All amounts in this document are rial." [src: §7.3]
- `amount` is `Long` (integer). Refund `amount` is Long rial. [src: §7.3, §11.3]
- Minimum and maximum amount: not documented (searched: official doc all sections). Refund-specific range error exists: code 10205 "amount outside allowed range for this refund type". [src: §13]
- Merchant-side fee on top of the amount: not documented (searched: official doc). For BNPL the customer's repayment fee is handled inside Digipay (see section 9: `additionalInfo.prepaymentAmount` = prepayment + feeCharge). [src: §9 table 17]
- Adapter: `unit: "IRR"`; convert IRT values times 10 in the adapter. Hold the verified `amount` against the attempt's payable amount.

## 6. Operations

All paths relative to `https://api.mydigipay.com/digipay/api`. Common headers for ticket creation: `Authorization: Bearer ...`, `Content-Type: application/json; charset=UTF-8`, `Agent: WEB`, `Digipay-Version: 2022-02-02`. Verify/deliver/refund need at least `Authorization` and `Content-Type`. [src: §7.2, §9.3]

### 6.1 Eligibility (BNPL)

Not documented (searched: official doc full text for eligibility, credit check, "اعتبار", inquiry of customer limit). There is no pre-check endpoint. Eligibility is only discovered at ticket creation (error 9030 = mobile required for registered users, 9031 = ticket cannot be granted for this user) or by the customer in Digipay's hosted page. [src: §13 table 30] The adapter should declare no `eligibility` capability, or implement it as a best-effort ticket probe (not recommended: creates tickets).

### 6.2 Login / refresh

See section 4.

### 6.3 Create ticket (request)

- `POST /tickets/business?type=11`, `application/json`. `type=11` is "ticket type, for all UPG features". [src: §7, table 4]
- Request fields [src: §7.3 table 6, §7.3.1 tables 7-9]:

| Name | Type | Required | Constraints / meaning |
|---|---|---|---|
| `amount` | Long | yes | rial |
| `cellNumber` | String | yes | customer mobile, must be `09xxxxxxxxx` with leading zero |
| `providerId` | String | yes | merchant unique id for this purchase, max 100 chars |
| `callbackUrl` | String | yes | merchant callback |
| `basketDetailsDto` | Object | "depends on payment method and service conditions" | for Credit and BNPL; do not assume uniform requirement |
| `basketDetailsDto.basketId` | String | with basket | unique per basket, max 30 chars |
| `basketDetailsDto.items[]` | Array | with basket | item list |
| `items[].productCode` | String | | product code |
| `items[].brand` | String | | brand id |
| `items[].productType` | Number | | integer, no fraction: 1 durable, 2 consumable, 3 service, 4 consumable-durable |
| `items[].count` | Integer | | quantity |

- Extra fields `preferredGateway` and `splitDetailsList` are sent by a community driver but absent from the current official doc. [secondary: https://raw.githubusercontent.com/shetabit/multipay/master/src/Drivers/Digipay/Digipay.php] Do not use.
- Success response HTTP 200 [src: §7.4, §7.6.1]:

| Field | Type | Meaning |
|---|---|---|
| `ticket` | String | ticket id, e.g. `v2:ab17...` |
| `redirectUrl` | String | where to send the customer |
| `result.title` | String | e.g. "SUCCESS" |
| `result.status` | Integer | 0 = success |
| `result.message` | String | Persian message |
| `result.level` | String | e.g. "INFO" |

- Example request (official) [src: §7.5.1]:

```http
POST /digipay/api/tickets/business?type=11
Agent: WEB
Digipay-Version: 2022-02-02
Authorization: Bearer <token>
Content-Type: application/json

{"cellNumber":"09190070450","amount":100000000,"providerId":"order-1106111147","callbackUrl":"https://www.example.com/callback","basketDetailsDto":{"basketId":"basket-1106111147","items":[{"productCode":"SKU-1001","brand":"SampleBrand","productType":1,"count":1}]}}
```

Response:

```json
{"result":{"title":"SUCCESS","status":0,"message":"عملیات با موفقیت انجام شد","level":"INFO"},"ticket":"v2:ab17ec383d654be3b009f9fc45202f80","redirectUrl":"https://www.mydigipay.com/web-pay/tgs/v2:ab17ec383d654be3b009f9fc45202f80"}
```

- Errors: HTTP 422 with `result.status` from section 8 (e.g. 9030, 9031), HTTP 401/400/403/500 per table 29. [src: §13]
- Idempotency of calling twice with the same `providerId`: not documented for tickets (searched: official doc §7). Error 9008 "this purchase was registered earlier with different data" suggests same data may be accepted and different data rejected; unconfirmed. [src: §13 table 30]
- Deadline: ticket/redirect expiry not documented; error 9003 "purchase expired" exists. [src: §13]
- Adapter mapping: `authority = ticket`, `redirectUrl = redirectUrl`. Redirect is a plain browser GET to the URL. [secondary: https://raw.githubusercontent.com/shetabit/multipay/master/src/Drivers/Digipay/Digipay.php]

### 6.4 Redirect

Send the customer to `redirectUrl` (GET). No extra parameters documented. [src: §7.6.1: "after a successful response the user must be redirected to redirectUrl"]

### 6.5 Callback

See section 7.

### 6.6 Verify (also the settle step for the adapter)

- `POST /purchases/verify?type={type}`, JSON body. `type` must equal the callback `type`. [src: §9, §9.2]
- Request fields [src: §9.1 table 13]:

| Name | Type | Required | Meaning |
|---|---|---|---|
| `trackingCode` | String | yes | purchase tracking code from callback |
| `providerId` | String | yes | the id sent at ticket creation |

- Before verify, compare callback `amount` and `providerId` with the stored order. [src: §9 warning, §8]
- Response fields [src: §9.4 table 15; additionalInfo table 17]:

| Field | Type | Req | Meaning |
|---|---|---|---|
| `trackingCode` | String | yes | purchase tracking code |
| `providerId` | String | yes | merchant id |
| `amount` | Long | yes | rial |
| `paymentGateway` | Integer | yes | 3 wallet, 4 CPG/credit, 10 BPG/BNPL (distinct from `type`) |
| `result.status` / `.message` / `.level` | Int/String/String | yes | 0 = ok |
| `result.title` | String | no | |
| `fpCode`, `fpName` | String | no | credit provider code/name (e.g. "7"/"DIGIPAY", "23"/"PARSIAN_BANK") |
| `additionalInfo` | Object | no | credit/BNPL detail |
| `additionalInfo.prepaymentAmount` | Long | | prepayment + feeCharge |
| `additionalInfo.cashAmount` | Long | | cash part |
| `additionalInfo.creditAmount` | Long | | credit part |
| `additionalInfo.instantFinalization` | Boolean | | whether the user's contract is already finalized |
| `additionalInfo.generateInvoice` | Boolean | | invoice generation |
| `terminalId`, `rrn`, `maskedPan`, `pspCode`, `pspName`, `bankAccount`, `hashedPan` | String | no | bank/PSP detail, nullable |
| `finalizeDate` | Long | no | epoch ms |
| `creditProviderInfo.creditAmount`, `.cashAmount` | Long | no | nullable |

- Example request [src: §9.5]: `POST /purchases/verify?type=5` body `{"trackingCode":"10357963991735727353649","providerId":"order-1106111147"}`. BNPL response example [src: §9.6]: `{"result":{"status":0,"message":"عملیات با موفقیت انجام شد","level":"INFO"},"trackingCode":"15536625891786271915844","providerId":"17207","rrn":"6577996331786271957790","amount":42207000,"paymentGateway":10,"fpCode":"7","fpName":"DIGIPAY","additionalInfo":{"prepaymentAmount":0,"cashAmount":10551750,"creditAmount":31655250,"instantFinalization":false,"generateInvoice":false},"finalizeDate":1786271957814}`.
- Idempotency: repeat verify for an already verified purchase returns HTTP 200 with the earlier success data. [src: §9]
- Deadline: verify within 3 minutes of a successful payment or Auto Reverse refunds the customer; verify after that fails. Error 9009 = "verification time window passed". [src: §9, §13]
- Verify path divergence: the community driver puts `trackingCode` in the URL path (`/purchases/verify/{trackingCode}?type=`) and sends no body. [secondary: https://raw.githubusercontent.com/shetabit/multipay/master/src/Drivers/Digipay/Digipay.php] The official doc has body fields and no path segment. Trust the official doc.
- Adapter outcome: HTTP 200 and `result.status=0` and `amount` equals payable: `paid` (a repeat call is `already-verified` semantics but the response is identical, so treat as `paid`). For credit/BNPL the adapter's `verify` must chain Delivery per contract (see 6.7 and section 9).

### 6.7 Settle / confirm: Delivery (BNPL and Credit only)

- `POST /purchases/deliver?type={type}`, JSON. Mandatory only for CREDIT (5) and BNPL (13). Pass `type` dynamically from the callback. Done after verify and after goods/services are delivered. [src: §10]
- Request fields [src: §10.3 table 19]:

| Name | Type | Required | Meaning |
|---|---|---|---|
| `deliveryDate` | Long | yes | delivery time, epoch milliseconds |
| `invoiceNumber` | String | yes | delivery invoice number |
| `trackingCode` | String | yes | purchase tracking code |
| `products` | List<String> | yes | delivered products (send Persian product name and model) |

- Response: `result.status`, `result.message`, `result.level` (success `status 0`). [src: §10.4, §10.6]
- Example request [src: §10.5]: `POST /purchases/deliver?type=5` body `{"deliveryDate":1592502763000,"invoiceNumber":"7471288365484","trackingCode":"5239470511667728782510","products":["گوشی موبایل مدل Galaxy A54","کاور سیلیکونی مدل SoftCase"]}`.
- Idempotency: repeating delivery for an already delivered purchase returns HTTP 200 and new body data is NOT applied; the service cannot edit earlier delivery info. [src: §10]
- Date format: official is epoch ms (Long). The community driver validates `Y-m-d` instead, which contradicts the official doc. [secondary: https://raw.githubusercontent.com/shetabit/multipay/master/src/Drivers/Digipay/Digipay.php] Trust official.
- Deadline for delivery: not documented (searched: official doc §10).

### 6.8 Inquiry (purchase)

Not documented for purchases (searched: official doc full table of contents and sections 7-13; only refund inquiry exists). A lost callback is recovered only by calling Verify again (idempotent, but fails after the 3 minute Auto Reverse window). [src: §9] Adapter: no `inquiry` capability for purchase; reconciler should use `verify` per the spec fallback (but see Gotchas on the 3-minute window).

### 6.9 Cancel / reverse (purchase)

The current official doc has no reverse/cancel service. Only Auto Reverse exists (automatic, 3 minutes without verify). [src: §9] A community driver and Laravel package still call `POST /reverse?type=` with `{trackingCode, providerId}`; the Laravel package says manual reversal works "IPG/DPG only, within 25 min". [secondary: https://raw.githubusercontent.com/shetabit/multipay/master/src/Drivers/Digipay/Digipay.php] [secondary: https://raw.githubusercontent.com/eamirgh/digipay-laravel/master/README.md] Not in the official doc, so not safe for BNPL. For a verified BNPL/credit purchase the only documented unwind is refund (6.10). Adapter `cancel` for BNPL = full refund.

### 6.10 Refund (also covers partial)

- `POST /refunds?type={refund type}`, JSON. Refund `type`: 0 debit (automatic refund), 11 wallet, 5 credit, 13 BNPL. Do not substitute the UPG ticket type or `paymentGateway`. Other methods need agreement with Digipay support. `type=11` for refund means wallet purchase specifically; take the real type from the callback. [src: §11, §8]
- Request fields [src: §11.3 table 22]:

| Name | Type | Required | Meaning |
|---|---|---|---|
| `providerId` | String | yes | unique id of this refund request |
| `amount` | Long | yes | rial |
| `saleTrackingCode` | String | yes | `trackingCode` of the original purchase |
| `customerName` | String | no | report label |
| `description` | String | no | report text |
| `additionalInfo` | Object | type-dependent | |
| `additionalInfo.saleOrderId` | String | type-dependent | merchant id linking refunds of one debit purchase |

- Response fields [src: §11.4 table 23]: `trackingCode` (refund tracking code), `result.title`, `result.status`, `result.message`, `result.level`.
- Example [src: §11.5, §11.6]: `POST /refunds?type=5` body `{"providerId":"refund-1592502763000","amount":50000,"saleTrackingCode":"5239470511667728782510"}` returns `{"result":{"title":"SUCCESS","status":0,"message":"...","level":"INFO"},"trackingCode":"571000000098"}`.
- HTTP 200 means only "request registered", not refunded. Do not resend while pending; poll the refund inquiry. [src: §11]
- Partial refunds supported across several requests; sum must not exceed purchase amount (error 9022). [src: §11]
- Idempotency: same `providerId` + same fields returns the earlier `trackingCode` whether the earlier refund succeeded, failed or is pending. Same `providerId` with different data: error 6024, nothing new registered, Inquiry on that id returns the old request. A retry after a final failure needs a new `providerId`. [src: §11.3]
- Unknown error or connection loss on registration: treat as unknown, inquire after a few minutes, do not send a new request with a new id. [src: §12 decision rules]

### 6.11 Refund inquiry

- `GET /refunds/{inquiryId}?type={refund type}`; `inquiryId` = refund `trackingCode` or the refund `providerId` (not the sale tracking code). `type` must equal the one used at refund creation. Only `Authorization` header. [src: §12]
- Response fields [src: §12.3 tables 26-28]:

| Field | Type | Meaning |
|---|---|---|
| `providerId` | String | your refund id |
| `trackingCode` | String | refund tracking code |
| `status` | Integer | 0 Success, 1 Failed, 2 Pending |
| `resultCode` | Integer | failure reason code when failed |
| `transferDate` | Long | epoch ms |
| `destinationType` | Integer | 0 masked PAN, 1 IBAN, 2 wallet, 3 credit |
| `destination` | String | filled for IBAN or PAN |
| `bankRefNumbers` | String[] | IBAN only, best effort, may be empty |
| `additionalInfo` | Object | credit/BNPL: `prepaymentAmount` (prepayment + refund fee), `cashAmount`, `creditAmount`, `creditCashAmount` (settlement with credit provider), `needProviderSettlement` (if true the credit share is in `creditCashAmount` and `creditAmount` is 0) |
| `result.title/status/message/level` | | call result |

- Decision rules [src: §12]: read `status` only when `result.status == 0`. `result.status == 1121` means refund not found; may be re-attempted after fixing the cause. Any other inquiry error: discard that result and re-inquire after a few minutes. `status=2`: only repeat inquiry. `status=1`: for a documented `resultCode` fix cause then register a new refund with a new `providerId`; for undocumented reasons contact support first.

### 6.12 Update (partial basket change)

Not documented (searched: official doc, all sections). Only partial refund exists (6.10). Adapter `update` for BNPL = partial refund of the removed amount.

## 7. Callback

- Delivered to `callbackUrl` from the ticket. Success path is usually POST; cancel path may be a GET with an empty body. The doc says to inspect the real request method and format. [src: §8]
- Body format (JSON in the doc samples; "the merchant must check the real return method and request format"). Form vs JSON encoding: not documented precisely (searched: §8). The adapter's `parseCallback` should accept JSON and urlencoded and also tolerate an empty GET. [src: §8]
- Parameters [src: §8 table 11]:

| Name | Type | Meaning |
|---|---|---|
| `amount` | Long | rial, present with payment info |
| `providerId` | String | id from ticket |
| `trackingCode` | String | purchase tracking code; used for verify, delivery and as refund `saleTrackingCode` |
| `result` | String | `SUCCESS` or `FAILURE` for credit responses; may be missing on empty return |
| `type` | Integer | purchase type (table below); NOT the ticket type |
| `isCredit` | Boolean | true for credit responses |
| `creditProvider` | String | e.g. `DIGIPAY`, `PARSIAN_BANK` |
| `repaymentOption` | Integer | 0 single-step, 1 multi-step; may be absent |
| `rrn` | String | reference number; nullable |
| `psp` | Integer | PSP code; null or absent |

- Purchase `type` values: WALLET 11, CREDIT 5, BNPL 13, CREDIT-CARD 24. [src: §8 table 12]
- Success vs cancel: `result=FAILURE` is a failure for credit and BNPL. Cancel on the selection or continue page: payment info may be missing; do not treat a mere browser return as paid; GET with empty body must be handled using the stored order state. A successful callback carries identifiers; after matching to the order, call Verify immediately. [src: §8 table]
- Wallet success sample has only `trackingCode`, `rrn`, `psp`, `providerId`, `amount` (no `result`, no `type` in the sample), so the adapter must infer wallet by absence of `type`/`isCredit`, or default. Not documented (searched: §8) which `type` wallet callbacks carry; the doc only says to store `type` and states wallet is 11. [src: §8]
- Trust only after server verify: everything. Compare `amount` and `providerId` with the stored attempt before verify; keep IDs as strings (large numbers lose precision in JS). [src: §8]
- Authenticity: no signature or HMAC documented (searched: §8). Verify is the only trust anchor.
- Adapter `parseCallback`: `authority` is not in the callback. The callback has `providerId` (merchant id) and `trackingCode`, not the ticket id. Map attempt via the `attemptId` in the callback URL path (`PAYMENT_CALLBACK_URL/<attemptId>`) and use `providerId = attemptId` (or a stored id). `outcomeHint`: `result=FAILURE` or missing `trackingCode` -> failed/cancelled; otherwise `paid-candidate`.

## 8. Status and error codes

HTTP codes [src: §13.1 table 29]:

| HTTP | Meaning | Adapter outcome |
|---|---|---|
| 200 | processed/registered (check `result.status`; for refund it means registered only) | depends on body |
| 400 | malformed request | failed |
| 401 | auth failed or token invalid/expired | retryable (re-login once) |
| 403 | no access to service/resource | failed |
| 404 | resource not found at gateway layer (business errors usually 422) | failed |
| 422 | business error; see `result.status` | per body code |
| 500 | internal server error | retryable |

Body `result.status` codes [src: §13.2 table 30]. Persian text as in the doc; outcome is the reference's mapping, not documented by Digipay.

| Code | Meaning (English) | Persian (doc) | Adapter outcome |
|---|---|---|---|
| 0 | Success | عملیات با موفقیت انجام شد | paid (verify) / ok |
| 1054 | Invalid input | اطلاعات ورودی اشتباه می‌باشد | failed |
| 1103 | Feature not found | فیچر یافت نشد | failed |
| 1121 | Transaction not found (refund: reference purchase; inquiry: refund itself) | تراکنش یافت نشد | failed |
| 6024 | Duplicate transaction (e.g. refund with same providerId, different data) | تراکنش تکراری است | failed (then inquire the old request) |
| 9000 | Purchase info not found | اطلاعات خرید یافت نشد | failed |
| 9001 | Payment token invalid | توکن پرداخت معتبر نمی‌باشد | failed |
| 9003 | Purchase expired | خرید مورد نظر منقضی شده است | failed |
| 9004 | Purchase in progress | خرید مورد نظر در حال انجام است | pending |
| 9005 | Purchase not payable | خرید قابل پرداخت نمی‌باشد | failed |
| 9006 | Error talking to payment gateway | خطا در برقراری ارتباط با درگاه پرداخت | retryable |
| 9007 | Purchase not successful | خرید با موفقیت انجام نشده است | failed |
| 9008 | Purchase previously registered with different data | این خرید با داده‌های متفاوتی قبلاً ثبت شده است | failed |
| 9009 | Verify time window passed | محدوده زمانی تایید تراکنش گذشته است | failed (Auto Reverse applies) |
| 9010 | Verify failed | تایید خرید ناموفق بود | failed |
| 9011 | Verify result unknown | نتیجه تایید خرید نامشخص است | pending (retry verify; if window passed, fail) |
| 9012 | Purchase state invalid for this request | وضعیت خرید برای این درخواست صحیح نمی‌باشد | failed |
| 9022 | Total refunds exceed purchase amount | مجموع مبلغ Refund از مبلغ خرید بیشتر است | failed |
| 9030 | Mobile number required for registered users | ورود شماره همراه برای کاربران ثبت‌نام‌شده الزامی است | failed |
| 9031 | Cannot grant ticket for this user | اعطای تیکت برای کاربر مورد نظر امکان‌پذیر نمی‌باشد | failed (not eligible) |
| 9035 | Refund not allowed for this purchase (e.g. other merchant's) | Refund برای این خرید مجاز نیست | failed |

Refund and refund-inquiry codes [src: §13 refund table]:

| Code | Meaning | Adapter outcome |
|---|---|---|
| 0 | Call processed; read refund `status` | ok |
| 1054 | Invalid input | failed |
| 1121 | Register: reference purchase not found; inquiry: refund not found | failed |
| 6024 | providerId used for a different refund; inquire the old one | failed |
| 6312 | Refund disabled for this request type | failed |
| 6313 | Refund failed, no automatic retry; review cause and submit a new request | failed |
| 9022 | Refund above purchase cap | failed |
| 9035 | Operation not allowed (e.g. purchase belongs to another merchant) | failed |
| 9036 | Destination user not verified by merchant | failed |
| 10205 | Amount outside range for this refund type | failed |

Refund `status` [src: §12 table 28]: 0 Success -> paid (refund done); 1 Failed -> failed; 2 Pending -> pending.

Callback `result`: `SUCCESS` -> paid candidate (verify); `FAILURE` -> failed. Customer cancel (empty GET) -> cancelled. [src: §8]

Persian messages for HTTP-level statuses and the `result.message` text: the doc shows only "عملیات با موفقیت انجام شد" for success. Other messages arrive in `result.message` at runtime.

## 9. BNPL specifics

- Eligibility check: no API (see 6.1). Customer selection and credit scoring happen on Digipay's hosted page. [src: §3.1.1: credit is granted by Digipay by scoring; repayment either single-step or 4 installments]
- Cart: `basketDetailsDto.basketId` (max 30) + `items[]` with `productCode`, `brand`, `productType` (1..4), `count`. Required for Credit/BNPL "depending on method and service terms". No per-item price field is documented; the total is the ticket `amount`. [src: §7.3]
- Fee / price difference: the merchant is not documented to add a fee. In verify, `additionalInfo` splits the amount into `cashAmount` (customer cash), `creditAmount` (credit share) and `prepaymentAmount` (= prepayment + feeCharge). In the BNPL sample, `cashAmount + creditAmount` equals `amount` (10551750 + 31655250 = 42207000) with `prepaymentAmount` 0. The merchant should still pay `amount`; fee representation beyond that: not documented (searched: §9 table 17). [src: §9]
- Settle: Delivery (6.7) is mandatory for BNPL (13) and Credit (5). Deadline after verify: not documented (searched: §10). Without it settlement presumably does not occur (not documented; open question).
- Cancel / partial update: there is no cancel or update endpoint. Use refund `type=13` (BNPL) or `type=5` (credit), full or partial, with `saleTrackingCode`. Refund is asynchronous, poll inquiry. [src: §11, §12]
- Refund result for BNPL has `additionalInfo.needProviderSettlement` and `creditCashAmount`. [src: §12]
- Required customer data: `cellNumber` mandatory (format `09xxxxxxxxx`). National code: not documented (searched: official doc, no such field). [src: §7.3]
- Adapter: `requiresItems: true`, `capabilities: { cancel, update, refund }` all backed by the refund endpoint; no `eligibility`, no `inquiry` for purchase.

## 10. Gotchas

1. `type` differs per step. Ticket always `type=11`. Verify and delivery use the callback `type` (11, 5, 13, 24). Refund uses the refund type table (0, 11, 5, 13); `type=11` for refund is wallet only. [src: §7, §8, §9, §11]
2. `paymentGateway` (3/4/10) in the verify response is not `type`. Do not map between them. [src: §9.4]
3. Verify has a hard 3-minute window; miss it and the money is auto-reversed and later verify errors. The callback handler must verify synchronously, and the reconciler cannot rescue an unverified payment after 3 minutes. [src: §9]
4. Callback proves nothing; success callback may be POST and cancel may be GET with no body; handle both. [src: §8]
5. The callback contains the merchant `providerId`, not the ticket id; use your own correlation (attempt id in the callback URL). [src: §8]
6. Delivery is idempotent but not editable; a second call with different data is ignored with HTTP 200. [src: §10]
7. Refund HTTP 200 only means registered. Retrying a refund with a new `providerId` while the first is pending can double-refund. Same id and same data is safe. [src: §11]
8. Business errors arrive as HTTP 422 with `result.status`, not 404. [src: §13]
9. Doc examples and community drivers disagree (verify path vs body, deliver date format, existence of `/reverse`, ticket type value). The reference follows the official doc. [secondary: https://raw.githubusercontent.com/shetabit/multipay/master/src/Drivers/Digipay/Digipay.php] An aggregator search snippet of the mirror page showed an inconsistent BNPL code (10 vs 13); the current page uses 13 for purchase type and 10 for `paymentGateway`, which explains it. [src: §8 table 12, §9 table 16]
10. Keep IDs and tracking codes as strings (long numeric values). [src: §8]
11. Use FQDN with CDN; whitelist the host. [src: §5]
12. OAuth: Basic header carries client id and secret; `username`/`password` are separate fields. Invalid credentials give 401 at token endpoint. [src: §6]
13. The doc says all scenarios must be tested before going live, but no test environment is documented. [src: §4]

## 11. Open questions

1. Sandbox/test environment: does one exist, which URL (community lead `https://uat.mydigipay.info/digipay/api`), and test credentials? [secondary: https://raw.githubusercontent.com/eamirgh/digipay-laravel/master/config/digipay.php]
2. Min and max amount per method (wallet, credit, BNPL).
3. Deadline for Delivery after verify and what happens to settlement if it is never called.
4. Is there any purchase inquiry or status endpoint that works after the 3-minute auto-reverse window? Is manual `/reverse` still live and valid for BNPL? [secondary: https://raw.githubusercontent.com/shetabit/multipay/master/src/Drivers/Digipay/Digipay.php]
5. Exact callback encoding (JSON vs form) and the exact fields on a wallet success callback (`type` presence).
6. Ticket creation idempotency for a repeated `providerId`, and ticket/redirect expiry time.
7. Whether `basketDetailsDto` is mandatory for BNPL and credit, and whether national code is ever needed.
8. Refresh-token lifetime.
9. Whether `preferredGateway` and `splitDetailsList` (community driver) still exist.
10. HTTP status the 3-minute-expired verify returns (9009 on 422 is assumed).

## 12. Sources

Primary (accessed 2026-12-12):
- https://www.mydigipay.com/developers/docs/upg/ (official UPG merchant documentation, Persian; fully read)
- https://docs.mydigipay.com/upg.html (same doc, mirror host; HTTP 403 to automated fetch, not read)

Secondary (accessed 2026-12-12):
- https://raw.githubusercontent.com/shetabit/multipay/master/src/Drivers/Digipay/Digipay.php (multipay driver; shows `Digipay-Version: 2022-02-02`, endpoints, path-style verify, `/reverse`)
- https://raw.githubusercontent.com/shetabit/multipay/master/config/payment.php (driver config keys)
- https://raw.githubusercontent.com/eamirgh/digipay-laravel/master/README.md and https://raw.githubusercontent.com/eamirgh/digipay-laravel/master/config/digipay.php (community package; staging URL, 25 minute reversal claim)
