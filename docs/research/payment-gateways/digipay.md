# Digipay gateway reference

- Slug: `digipay` · Kind: BNPL (unified gateway "UPG": wallet, credit and BNPL under one flow)
- Researched: 2026-12-12 · Primary docs: https://www.mydigipay.com/developers/docs/upg/ (mirror https://docs.mydigipay.com/upg.html returns HTTP 403 to automated fetches) · API version: no semantic version published. Header `Digipay-Version` carries an implementation date `yyyy-MM-dd`, example `2022-02-02` [src: https://www.mydigipay.com/developers/docs/upg/]

Citation labels: `[src: ...]` is the official Digipay merchant guide (Persian). Section numbers (§) refer to that guide. `[secondary: ...]` is a third-party integration. Where the two disagree the reference trusts the official guide. Persian strings in section 8 were taken from the Sonnet draft's reading of the guide; the reconcile fetch confirmed the English meanings but not every Persian wording verbatim.

## 1. Summary

1. Login: `POST /oauth/token` (Basic client auth plus username/password) returns a bearer token valid about 3600 s. [src: https://www.mydigipay.com/developers/docs/upg/ §6]
2. Create ticket: `POST /tickets/business?type=11` with amount (IRR), mobile, `providerId`, `callbackUrl` and, for credit/BNPL, a basket. Redirect the customer to `redirectUrl`. [src: §7]
3. Callback (usually POST; cancel may be a bodyless GET). Store `trackingCode`, `providerId`, `type`. The callback alone is not proof of payment. [src: §8]
4. Verify: `POST /purchases/verify?type={callback type}` within 3 minutes of successful payment, else Auto Reverse and later Verify fails. For Credit (5) and BNPL (13) only, call Delivery (`/purchases/deliver?type={callback type}`) after the goods or service are actually delivered. [src: §9, §10]
5. Wire unit is IRR. Biggest gotcha: `type` differs per step. Ticket always `type=11`; Verify and Delivery use the callback purchase `type` (11 wallet, 5 credit, 13 BNPL, 24 credit-card); Refund uses its own table (0, 11, 5, 13). Using the ticket type everywhere breaks credit and BNPL. [src: §7, §8, §11]

## 2. Environments

- Production base URL: `https://api.mydigipay.com/digipay/api`. Append documented relative paths once. [src: https://www.mydigipay.com/developers/docs/upg/ §5]
- Use the FQDN (CDN in front), never an IP. Whitelist `api.mydigipay.com` in the merchant firewall. [src: §5]
- Sandbox: none documented. Re-checked 2026-12-12: the guide lists only the live environment ("محیط عملیاتی (live)") and says all scenarios must be tested in it before publishing; the only "test" strings are inside the OAuth sample `scope`. No test base URL, test merchant or test credentials. [src: https://www.mydigipay.com/developers/docs/upg/ §4]
- Unofficial lead only: a UAT host `uat.mydigipay.info` is named by community code (`https://uat.mydigipay.info/digipay/api` in a Laravel package config; a Django integration has a `sandbox` flag pointing at the same host). Unverified, access presumably granted by Digipay support. [secondary: https://raw.githubusercontent.com/eamirgh/digipay-laravel/master/config/digipay.php] [secondary: https://github.com/mortexafarhadi/django-iranian-payment/blob/main/docs/gateways/digipay.md]
- Credentials are issued by Digipay support or the merchant panel (https://merchant.mydigipay.com/). [src: §6]

## 3. Credentials

All four are issued per merchant by Digipay support or the panel; format beyond "string" is not documented (searched: official guide §6). [src: https://www.mydigipay.com/developers/docs/upg/ §6]

| Name | Format | Secret | Used for |
|---|---|---|---|
| `clientId` | string | no (treat as sensitive) | Basic auth user for `oauth/token` |
| `clientSecret` | string | yes | Basic auth password for `oauth/token` |
| `username` | string | yes (treat as credential) | OAuth password grant |
| `password` | string | yes | OAuth password grant |

Adapter config, not credential: `baseUrl` (default production URL). Separate static merchant/terminal id: not documented (searched: guide §6, §7). Doc example values (`iuyriwy88`, `jhs65dfg`, `sampleUserName`) are illustrative. [src: §6]

## 4. Authentication

- Business calls send `Authorization: Bearer <access_token>`. Invalid or expired token gives HTTP 401. [src: https://www.mydigipay.com/developers/docs/upg/ §6.1]
- Token endpoint: `POST {base}/oauth/token`, form data. Official cURL/PHP/.NET/JS samples use multipart, Java samples use urlencoded. Header `Authorization: Basic base64(clientId:clientSecret)`. [src: §6] [secondary: https://raw.githubusercontent.com/shetabit/multipay/master/src/Drivers/Digipay/Digipay.php] (multipart)
- Login fields: `username`, `password`, `grant_type=password`. [src: §6 table 1]
- Success HTTP 200: `access_token`, `refresh_token`, `token_type` ("bearer"), `expires_in` (seconds, example 3599), plus `scope`, `jti` in the sample. Invalid credentials: HTTP 401 (error body not documented). [src: §6 table 2]
- Access token TTL default about 3600 s. [src: §6.1]
- Refresh: same URL and Basic header, `grant_type=refresh_token`, `refresh_token=<value>`. Same response shape; replace both tokens. HTTP 401 on refresh means log in again. [src: §6.2]
- Refresh-token lifetime, rotation and concurrent-refresh behaviour: not documented (searched: guide §6).
- Adapter: cache per credential set, refresh before `expires_in`, on 401 re-login once and retry.

## 5. Money

- Wire unit: IRR. "All amounts in this document are rial." `amount` is `Long` (integer), also for refund. [src: https://www.mydigipay.com/developers/docs/upg/ §7.3, §11.3]
- Purchase minimum/maximum: not documented (searched: guide ticket fields, error table). Refund error 10205 means amount outside the range for that refund type; numeric range not documented. [src: §13]
- Merchant-side fee on top of amount: not documented (searched: guide ticket fields, Verify, Refund Inquiry). Verify `additionalInfo.prepaymentAmount` = prepayment + fee charge (customer side). Merchant fees are deducted from aggregated payouts per contract. [src: §9 table 17] [src: https://www.mydigipay.com/academy/%D9%85%D8%AD%D8%A7%D8%B3%D8%A8%D8%A7%D8%AA-%D9%88%D8%A7%D8%B1%DB%8C%D8%B2-%D9%88%D8%AC%D9%87-%D8%AF%DB%8C%D8%AC%DB%8C%E2%80%8C%D9%BE%DB%8C-%D8%A8%D9%87-%D8%AD%D8%B3%D8%A7%D8%A8-%D9%81%D8%B1%D9%88/]
- Adapter: `unit: "IRR"`; IRT callers multiply by 10. Compare verified `amount` with the attempt's payable amount.
- Keep all ids and tracking codes as strings (long numerics). [src: §8]

## 6. Operations

Paths are relative to `https://api.mydigipay.com/digipay/api`. Ticket headers: `Authorization: Bearer ...`, `Content-Type: application/json; charset=UTF-8`, `Agent: WEB`, `Digipay-Version: <yyyy-MM-dd>`. Verify/Deliver/Refund need at least `Authorization` and `Content-Type`. Business responses carry `result{title?, status:int, message, level}`; business errors are usually HTTP 422 with `result.status`. [src: https://www.mydigipay.com/developers/docs/upg/ §7.2, §9.3, §13]

`Digipay-Version`: the guide defines it as the integration date `yyyy-MM-dd` (example 2022-02-02) and says the value is constant per integration, not unique per request. The multipay driver hard-codes `2022-02-02`. Send `2022-02-02`. [src: §7.2] [secondary: https://raw.githubusercontent.com/shetabit/multipay/master/src/Drivers/Digipay/Digipay.php]

### 6.1 Login / refresh
See section 4.

### 6.2 Eligibility (BNPL)
Not documented (searched: guide service catalog, ticket fields, error table). No pre-check endpoint. Eligibility surfaces at ticket creation (9030 mobile required for registered users, 9031 ticket cannot be granted for this user) or on Digipay's hosted page. Adapter declares no `eligibility` capability. [src: §13 table 30]

### 6.3 Create ticket (request)

- `POST /tickets/business?type=11`, JSON. `type=11` is "for all features on UPG". [src: https://www.mydigipay.com/developers/docs/upg/ §7, table 4]

| Name | Type | Required | Constraints / meaning |
|---|---|---|---|
| `amount` | Long | yes | rial |
| `cellNumber` | String | yes | customer mobile `09xxxxxxxxx`, leading zero |
| `providerId` | String | yes | merchant unique purchase id, max 100 chars |
| `callbackUrl` | String | yes | merchant return URL |
| `basketDetailsDto` | Object | conditional | Credit/BNPL; requirement depends on method and service terms |
| `basketDetailsDto.basketId` | String | with basket | unique per basket, max 30 chars |
| `basketDetailsDto.items[]` | Array | with basket | item lines |
| `items[].productCode` | String | | SKU |
| `items[].brand` | String | | brand id |
| `items[].productType` | Number (integer) | | 1 durable, 2 consumable, 3 service, 4 durable-consumable |
| `items[].count` | Integer | | quantity |

[src: §7.3 tables 6-9]. Per-field requiredness inside the basket and array limits: not documented (searched: guide basket tables). The Credit/BNPL sample sends all listed fields. Community driver also sends `preferredGateway` and `splitDetailsList`; not in the current guide, do not use. [secondary: https://raw.githubusercontent.com/shetabit/multipay/master/src/Drivers/Digipay/Digipay.php]

Response HTTP 200 [src: §7.4, §7.6.1]:

| Field | Type | Meaning |
|---|---|---|
| `ticket` | String | ticket id, e.g. `v2:ab17...` |
| `redirectUrl` | String | hosted checkout URL |
| `result.title/status/message/level` | | `status` 0 = success |

Example:

```http
POST /digipay/api/tickets/business?type=11
Agent: WEB
Digipay-Version: 2022-02-02
Authorization: Bearer <token>
Content-Type: application/json

{"cellNumber":"09190070450","amount":100000000,"providerId":"order-1106111147","callbackUrl":"https://www.example.com/callback","basketDetailsDto":{"basketId":"basket-1106111147","items":[{"productCode":"SKU-1001","brand":"SampleBrand","productType":1,"count":1}]}}
```

```json
{"result":{"title":"SUCCESS","status":0,"message":"عملیات با موفقیت انجام شد","level":"INFO"},"ticket":"v2:ab17ec383d654be3b009f9fc45202f80","redirectUrl":"https://www.mydigipay.com/web-pay/tgs/v2:ab17ec383d654be3b009f9fc45202f80"}
```

- Errors: HTTP 422 with `result.status` (e.g. 9030, 9031); HTTP 401/400/403/500 per §8. [src: §13]
- Idempotency of repeating the same `providerId`: not documented (searched: guide §7). Error 9008 says a purchase was registered earlier with different data. [src: §13 table 30]
- Ticket/redirect TTL: not documented (searched: guide §7); 9003 "purchase expired" exists.
- Adapter: `authority = ticket`. The ticket is NOT returned in the callback.

### 6.4 Redirect
Browser navigation (GET) to the exact `redirectUrl`. No extra parameters documented. Hosted-page failure shape and redirect deadline: not documented (searched: guide §7.6, §8). [src: §7.6.1] [secondary: https://raw.githubusercontent.com/shetabit/multipay/master/src/Drivers/Digipay/Digipay.php]

### 6.5 Callback
See section 7.

### 6.6 Verify
- `POST /purchases/verify?type={type}`, JSON. `type` must equal the callback `type`. [src: https://www.mydigipay.com/developers/docs/upg/ §9, §9.2]

| Name | Type | Required | Meaning |
|---|---|---|---|
| `trackingCode` | String | yes | purchase tracking code from callback |
| `providerId` | String | yes | id sent at ticket creation |

[src: §9.1 table 13]. Compare callback `amount` and `providerId` with the stored order before calling. [src: §9, §8]

Response [src: §9.4 table 15, table 17]:

| Field | Type | Req | Meaning |
|---|---|---|---|
| `trackingCode`, `providerId` | String | yes | identifiers |
| `amount` | Long | yes | rial |
| `paymentGateway` | Integer | yes | 3 wallet, 4 CPG/credit, 10 BPG/BNPL. Distinct from `type` |
| `result.status/message/level` | | yes | 0 = ok; `title` optional |
| `fpCode`, `fpName` | String | no | credit provider code/name (e.g. "7"/"DIGIPAY") |
| `additionalInfo.prepaymentAmount` | Long | | prepayment + fee charge |
| `additionalInfo.cashAmount`, `.creditAmount` | Long | | cash and credit shares |
| `additionalInfo.instantFinalization`, `.generateInvoice` | Boolean | | contract finalized; invoice generation |
| `terminalId`, `rrn`, `maskedPan`, `pspCode`, `pspName`, `bankAccount`, `hashedPan` | String | no | bank/PSP detail, nullable |
| `finalizeDate` | Long | no | epoch ms |
| `creditProviderInfo.creditAmount`, `.cashAmount` | Long | no | nullable |

Example [src: §9.5, §9.6]: `POST /purchases/verify?type=5` body `{"trackingCode":"10357963991735727353649","providerId":"order-1106111147"}`. BNPL response: `{"result":{"status":0,"message":"عملیات با موفقیت انجام شد","level":"INFO"},"trackingCode":"15536625891786271915844","providerId":"17207","rrn":"6577996331786271957790","amount":42207000,"paymentGateway":10,"fpCode":"7","fpName":"DIGIPAY","additionalInfo":{"prepaymentAmount":0,"cashAmount":10551750,"creditAmount":31655250,"instantFinalization":false,"generateInvoice":false},"finalizeDate":1786271957814}`.

- Idempotency: repeat Verify on an already verified purchase returns HTTP 200 with the earlier success data; no distinct duplicate flag. [src: §9]
- Deadline: Verify within 3 minutes of successful payment, else the transaction is Auto Reversed to the customer and later Verify fails. Error 9009 = verification window passed. HTTP status of an expired-window failure: assumed 422, not documented. [src: §9, §13]
- Community driver puts `trackingCode` in the path (`/purchases/verify/{trackingCode}?type=`) with no body. Trust the guide (body). [secondary: https://raw.githubusercontent.com/shetabit/multipay/master/src/Drivers/Digipay/Digipay.php]
- Adapter: HTTP 200, `result.status=0`, amount equals payable -> `paid`. A replay is indistinguishable, so also `paid`. For credit/BNPL, fulfilment must later call Delivery.

### 6.7 Settle / confirm: Delivery (Credit and BNPL only)
- `POST /purchases/deliver?type={type}`, JSON. Mandatory only for CREDIT (5) and BNPL (13); not stated as required for Wallet. Run after Verify AND after goods or services were actually delivered. `type` is sent dynamically from the callback. [src: https://www.mydigipay.com/developers/docs/upg/ §10]

| Name | Type | Required | Meaning |
|---|---|---|---|
| `deliveryDate` | Long | yes | delivery time, epoch ms |
| `invoiceNumber` | String | yes | delivery invoice number |
| `trackingCode` | String | yes | purchase tracking code |
| `products` | List<String> | yes | delivered product names and models, in Persian |

[src: §10.3 table 19]. Response: `result.status/message/level`, status 0 = success. [src: §10.4]

Example [src: §10.5]: `POST /purchases/deliver?type=5` body `{"deliveryDate":1592502763000,"invoiceNumber":"7471288365484","trackingCode":"5239470511667728782510","products":["گوشی موبایل مدل Galaxy A54"]}` -> `{"result":{"status":0,"message":"عملیات با موفقیت انجام شد","level":"INFO"}}`.

- Idempotency: repeat on an already delivered purchase returns HTTP 200; new body data is NOT applied; the service does not edit earlier delivery info. [src: §10]
- Deadline for Delivery and its effect on settlement: not documented (searched: guide §10, Business Academy payout guide).
- Multipay validates `deliveryDate` as `Y-m-d` and restricts to types 5, 13; contradicts the guide's epoch ms. Trust the guide. [secondary: https://raw.githubusercontent.com/shetabit/multipay/master/src/Drivers/Digipay/Digipay.php]

### 6.8 Inquiry (purchase)
Not documented (searched: guide sections 7-13 and flow index). Only refund inquiry exists. A lost callback can be recovered only by repeating Verify (idempotent, but fails after the 3 minute window). No purchase `inquiry` capability. [src: §9]

### 6.9 Cancel / reverse (purchase)
The guide documents no manual reverse. Only Auto Reverse (3 minutes without Verify). [src: https://www.mydigipay.com/developers/docs/upg/ §9] Multipay still calls `POST /digipay/api/reverse?type={type}` with `{trackingCode, providerId}` and a Laravel package claims manual reversal "IPG/DPG only, within 25 min"; absent from the guide, so unsafe for BNPL, availability unconfirmed. [secondary: https://raw.githubusercontent.com/shetabit/multipay/master/src/Drivers/Digipay/Digipay.php] [secondary: https://raw.githubusercontent.com/eamirgh/digipay-laravel/master/README.md] For a verified credit/BNPL purchase the only documented unwind is Refund. Adapter `cancel` = full refund.

### 6.10 Refund (full or partial)
- `POST /refunds?type={refund type}`, JSON. Refund `type`: 0 debit (automatic refund), 11 wallet, 5 credit, 13 BNPL. Other methods: agree the type with Digipay support. `type=11` here means wallet purchases only; take the real type from the callback. [src: https://www.mydigipay.com/developers/docs/upg/ §11, §8]

| Name | Type | Required | Meaning |
|---|---|---|---|
| `providerId` | String | yes | unique id of this refund; length limit not documented |
| `amount` | Long | yes | rial |
| `saleTrackingCode` | String | yes | `trackingCode` of the original purchase |
| `customerName` | String | no | report label |
| `description` | String | no | report text |
| `additionalInfo` | Object | type-dependent | |
| `additionalInfo.saleOrderId` | String | type-dependent | merchant id linking refunds of one debit purchase |

[src: §11.3 table 22]. Response: `trackingCode` (refund tracking code), `result.title/status/message/level`. [src: §11.4]

Example [src: §11.5, §11.6]: `POST /refunds?type=5` body `{"providerId":"refund-1592502763000","amount":50000,"saleTrackingCode":"5239470511667728782510"}` -> `{"result":{"title":"SUCCESS","status":0,"message":"عملیات با موفقیت انجام شد","level":"INFO"},"trackingCode":"571000000098"}`.

- HTTP 200 only means registered. Do not resend while pending; use refund inquiry. [src: §11]
- Partial refunds allowed over several requests; sum must not exceed the purchase amount (9022). [src: §11]
- Idempotency: same `providerId` + same fields returns the earlier `trackingCode` whether it succeeded, failed or is pending. Same `providerId` with different data gives 6024 and registers nothing. Retry after a final failure needs a new `providerId`. [src: §11.3]
- Unknown error or lost response: treat as unknown, inquire after a few minutes with the original id, do not send a new id. [src: §12]
- Submission cutoff and completion SLA: not documented (searched: guide §11, §12).

### 6.11 Refund inquiry
- `GET /refunds/{inquiryId}?type={refund type}`; `inquiryId` = refund `trackingCode` or refund `providerId` (not the sale tracking code). `type` equals the registration type. Only `Authorization` required. [src: https://www.mydigipay.com/developers/docs/upg/ §12]

| Field | Type | Meaning |
|---|---|---|
| `providerId`, `trackingCode` | String | refund ids |
| `status` | Integer | 0 Success, 1 Failed, 2 Pending |
| `resultCode` | Integer | failure reason when failed |
| `transferDate` | Long | epoch ms |
| `destinationType` | Integer | 0 masked PAN, 1 IBAN, 2 wallet, 3 credit |
| `destination` | String | for PAN/IBAN |
| `bankRefNumbers` | String[] | IBAN only, best effort, may be empty/null |
| `additionalInfo.prepaymentAmount/cashAmount/creditAmount` | Long | credit/BNPL breakdown, prepayment includes refunded fee |
| `additionalInfo.creditCashAmount`, `.needProviderSettlement` | Long, Boolean | if true credit share is in `creditCashAmount` and `creditAmount` is 0 |
| `result.*` | | status of the inquiry call itself |

[src: §12.3 tables 26-28]. Example: `GET /refunds/571000000098?type=5` -> `{"result":{"title":"SUCCESS","status":0,"message":"عملیات با موفقیت انجام شد","level":"INFO"},"providerId":"refund-1592502763000","trackingCode":"571000000098","status":0,"resultCode":0,"transferDate":1592502763000,"destinationType":3}`.

Rules [src: §12]: read `status` only when `result.status == 0`. `result.status == 1121` means refund not found; may re-register after fixing the cause. Any other inquiry error: discard and re-inquire after a few minutes. `status=2`: only repeat inquiry. `status=1`: with a documented `resultCode` fix the cause and register a new refund with a new `providerId`; undocumented reason: contact support first. Read operation, can reflect newer state on repeat.

### 6.12 Update (partial basket change)
Not documented (searched: guide, all sections). No item-level update. Adapter `update` = partial refund of the removed amount.

### 6.13 Refund configuration (legacy driver only)
Not in the guide (searched: guide Refund and Refund Inquiry). Multipay sends `POST /digipay/api/refunds/config` (Bearer, `Accept: application/json`, no body) and reads `certFile`. Availability, schema and purpose unconfirmed; do not use. [secondary: https://raw.githubusercontent.com/shetabit/multipay/master/src/Drivers/Digipay/Digipay.php]

## 7. Callback

- Delivered to the ticket `callbackUrl`. Success is usually POST; cancel may be a GET with an empty body. The guide says to inspect the real method and format; encoding (JSON vs form) is not documented precisely (searched: guide §8). `parseCallback` should accept JSON, urlencoded and an empty GET. [src: https://www.mydigipay.com/developers/docs/upg/ §8]

| Name | Type | Meaning |
|---|---|---|
| `amount` | Long | rial, when payment info present |
| `providerId` | String | id from the ticket |
| `trackingCode` | String | used for Verify, Delivery and as refund `saleTrackingCode` |
| `result` | String | `SUCCESS` or `FAILURE` for credit responses; may be missing on an empty return |
| `type` | Integer | actual purchase type; NOT the ticket type |
| `isCredit` | Boolean | true for credit responses |
| `creditProvider` | String | e.g. `DIGIPAY`, `PARSIAN_BANK` |
| `repaymentOption` | Integer | 0 single payment, 1 multi-part; may be absent |
| `rrn` | String/null | payment reference |
| `psp` | Integer/null | PSP code; may be absent |

[src: §8 table 11]

- Purchase `type`: WALLET 11, CREDIT 5, BNPL 13, CREDIT-CARD 24. [src: §8 table 12]
- BNPL success sample: `{"result":"SUCCESS","creditProvider":"DIGIPAY","isCredit":true,"repaymentOption":0,"amount":8383200,"providerId":"order-1","trackingCode":"14212206401785573880949","type":13}`. Credit failure sample: `result="FAILURE"`, `type=5`, `isCredit=true`. [src: §8]
- Wallet sample is a fragment (`trackingCode`, `rrn`, `psp`, `providerId`, `amount`; no `result`, no `type`); the guide states it shows only sample data. Whether real wallet callbacks carry `type` is not documented (searched: guide §8); default to 11 when `type` is absent. [src: §8]
- Success vs cancel: `result=FAILURE` = failure; empty GET or missing `trackingCode` = cancelled/no payment info. Never treat a browser return as paid. [src: §8]
- Trusted only after server Verify: everything. Compare `amount` and `providerId` with the stored attempt first. [src: §8]
- Authenticity: no signature or HMAC documented (searched: guide §8). Verify is the trust anchor.
- The callback carries merchant `providerId` and `trackingCode`, not the ticket. Correlate via the attempt id in the callback URL path and `providerId`.

## 8. Status and error codes

HTTP [src: https://www.mydigipay.com/developers/docs/upg/ §13.1 table 29]:

| HTTP | Meaning | Adapter outcome |
|---|---|---|
| 200 | processed/registered; check `result.status`; for Refund means registered only | depends on body |
| 400 | malformed request | failed |
| 401 | auth failed or token invalid/expired | retryable (re-login once); failed if credentials rejected |
| 403 | no access to service/resource | failed |
| 404 | resource not found at gateway layer (business errors usually 422) | failed |
| 422 | business error, see `result.status` | per body code |
| 500 | internal error | retryable (reconcile first for a mutation) |

Body `result.status` [src: §13.2 table 30]. Persian per the Sonnet draft; outcomes are the reference's mapping, not Digipay's.

| Code | Meaning | Persian | Adapter outcome |
|---|---|---|---|
| 0 | Success | عملیات با موفقیت انجام شد | paid (Verify) / ok |
| 1054 | Invalid input | اطلاعات ورودی اشتباه می‌باشد | failed |
| 1103 | Feature not found | فیچر یافت نشد | failed |
| 1121 | Transaction not found (refund: reference purchase; inquiry: the refund) | تراکنش یافت نشد | failed (inquiry: retryable after fixing cause) |
| 6024 | Duplicate transaction (same refund `providerId`, different data) | تراکنش تکراری است | failed; inquire the old request |
| 9000 | Purchase info not found | اطلاعات خرید یافت نشد | failed |
| 9001 | Payment token invalid | توکن پرداخت معتبر نمی‌باشد | failed |
| 9003 | Purchase expired | خرید مورد نظر منقضی شده است | failed |
| 9004 | Purchase in progress | خرید مورد نظر در حال انجام است | pending |
| 9005 | Purchase not payable | خرید قابل پرداخت نمی‌باشد | failed |
| 9006 | Error talking to payment gateway | خطا در برقراری ارتباط با درگاه پرداخت | retryable |
| 9007 | Purchase not successful | خرید با موفقیت انجام نشده است | failed |
| 9008 | Registered earlier with different data | این خرید با داده‌های متفاوتی قبلاً ثبت شده است | failed |
| 9009 | Verify time window passed | محدوده زمانی تایید تراکنش گذشته است | failed (Auto Reverse applies) |
| 9010 | Verify failed | تایید خرید ناموفق بود | failed |
| 9011 | Verify result unknown | نتیجه تایید خرید نامشخص است | retryable (repeat Verify; if window passed, failed) |
| 9012 | Purchase state invalid for this request | وضعیت خرید برای این درخواست صحیح نمی‌باشد | failed |
| 9022 | Total refunds exceed purchase amount | مجموع مبلغ Refund از مبلغ خرید بیشتر است | failed |
| 9030 | Mobile required for registered users | ورود شماره همراه برای کاربران ثبت‌نام‌شده الزامی است | failed |
| 9031 | Ticket cannot be granted for this user | اعطای تیکت برای کاربر مورد نظر امکان‌پذیر نمی‌باشد | failed (not eligible) |
| 9035 | Refund not allowed for this purchase (e.g. other merchant's) | Refund برای این خرید مجاز نیست | failed |

Refund and refund-inquiry codes [src: §13 refund table]:

| Code | Meaning | Adapter outcome |
|---|---|---|
| 0 | processed; read refund `status` | ok |
| 1054 | invalid parameter | failed |
| 1121 | register: reference purchase not found; inquiry: refund not found | failed / retryable (see above) |
| 6024 | `providerId` used for a different refund; new request not registered | failed, inquire old id |
| 6312 | refund type disabled | failed |
| 6313 | refund failed, no automatic retry; submit new request after review | failed |
| 9022 | refund above purchase cap | failed |
| 9035 | operation not allowed (e.g. another merchant's purchase) | failed |
| 9036 | destination user not verified by merchant | failed |
| 10205 | amount outside range for this refund type | failed |

Refund `status` [src: §12 table 28]: 0 Success -> paid (refund done; a full refund completes a cancellation); 1 Failed -> failed (use `resultCode`); 2 Pending -> pending (poll, never re-register).
Callback hints [src: §8]: `result=SUCCESS` -> verify candidate (not yet paid); `result=FAILURE` -> failed; empty GET -> cancelled.
For refund inquiry a nonzero `result.status` other than 1121 means retry the inquiry later. An undocumented registration error leaves the refund pending reconciliation. [src: §12]

## 9. BNPL specifics

- Digipay calls BNPL "BPG"; UPG also carries CPG credit and wallet. Repayment is single-step or 4 installments in the guide; the Business Academy FAQ also lists 6 installments (no wire value documented). Callback `repaymentOption` 0 single, 1 multiple. [src: https://www.mydigipay.com/developers/docs/upg/ §3.1.1, §8] [src: https://www.mydigipay.com/academy/faq/]
- Eligibility check: no API (section 6.2). Scoring happens on the hosted page. [src: §3.1.1]
- Cart: `basketDetailsDto.basketId` (max 30) + `items[]` (`productCode`, `brand`, `productType` 1..4, `count`), required for Credit/BNPL depending on method and service terms. No per-item price, discount or surcharge field documented (searched: guide §7.3); total is the ticket `amount`. [src: §7.3]
- Fee/price difference: no merchant-added fee documented. Verify `additionalInfo` splits `cashAmount` + `creditAmount` (sample 10551750 + 31655250 = 42207000 = `amount`) with `prepaymentAmount` 0. [src: §9]
- Settle: Delivery (6.7) is mandatory for BNPL (13) and Credit (5), after Verify and actual delivery. Do NOT call it inside payment verification; call it at fulfilment time. Deadline and consequence of omission: not documented (searched: guide §10). [src: §10]
- Cancel/partial update: no endpoint. Use Refund `type=13` (BNPL) or `type=5` (credit), full or partial, with `saleTrackingCode`; asynchronous, poll inquiry. Refund inquiry exposes `needProviderSettlement` and `creditCashAmount`. [src: §11, §12]
- Customer data: `cellNumber` mandatory (`09xxxxxxxxx`). National code: not documented (searched: guide ticket, basket, callback, Verify). [src: §7.3]
- Adapter: `requiresItems: true`; `cancel`, `update`, `refund` all via Refund; no `eligibility`; no purchase `inquiry`; a deferred `deliver` step after fulfilment.

## 10. Gotchas

1. `type` differs per step. Ticket: `type=11`. Verify and Delivery: callback `type` (11, 5, 13, 24). Refund: its own table (0, 11, 5, 13); refund `type=11` is wallet only. The guide warns the callback `type` must not be confused with the ticket type. [src: https://www.mydigipay.com/developers/docs/upg/ §7, §8, §9, §11]
2. `paymentGateway` (3/4/10) in the Verify response is a separate enum from `type`. BNPL appears as ticket 11, purchase 13, gateway 10 in one flow. [src: §9.4]
3. Verify has a hard 3-minute window from successful payment. After it, the money is auto-reversed and Verify errors (9009). Verify synchronously in the callback handler; a reconciler cannot rescue it later. [src: §9]
4. The callback proves nothing. Success may be POST, cancel may be an empty GET. [src: §8]
5. Callback has `providerId` and `trackingCode`, not the ticket. Persist `providerId`, `ticket` and `trackingCode` separately. If the callback never arrives there is no documented way to recover `trackingCode`/`type`. [src: §8]
6. Delivery is idempotent but not editable; a second call with different data returns 200 and is ignored. Call it at fulfilment, not at verify. [src: §10]
7. Refund HTTP 200 means registered only. A new `providerId` while the first is pending risks a double refund; same id and same data is safe. [src: §11]
8. Business errors arrive as HTTP 422 with `result.status`. [src: §13]
9. Community drivers disagree with the guide (Verify path vs body, Delivery date format, `/reverse`, `/refunds/config`, configurable ticket type). Follow the guide. [secondary: https://raw.githubusercontent.com/shetabit/multipay/master/src/Drivers/Digipay/Digipay.php]
10. Keep ids as strings. Use the FQDN and whitelist the host. [src: §5, §8]
11. OAuth: Basic header carries client id/secret; `username`/`password` are form fields. Invalid credentials give 401. [src: §6]
12. No sandbox is documented; the guide requires testing in live before publishing. [src: §4]

## 11. Open questions

1. Sandbox: does a test environment exist (community lead `uat.mydigipay.info`), with what credentials? The guide documents none.
2. Delivery deadline after Verify and what happens to settlement if Delivery is never called.
3. Is there any purchase status endpoint usable after the 3-minute Auto Reverse window? Is manual `/reverse` still live, and valid for BNPL?
4. Exact callback encoding (JSON vs form) and whether real wallet callbacks carry `type`.
5. How to recover `trackingCode` and `type` if the callback never arrives before Auto Reverse.
6. Min/max purchase amounts per method; refund ranges behind 10205; refund cutoff and SLA.
7. Ticket idempotency for a repeated `providerId`, ticket/redirect TTL.
8. Whether `basketDetailsDto` is mandatory for BNPL/credit, and whether national code is ever needed.
9. Refresh-token lifetime and rotation.
10. Refund type valid for Credit Card (24); callback lists it but the refund table does not.
11. HTTP status for an expired-window Verify (9009 on 422 assumed).
12. Whether `preferredGateway`, `splitDetailsList`, `/refunds/config` still exist.

## 12. Sources

Primary (accessed 2026-12-12):
- https://www.mydigipay.com/developers/docs/upg/ (official UPG merchant guide, Persian)
- https://docs.mydigipay.com/upg.html (mirror, HTTP 403 to automated fetch, not read)
- https://merchant.mydigipay.com/ (merchant portal linked by the guide)
- https://www.mydigipay.com/academy/faq/ (Business Academy FAQ)
- https://www.mydigipay.com/academy/%D9%85%D8%AD%D8%A7%D8%B3%D8%A8%D8%A7%D8%AA-%D9%88%D8%A7%D8%B1%DB%8C%D8%B2-%D9%88%D8%AC%D9%87-%D8%AF%DB%8C%D8%AC%DB%8C%E2%80%8C%D9%BE%DB%8C-%D8%A8%D9%87-%D8%AD%D8%B3%D8%A7%D8%A8-%D9%81%D8%B1%D9%88/ (payout calculation)

Secondary (accessed 2026-12-12):
- https://raw.githubusercontent.com/shetabit/multipay/master/src/Drivers/Digipay/Digipay.php
- https://raw.githubusercontent.com/eamirgh/digipay-laravel/master/README.md
- https://raw.githubusercontent.com/eamirgh/digipay-laravel/master/config/digipay.php
- https://github.com/mortexafarhadi/django-iranian-payment/blob/main/docs/gateways/digipay.md
- https://www.mydigipay.com/api/website/proxy/get-file/public/2026/10/wp-digipay-V1.7.2.zip (official WordPress plugin; fetch attempted, inaccessible, not read)

## 13. Reconciliation log

| # | Conflict | Resolution | Settled by |
|---|---|---|---|
| 1 | API version: Sonnet "header fixed value 2022-02-02"; Codex "implementation date, 2022-02-02 is an example" | Header is an implementation date `yyyy-MM-dd`; guide adds the value is constant, not unique. Send `2022-02-02` (matches multipay). | https://www.mydigipay.com/developers/docs/upg/ (header table, re-fetched) |
| 2 | Sandbox: Sonnet "none documented, UAT lead from Laravel pkg"; Codex "none, UAT lead from Django pkg" | None documented. Both UAT leads kept as secondary, open question 1. | Guide re-fetched; only live environment listed |
| 3 | Manual `/reverse`: Sonnet "not in guide, community says 25 min"; Codex "not documented, legacy only" | Not in guide. Kept as legacy lead (section 6.9). | Guide re-fetched; multipay driver confirms `REVERSE_URL` |
| 4 | `/refunds/config`: only Codex lists it | Kept as legacy-only 6.13; not in guide. | Guide re-fetched; multipay `REFUNDS_CONFIG` const |
| 5 | Delivery date format: guide epoch ms vs multipay `Y-m-d` | Epoch ms. | Guide; multipay driver source |
| 6 | Verify path: guide body vs multipay path segment | Body, no path segment. | Guide; multipay source |
| 7 | Ticket type: guide fixed 11; multipay lets `digipayType` default 11 | 11. | Guide; multipay source |
| 8 | Delivery timing: Codex "after actual delivery", Sonnet "after verify and delivery" | Same; after Verify and actual delivery, mandatory for 5 and 13 only. | Guide §10 (re-fetched) |
| 9 | Wallet callback `type`: Sonnet inferred by absence; Codex "fragment" | Sample omits `result`/`type`; guide says it is only a fragment; real behaviour open. | Guide (re-fetched) |
| 10 | Code 9011 outcome: Sonnet `pending`, Codex `retryable` | `retryable` (repeat idempotent Verify). Adapter mapping, not a source fact. | Reconciler judgement |
| 11 | Code 1121 outcome: Sonnet `failed`, Codex split | Split: `failed` on register, `retryable` on inquiry after fixing the cause. | Guide §12 rules |
| 12 | Refund inquiry `status=0` outcome: Sonnet `paid`, Codex `cancelled`/partial | Refund done; full refund completes cancellation, partial leaves purchase `paid`. | Reconciler judgement |
| 13 | Persian strings: Sonnet quoted, Codex paraphrased | Kept Sonnet's strings with a caveat; English meanings confirmed against the guide. | Guide (tables 29, 30); wording not re-verified verbatim |
| 14 | Section 8 HTTP codes, 3-minute window, refund types, purchase types, error code list | Identical in both drafts and confirmed. | Guide re-fetched |
| 15 | Union check: Codex's 6.14 refund config, extra sources (Academy, WordPress plugin) and Sonnet's per-code tables merged; no code dropped | Done | n/a |
