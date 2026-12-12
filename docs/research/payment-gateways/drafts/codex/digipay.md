# Digipay gateway reference

- Slug: `digipay` · Kind: BNPL [src: https://www.mydigipay.com/developers/docs/upg/]
- Researched: 2026-12-12 · Primary docs: <https://www.mydigipay.com/developers/docs/upg/> · API version: not documented (searched: UPG infrastructure and ticket headers). `Digipay-Version` is the integration date in `yyyy-MM-dd`; `2022-02-02` is an example. [src: https://www.mydigipay.com/developers/docs/upg/]

## 1. Summary

Authenticate → request a UPG ticket → send the customer to `redirectUrl` → match the callback to the order → Verify → report Delivery after fulfillment for Credit and BNPL. [src: https://www.mydigipay.com/developers/docs/upg/]
Send and compare integer Iranian rials (IRR). The ticket query uses `type=11`, while a BNPL purchase returns `type=13` for Verify and Delivery. [src: https://www.mydigipay.com/developers/docs/upg/]
Verify within three minutes of successful payment or Digipay automatically reverses the purchase. Delivery is a separate post-fulfillment obligation. [src: https://www.mydigipay.com/developers/docs/upg/]
Refunds can be full or partial. Check Refund Inquiry for the final outcome after registration. [src: https://www.mydigipay.com/developers/docs/upg/]

## 2. Environments

| Setting | Value |
|---|---|
| Production API base | `https://api.mydigipay.com/digipay/api`. Append the documented relative routes once. Allowlist the FQDN and use it instead of a fixed IP because Digipay uses a CDN. [src: https://www.mydigipay.com/developers/docs/upg/] |
| Sandbox existence, base URL, activation, test credentials and merchant IDs | not documented (searched: current UPG infrastructure, onboarding, and OAuth examples). The guide requires testing before going live and lists the live base only. The experimental Django integration identifies the UAT host as `uat.mydigipay.info` and uses its own `sandbox` flag. This is a lead pending Digipay confirmation for the merchant account. [src: https://www.mydigipay.com/developers/docs/upg/] [secondary: https://github.com/mortexafarhadi/django-iranian-payment/blob/main/docs/gateways/digipay.md] |

## 3. Credentials

All four values are strings provisioned by Digipay support or through the merchant panel. Merchants register their store and select UPG in the business panel for contract approval. Format constraints beyond string: not documented (searched: UPG login). [src: https://www.mydigipay.com/developers/docs/upg/] [src: https://merchant.mydigipay.com/] [src: https://www.mydigipay.com/academy/faq/]

| Merchant credential | Wire location | Secret handling |
|---|---|---|
| `client_id` | First component of Basic auth. [src: https://www.mydigipay.com/developers/docs/upg/] | Client identifier. Keep in server credentials. |
| `client_secret` | Second component of Basic auth. [src: https://www.mydigipay.com/developers/docs/upg/] | Secret. |
| `username` | Login form. [src: https://www.mydigipay.com/developers/docs/upg/] | Account identifier. Keep in server credentials. |
| `password` | Login form. [src: https://www.mydigipay.com/developers/docs/upg/] | Secret. |

Separate static merchant or terminal ID for these requests: not documented (searched: UPG login and ticket fields). `providerId` is a merchant-generated request identifier, and Verify may return a `terminalId`. Treat issued access and refresh tokens as runtime secrets. [src: https://www.mydigipay.com/developers/docs/upg/]

## 4. Authentication

Login and refresh both use `POST https://api.mydigipay.com/digipay/api/oauth/token` with `Authorization: Basic <base64(client_id:client_secret)>`. Use form data. The guide's cURL, PHP, .NET and JavaScript samples use multipart, and its Java samples use URL-encoded forms. The multipay driver corroborates multipart login. [src: https://www.mydigipay.com/developers/docs/upg/] [secondary: https://raw.githubusercontent.com/shetabit/multipay/master/src/Drivers/Digipay/Digipay.php]

Use `grant_type=password` with `username` and `password` for login. Use `grant_type=refresh_token` with the issued `refresh_token` for refresh. Cache the token using `expires_in` seconds, approximately 3,600 by default. Replace the access token and use the new refresh token when returned. Refresh HTTP 401 requires a fresh login. Refresh token lifetime, rotation guarantees, and concurrent refresh behavior: not documented (searched: UPG login, TTL and refresh sections). [src: https://www.mydigipay.com/developers/docs/upg/]

Send `Authorization: Bearer <access_token>` on merchant API calls after login. An invalid or expired access token produces HTTP 401. Browser navigation to the issued URL and the merchant callback carry no documented OAuth credentials. [src: https://www.mydigipay.com/developers/docs/upg/]

## 5. Money

| Field | Rule |
|---|---|
| Unit and representation | IRR throughout. Purchase and refund `amount` are integer `Long` values. Keep identifiers as strings, including numeric-looking tracking codes. [src: https://www.mydigipay.com/developers/docs/upg/] |
| Purchase limits | Minimum and maximum: not documented (searched: purchase ticket parameters, fields, and error table). [src: https://www.mydigipay.com/developers/docs/upg/] |
| Refund limits | Cumulative refunds cannot exceed the purchase amount. `10205` indicates a type-specific amount range violation. Numeric type-specific floor and ceiling: not documented (searched: refund fields and refund error table). [src: https://www.mydigipay.com/developers/docs/upg/] |
| Fees and merchant markup | Verify exposes `additionalInfo.prepaymentAmount` as prepayment plus fee. The ability to add a merchant-side fee, a fixed fee rate and a separate ticket fee field: not documented (searched: ticket fields, Verify breakdown, Refund Inquiry breakdown and Business Academy payout guide). Digipay's payout guide describes merchant fees and associated taxes as deductions from aggregated sales under contract terms. [src: https://www.mydigipay.com/developers/docs/upg/] [src: https://www.mydigipay.com/academy/%D9%85%D8%AD%D8%A7%D8%B3%D8%A8%D8%A7%D8%AA-%D9%88%D8%A7%D8%B1%DB%8C%D8%B2-%D9%88%D8%AC%D9%87-%D8%AF%DB%8C%D8%AC%DB%8C%E2%80%8C%D9%BE%DB%8C-%D8%A8%D9%87-%D8%AD%D8%B3%D8%A7%D8%A8-%D9%81%D8%B1%D9%88/] |

## 6. Operations

JSON business responses use `result` with integer `status`, string `message` and string `level`. `title` is a string in ticket, refund and refund inquiry responses and optional in Verify. For business errors, usually HTTP 422, use `result.status` and §8. An identical HTTP 200 has different semantics in Verify, Delivery and Refund registration. Examples below use placeholders or trimmed source payloads. [src: https://www.mydigipay.com/developers/docs/upg/]

### 6.1 OAuth login

`POST https://api.mydigipay.com/digipay/api/oauth/token` · `multipart/form-data` · Basic auth as in §4. [src: https://www.mydigipay.com/developers/docs/upg/]

| Request field | Type | Required | Constraints and meaning |
|---|---|---|---|
| `username` | string | Yes | Digipay merchant login. [src: https://www.mydigipay.com/developers/docs/upg/] |
| `password` | string | Yes | Digipay merchant password. [src: https://www.mydigipay.com/developers/docs/upg/] |
| `grant_type` | string | Yes | Literal `password`. [src: https://www.mydigipay.com/developers/docs/upg/] |

| Response field | Type | Meaning |
|---|---|---|
| `access_token`, `refresh_token` | string | Access and renewal tokens. [src: https://www.mydigipay.com/developers/docs/upg/] |
| `token_type` | string | `bearer` in the documented response. [src: https://www.mydigipay.com/developers/docs/upg/] |
| `expires_in` | integer | Access lifetime in seconds. [src: https://www.mydigipay.com/developers/docs/upg/] |
| `scope`, `jti` | string in example | OAuth scope and token ID. Requiredness and contract: not documented (searched: UPG login response field table). [src: https://www.mydigipay.com/developers/docs/upg/] |

Success is HTTP 200 JSON. Invalid credentials give HTTP 401. Error body: not documented (searched: UPG login). Duplicate login behavior and request deadline: not documented (searched: UPG login and TTL). [src: https://www.mydigipay.com/developers/docs/upg/]

Example form fields (shown as key-value pairs) and trimmed response. [src: https://www.mydigipay.com/developers/docs/upg/]

```text
username=<username>
password=<password>
grant_type=password
```
```json
{"access_token":"<access-token>","token_type":"bearer","refresh_token":"<refresh-token>","expires_in":3599}
```

### 6.2 OAuth refresh

`POST https://api.mydigipay.com/digipay/api/oauth/token` · `multipart/form-data` · same Basic auth as login. [src: https://www.mydigipay.com/developers/docs/upg/]

| Request field | Type | Required | Constraints and meaning |
|---|---|---|---|
| `grant_type` | string | Yes | Literal `refresh_token`. [src: https://www.mydigipay.com/developers/docs/upg/] |
| `refresh_token` | string | Yes | Previously issued renewal token. [src: https://www.mydigipay.com/developers/docs/upg/] |

| Response field | Type | Meaning |
|---|---|---|
| `access_token`, `refresh_token`, `token_type`, `expires_in` | Same as login | Replace cached tokens as described in §4. [src: https://www.mydigipay.com/developers/docs/upg/] |

Success uses the login JSON shape. On HTTP 401, log in again. Error body, duplicate refresh behavior and refresh deadline: not documented (searched: UPG Refresh Token and TTL). [src: https://www.mydigipay.com/developers/docs/upg/]

Example form fields and a response illustrating the documented shape. [src: https://www.mydigipay.com/developers/docs/upg/]

```text
grant_type=refresh_token
refresh_token=<refresh-token>
```
```json
{"access_token":"<new-access-token>","token_type":"bearer","refresh_token":"<response-refresh-token>","expires_in":3599}
```

### 6.3 BNPL eligibility

Separate pre-check URL, method, content type, request and response fields, examples, idempotency and deadline: not documented (searched: UPG service catalog, ticket inputs and ticket error codes). Ticket errors `9030` and `9031` describe ticket-time customer issues. They do not establish a pre-check API. [src: https://www.mydigipay.com/developers/docs/upg/]

### 6.4 Purchase ticket

`POST https://api.mydigipay.com/digipay/api/tickets/business?type=11` · `application/json; charset=UTF-8` · Bearer auth, `Agent: WEB`, `Digipay-Version: <yyyy-MM-dd>`. [src: https://www.mydigipay.com/developers/docs/upg/]

| Request field | Type | Required | Constraints and meaning |
|---|---|---|---|
| `type` (query) | integer | Yes | `11` for UPG ticket creation. [src: https://www.mydigipay.com/developers/docs/upg/] |
| `amount` | Long | Yes | Purchase total in IRR. [src: https://www.mydigipay.com/developers/docs/upg/] |
| `cellNumber` | string | Yes | Customer mobile as `09xxxxxxxxx`, with leading zero. [src: https://www.mydigipay.com/developers/docs/upg/] |
| `providerId` | string | Yes | Unique merchant purchase ID, at most 100 characters. [src: https://www.mydigipay.com/developers/docs/upg/] |
| `callbackUrl` | string | Yes | Merchant return URL. [src: https://www.mydigipay.com/developers/docs/upg/] |
| `basketDetailsDto` | object | Conditional | Credit and BNPL basket. Requirement depends on payment method and service terms. [src: https://www.mydigipay.com/developers/docs/upg/] |
| `basketDetailsDto.basketId` | string | See note | Unique per basket, at most 30 characters. [src: https://www.mydigipay.com/developers/docs/upg/] |
| `basketDetailsDto.items` | array of objects | See note | Basket lines. [src: https://www.mydigipay.com/developers/docs/upg/] |
| `items[].productCode`, `items[].brand` | string | See note | SKU and brand ID. [src: https://www.mydigipay.com/developers/docs/upg/] |
| `items[].productType` | integer-valued number | See note | `1` durable, `2` consumable, `3` service, `4` durable consumable. [src: https://www.mydigipay.com/developers/docs/upg/] |
| `items[].count` | integer | See note | Quantity. [src: https://www.mydigipay.com/developers/docs/upg/] |

Per-field requiredness inside the basket and array length, quantity and text limits beyond the basket ID limit: not documented (searched: UPG basket tables). The Credit/BNPL sample sends all listed basket fields. The multipay driver can also forward `preferredGateway` and `splitDetailsList`. Their current acceptance, meaning and schema are not documented (searched: current UPG ticket fields). [src: https://www.mydigipay.com/developers/docs/upg/] [secondary: https://raw.githubusercontent.com/shetabit/multipay/master/src/Drivers/Digipay/Digipay.php]

| Response field | Type | Meaning |
|---|---|---|
| `ticket` | string | Issued ticket, with a `v2:` prefix in the example. [src: https://www.mydigipay.com/developers/docs/upg/] |
| `redirectUrl` | string | Hosted checkout URL. [src: https://www.mydigipay.com/developers/docs/upg/] |
| `result` | object | §6 business envelope, `status=0` on success. [src: https://www.mydigipay.com/developers/docs/upg/] |

Example request and response. For errors use the business envelope and §8. [src: https://www.mydigipay.com/developers/docs/upg/]

```json
{"cellNumber":"09100000000","amount":100000000,"providerId":"order-1","callbackUrl":"https://merchant.example/callback","basketDetailsDto":{"basketId":"basket-1","items":[{"productCode":"SKU-1","brand":"SampleBrand","productType":1,"count":1}]}}
```
```json
{"result":{"title":"SUCCESS","status":0,"message":"عملیات با موفقیت انجام شد","level":"INFO"},"ticket":"v2:<ticket>","redirectUrl":"https://www.mydigipay.com/web-pay/tgs/v2:<ticket>"}
```

Changed data on a previously registered purchase can produce `9008`. Same-ID, identical-body replay behavior and ticket TTL: not documented (searched: UPG purchase ticket and error tables). [src: https://www.mydigipay.com/developers/docs/upg/]

### 6.5 Hosted checkout redirect

Navigate the customer to the exact returned `redirectUrl`. The official guide specifies browser navigation and multipay uses GET without fields. No additional documented request fields. [src: https://www.mydigipay.com/developers/docs/upg/] [secondary: https://raw.githubusercontent.com/shetabit/multipay/master/src/Drivers/Digipay/Digipay.php]

| Request field | Type | Required | Constraints and meaning |
|---|---|---|---|
| `redirectUrl` (target) | URL string | Yes | Use the ticket response URL as issued. [src: https://www.mydigipay.com/developers/docs/upg/] |

| Response data | Type | Meaning |
|---|---|---|
| Hosted checkout | Browser page | Customer selects or completes payment, then returns through §6.6. [src: https://www.mydigipay.com/developers/docs/upg/] |

Example: `GET https://www.mydigipay.com/web-pay/tgs/v2:<ticket>` → hosted checkout. Hosted page response content type, HTTP failure shape, replay behavior and redirect deadline: not documented (searched: UPG ticket response and callback). [src: https://www.mydigipay.com/developers/docs/upg/] [secondary: https://raw.githubusercontent.com/shetabit/multipay/master/src/Drivers/Digipay/Digipay.php]

### 6.6 Callback return

Digipay returns the browser to the merchant's exact `callbackUrl`. Successful return is typically POST. Cancellation may return an empty GET. The successful request media type and encoding, acknowledgement response fields and example, callback retry policy and callback delivery deadline: not documented (searched: UPG Callback). Request fields, outcome signals and sample payloads are in §7. The three-minute Verify clock runs from successful payment. [src: https://www.mydigipay.com/developers/docs/upg/]

### 6.7 Verify payment

`POST https://api.mydigipay.com/digipay/api/purchases/verify?type={type}` · JSON · at least Bearer auth and `Content-Type` as in the ticket header table. [src: https://www.mydigipay.com/developers/docs/upg/]

| Request field | Type | Required | Constraints and meaning |
|---|---|---|---|
| `type` (query) | integer | Yes | Callback purchase type, e.g. `13` for BNPL. [src: https://www.mydigipay.com/developers/docs/upg/] |
| `trackingCode` | string | Yes | Purchase tracking code from matched callback. [src: https://www.mydigipay.com/developers/docs/upg/] |
| `providerId` | string | Yes | Original merchant purchase ID. Match it and the callback amount against the recorded order before Verify. [src: https://www.mydigipay.com/developers/docs/upg/] |

| Response field | Type | Required | Meaning |
|---|---|---|---|
| `trackingCode`, `providerId` | string | Yes | Purchase identifiers. [src: https://www.mydigipay.com/developers/docs/upg/] |
| `amount` | Long | Yes | Verified total in IRR. [src: https://www.mydigipay.com/developers/docs/upg/] |
| `paymentGateway` | integer | Yes | `3` Wallet, `4` CPG/Credit, `10` BPG/BNPL. [src: https://www.mydigipay.com/developers/docs/upg/] |
| `result` | object | Yes | §6 business envelope. `title` optional. [src: https://www.mydigipay.com/developers/docs/upg/] |
| `terminalId`, `rrn`, `maskedPan` | string | No | Terminal, payment reference, masked card. [src: https://www.mydigipay.com/developers/docs/upg/] |
| `pspCode`, `pspName`, `bankAccount`, `hashedPan` | string | No | PSP identifiers, bank account and Wallet card hash. [src: https://www.mydigipay.com/developers/docs/upg/] |
| `fpCode`, `fpName` | string | No | Credit provider code and name. [src: https://www.mydigipay.com/developers/docs/upg/] |
| `finalizeDate` | Long | No | Finalization time, epoch milliseconds. [src: https://www.mydigipay.com/developers/docs/upg/] |
| `additionalInfo.prepaymentAmount`, `additionalInfo.cashAmount`, `additionalInfo.creditAmount` | Long | Parent optional | Prepayment plus fee, cash share and credit share. [src: https://www.mydigipay.com/developers/docs/upg/] |
| `additionalInfo.instantFinalization`, `additionalInfo.generateInvoice` | boolean | Parent optional | Contract finalized and invoice generation flags, respectively. [src: https://www.mydigipay.com/developers/docs/upg/] |
| `creditProviderInfo.creditAmount`, `creditProviderInfo.cashAmount` | Long or null | No | Provider-specific credit and cash shares. [src: https://www.mydigipay.com/developers/docs/upg/] |

Optional fields can be null or absent. Use the server response's amount to validate the payable total and match both returned IDs. Example request uses BNPL `type=13`. Response is trimmed and uses matching illustrative IDs. Errors follow §6 and §8. [src: https://www.mydigipay.com/developers/docs/upg/]

```json
{"trackingCode":"14212206401785573880949","providerId":"order-1"}
```
```json
{"result":{"status":0,"message":"عملیات با موفقیت انجام شد","level":"INFO"},"trackingCode":"14212206401785573880949","providerId":"order-1","amount":100000000,"paymentGateway":10}
```

Verify must complete within three minutes after successful payment. Digipay auto-reverses after that window and subsequent Verify fails. Repeating an already successful Verify returns HTTP 200 with the prior successful data. A distinct duplicate-success code or flag: not documented (searched: UPG Verify and error tables). [src: https://www.mydigipay.com/developers/docs/upg/]

The multipay driver sends `POST /digipay/api/purchases/verify/{trackingCode}?type={type}` without a JSON body. Use the current guide's route and body above because it is the current provider contract. [secondary: https://raw.githubusercontent.com/shetabit/multipay/master/src/Drivers/Digipay/Digipay.php] [src: https://www.mydigipay.com/developers/docs/upg/]

### 6.8 Delivery confirmation (Delivery Order)

`POST https://api.mydigipay.com/digipay/api/purchases/deliver?type={type}` · JSON · at least Bearer auth and `Content-Type` as in the ticket header table. Mandatory for Credit and BNPL after successful Verify **and actual delivery** of the goods or service. [src: https://www.mydigipay.com/developers/docs/upg/]

| Request field | Type | Required | Constraints and meaning |
|---|---|---|---|
| `type` (query) | integer | Yes | Actual Callback type, `5` Credit or `13` BNPL for mandatory Delivery. [src: https://www.mydigipay.com/developers/docs/upg/] |
| `deliveryDate` | Long | Yes | Actual delivery time, epoch milliseconds. [src: https://www.mydigipay.com/developers/docs/upg/] |
| `invoiceNumber` | string | Yes | Delivery invoice number. [src: https://www.mydigipay.com/developers/docs/upg/] |
| `trackingCode` | string | Yes | Purchase tracking code. [src: https://www.mydigipay.com/developers/docs/upg/] |
| `products` | string[] | Yes | Delivered product names and models in Persian. [src: https://www.mydigipay.com/developers/docs/upg/] |

| Response field | Type | Meaning |
|---|---|---|
| `result.status`, `result.message`, `result.level` | integer, string, string | Business result. Use §8 for errors. [src: https://www.mydigipay.com/developers/docs/upg/] |

Sample request for `type=5` and success response. [src: https://www.mydigipay.com/developers/docs/upg/]

```json
{"deliveryDate":1592502763000,"invoiceNumber":"7471288365484","trackingCode":"5239470511667728782510","products":["گوشی موبایل مدل Galaxy A54"]}
```
```json
{"result":{"status":0,"message":"عملیات با موفقیت انجام شد","level":"INFO"}}
```

A repeat after successful Delivery returns HTTP 200 and ignores changed fields. Delivery deadline and its relation to merchant settlement timing: not documented (searched: UPG Delivery Order and verification). The multipay driver expects `Y-m-d` for `deliveryDate` and checks `result.code` when present. Use the provider's epoch millisecond value and `result.status` above because the current guide's field definitions and example agree. [secondary: https://raw.githubusercontent.com/shetabit/multipay/master/src/Drivers/Digipay/Digipay.php] [src: https://www.mydigipay.com/developers/docs/upg/]

### 6.9 Settle and purchase inquiry

Separate settle/confirm endpoint and purchase inquiry endpoint: not documented (searched: UPG flow index, Verify, Delivery and Refund Inquiry). Digipay aggregates qualifying sales on the schedule set by the merchant's contract and payment method. Merchant-specific payout dates: not documented (searched: UPG and Business Academy payout guide). [src: https://www.mydigipay.com/academy/%D9%85%D8%AD%D8%A7%D8%B3%D8%A8%D8%A7%D8%AA-%D9%88%D8%A7%D8%B1%DB%8C%D8%B2-%D9%88%D8%AC%D9%87-%D8%AF%DB%8C%D8%AC%DB%8C%E2%80%8C%D9%BE%DB%8C-%D8%A8%D9%87-%D8%AD%D8%B3%D8%A7%D8%A8-%D9%81%D8%B1%D9%88/] For a purchase with known callback IDs, the guide documents idempotent Verify. Refund Inquiry accepts refund IDs only. For each undocumented operation, method, content type, field tables, examples, idempotency and deadline are not documented (searched: same UPG sections). [src: https://www.mydigipay.com/developers/docs/upg/]

### 6.10 Manual reverse and automatic reversal

Manual reverse: not documented (searched: current UPG operation catalog and Verify). Automatic reversal is provider-driven when the three-minute Verify deadline expires and returns money to the customer. [src: https://www.mydigipay.com/developers/docs/upg/]

Legacy driver observation only: multipay calls `POST https://api.mydigipay.com/digipay/api/reverse?type={type}` with Bearer auth and `application/json;charset=UTF-8`. Current availability, refund equivalence, deadline and idempotency: not documented (searched: current UPG Verify/Refund and multipay reverse). [secondary: https://raw.githubusercontent.com/shetabit/multipay/master/src/Drivers/Digipay/Digipay.php] [src: https://www.mydigipay.com/developers/docs/upg/]

| Observed request field | Type | Required | Meaning |
|---|---|---|---|
| `type` (query) | not documented (searched: multipay reverse) | Driver requires it | Driver passes purchase type from invoice details. [secondary: https://raw.githubusercontent.com/shetabit/multipay/master/src/Drivers/Digipay/Digipay.php] |
| `trackingCode` | not documented (searched: multipay reverse) | Driver requires it | Purchase tracking code from invoice details. [secondary: https://raw.githubusercontent.com/shetabit/multipay/master/src/Drivers/Digipay/Digipay.php] |
| `providerId` | not documented (searched: multipay reverse) | Driver always supplies one | Driver chooses invoice transaction ID, explicit provider ID, then invoice UUID. Confirm the valid source with Digipay. [secondary: https://raw.githubusercontent.com/shetabit/multipay/master/src/Drivers/Digipay/Digipay.php] |

| Observed response field | Type | Meaning |
|---|---|---|
| `result.code`, `result.message` | not documented (searched: multipay reverse) | Driver treats a present nonzero code or non-200 HTTP as failure and reads an optional message. Provider response schema and examples: not documented (searched: current UPG and multipay reverse). [secondary: https://raw.githubusercontent.com/shetabit/multipay/master/src/Drivers/Digipay/Digipay.php] [src: https://www.mydigipay.com/developers/docs/upg/] |

Illustrative driver payload, with no confirmed provider response example. [secondary: https://raw.githubusercontent.com/shetabit/multipay/master/src/Drivers/Digipay/Digipay.php]

```json
{"trackingCode":"<purchase-tracking-code>","providerId":"<provider-id>"}
```

### 6.11 Cancel and update

Separate cancel and item/cart update operations, methods, content types, schemas, examples, idempotency and deadlines: not documented (searched: UPG ticket, Delivery and Refund). For a completed purchase, the documented money-return operation is Refund, including partial monetary refunds. Repeating Delivery does not update the initial delivery. [src: https://www.mydigipay.com/developers/docs/upg/]

### 6.12 Refund registration

`POST https://api.mydigipay.com/digipay/api/refunds?type={type}` · JSON · at least Bearer auth and `Content-Type` as in the ticket header table. Destination derives from the original payment. Full and partial returns are supported. [src: https://www.mydigipay.com/developers/docs/upg/]

| Request field | Type | Required | Constraints and meaning |
|---|---|---|---|
| `type` (query) | integer | Yes | `0` automatic Debit refund, `11` Wallet, `5` Credit, `13` BNPL. Confirm types outside this list with Digipay. [src: https://www.mydigipay.com/developers/docs/upg/] |
| `providerId` | string | Yes | Unique merchant ID for this refund. Reuse for the same registration attempt. Length limit: not documented (searched: refund request fields). [src: https://www.mydigipay.com/developers/docs/upg/] |
| `amount` | Long | Yes | IRR to return. Cumulative refund amounts cannot exceed purchase amount. [src: https://www.mydigipay.com/developers/docs/upg/] |
| `saleTrackingCode` | string | Yes | Original purchase `trackingCode`. [src: https://www.mydigipay.com/developers/docs/upg/] |
| `customerName`, `description` | string | No | Reporting customer name and description. [src: https://www.mydigipay.com/developers/docs/upg/] |
| `additionalInfo` | object | Conditional | Type-dependent metadata. [src: https://www.mydigipay.com/developers/docs/upg/] |
| `additionalInfo.saleOrderId` | string | Conditional | Merchant correlation ID for refunds on a Debit purchase. Exact requiredness condition: not documented (searched: refund request fields). [src: https://www.mydigipay.com/developers/docs/upg/] |

| Response field | Type | Meaning |
|---|---|---|
| `trackingCode` | string | Refund tracking code. [src: https://www.mydigipay.com/developers/docs/upg/] |
| `result` | object | §6 envelope. HTTP 200 and status 0 indicate registration. Check Inquiry for final outcome. [src: https://www.mydigipay.com/developers/docs/upg/] |

Example for `type=5` and registration response. Errors follow §6 and §8. [src: https://www.mydigipay.com/developers/docs/upg/]

```json
{"providerId":"refund-1592502763000","amount":50000,"saleTrackingCode":"5239470511667728782510"}
```
```json
{"result":{"title":"SUCCESS","status":0,"message":"عملیات با موفقیت انجام شد","level":"INFO"},"trackingCode":"571000000098"}
```

Same `providerId` and same fields returns the original tracking code even if the earlier refund failed or is pending. Changed fields with that ID produce `6024`; inquire on the existing ID. Fix a known registration error before trying again. After a timeout, lost response or undocumented registration error, wait a few minutes and inquire by the original refund ID before deciding whether to submit again. For a confirmed final failure, fix the documented cause then use a new refund ID. Refund submission cutoff and completion SLA: not documented (searched: UPG Refund and Refund Inquiry). [src: https://www.mydigipay.com/developers/docs/upg/]

### 6.13 Refund inquiry

`GET https://api.mydigipay.com/digipay/api/refunds/{inquiryId}?type={type}` · no request body · Bearer auth · JSON response. [src: https://www.mydigipay.com/developers/docs/upg/]

| Request field | Type | Required | Constraints and meaning |
|---|---|---|---|
| `inquiryId` (path) | string | Yes | Refund tracking code or merchant refund `providerId`. Use the refund ID even when the purchase tracking code is available. [src: https://www.mydigipay.com/developers/docs/upg/] |
| `type` (query) | integer | Yes | Same refund type as registration. [src: https://www.mydigipay.com/developers/docs/upg/] |

| Response field | Type | Meaning |
|---|---|---|
| `providerId`, `trackingCode` | string | Merchant and Digipay refund IDs. [src: https://www.mydigipay.com/developers/docs/upg/] |
| `status`, `resultCode` | integer | Refund state (0 success, 1 failed, 2 pending) and refund outcome reason. Read state only when `result.status=0`. [src: https://www.mydigipay.com/developers/docs/upg/] |
| `result` | object | §6 envelope for the inquiry call itself. [src: https://www.mydigipay.com/developers/docs/upg/] |
| `transferDate` | Long | Refund transfer time, epoch milliseconds. [src: https://www.mydigipay.com/developers/docs/upg/] |
| `destinationType` | integer | 0 masked PAN, 1 IBAN, 2 Wallet, 3 Credit. [src: https://www.mydigipay.com/developers/docs/upg/] |
| `destination` | string | Populated for PAN or IBAN. [src: https://www.mydigipay.com/developers/docs/upg/] |
| `bankRefNumbers` | string[] | Best-effort for IBAN, possibly empty or null. [src: https://www.mydigipay.com/developers/docs/upg/] |
| `additionalInfo.prepaymentAmount`, `additionalInfo.cashAmount`, `additionalInfo.creditAmount` | Long | Credit/BNPL refund breakdown, including prepayment plus refunded fee. [src: https://www.mydigipay.com/developers/docs/upg/] |
| `additionalInfo.creditCashAmount`, `additionalInfo.needProviderSettlement` | Long, boolean | Credit-provider settlement amount and indicator. If true, the credit share goes in `creditCashAmount` and `creditAmount` is zero. Otherwise the credit share goes in `creditAmount`. [src: https://www.mydigipay.com/developers/docs/upg/] |

Example `GET https://api.mydigipay.com/digipay/api/refunds/571000000098?type=5` and success response. [src: https://www.mydigipay.com/developers/docs/upg/]

```json
{"result":{"title":"SUCCESS","status":0,"message":"عملیات با موفقیت انجام شد","level":"INFO"},"providerId":"refund-1592502763000","trackingCode":"571000000098","status":0,"resultCode":0,"transferDate":1592502763000,"destinationType":3}
```

This is a read operation and can reflect newer state on repeat. Pending means poll again without re-registering. `result.status=1121` means the refund record was not found. After correcting the cause, the guide permits resubmission. For other inquiry errors, disregard that result and inquire again after a few minutes. In final failed state with an undocumented `resultCode`, confirm the next step with Digipay first. Polling SLA, cutoff and retention: not documented (searched: UPG Refund Inquiry). [src: https://www.mydigipay.com/developers/docs/upg/]

### 6.14 Refund configuration (legacy driver only)

Refund configuration: not documented (searched: current UPG Refund and Refund Inquiry). Multipay sends `POST https://api.mydigipay.com/digipay/api/refunds/config` with Bearer auth, `Accept: application/json` and no request fields or body. Current availability, idempotency, deadline, and provider examples: not documented (searched: current UPG and multipay refund configuration). [src: https://www.mydigipay.com/developers/docs/upg/] [secondary: https://raw.githubusercontent.com/shetabit/multipay/master/src/Drivers/Digipay/Digipay.php]

| Observed response field | Type | Meaning |
|---|---|---|
| `certFile` | not documented (searched: multipay refund configuration) | Driver attempts to return this field. Registration in the current guide does not list a certificate. [secondary: https://raw.githubusercontent.com/shetabit/multipay/master/src/Drivers/Digipay/Digipay.php] [src: https://www.mydigipay.com/developers/docs/upg/] |
| `result.code`, `result.message` | not documented (searched: multipay refund configuration) | Driver checks non-200 HTTP or a present nonzero code and reads an optional error message. [secondary: https://raw.githubusercontent.com/shetabit/multipay/master/src/Drivers/Digipay/Digipay.php] |

## 7. Callback

Return target is the saved `callbackUrl`. Use both the documented usual POST success path and the possible empty GET cancellation path. Exact encoding and signature or MAC: not documented (searched: UPG Callback and sample payload notes). The documentation displays illustrative JSON and asks merchants to check the actual transport. [src: https://www.mydigipay.com/developers/docs/upg/]

| Field | Type | Meaning and presence |
|---|---|---|
| `amount` | Long | Purchase IRR when payment data is present. [src: https://www.mydigipay.com/developers/docs/upg/] |
| `providerId` | string | Merchant purchase ID from ticket creation. [src: https://www.mydigipay.com/developers/docs/upg/] |
| `trackingCode` | string | Digipay purchase ID for Verify, Delivery and Refund `saleTrackingCode`. [src: https://www.mydigipay.com/developers/docs/upg/] |
| `result` | string | `SUCCESS` or `FAILURE` in credit results. Can be absent on an empty return. [src: https://www.mydigipay.com/developers/docs/upg/] |
| `type` | integer | Actual purchase type: 11 Wallet, 5 Credit, 13 BNPL, 24 Credit Card. [src: https://www.mydigipay.com/developers/docs/upg/] |
| `isCredit` | boolean | True for credit results, payment-method dependent. [src: https://www.mydigipay.com/developers/docs/upg/] |
| `creditProvider` | string | Credit provider, e.g. `DIGIPAY` or `PARSIAN_BANK`. [src: https://www.mydigipay.com/developers/docs/upg/] |
| `repaymentOption` | integer | 0 single repayment, 1 multiple repayments. May be absent. [src: https://www.mydigipay.com/developers/docs/upg/] |
| `rrn` | string or null | Payment reference, method dependent. [src: https://www.mydigipay.com/developers/docs/upg/] |
| `psp` | integer or null | PSP code. May be absent. [src: https://www.mydigipay.com/developers/docs/upg/] |

BNPL success payload in the shape shown by the provider. The Credit failure example uses `result="FAILURE"`, `type=5`, `isCredit=true`, and includes amount and both IDs. The Wallet fragment shows `trackingCode`, `rrn`, `psp`, `providerId` and `amount`; the guide marks it as incomplete. An explicitly cancelled return may be a bodyless GET. [src: https://www.mydigipay.com/developers/docs/upg/]

```json
{"result":"SUCCESS","creditProvider":"DIGIPAY","isCredit":true,"repaymentOption":0,"amount":8383200,"providerId":"order-1","trackingCode":"14212206401785573880949","type":13}
```

Compare callback amount and `providerId` to stored values before sending Verify. Store `trackingCode`, `providerId` and `type` as callback correlation data. Treat success, amount, purchase type, tracking code and other callback data as hints until server-side Verify confirms payment and IDs. For an empty return, use saved attempt state. A browser return alone cannot establish that the order was paid or that an earlier payment was reversed. [src: https://www.mydigipay.com/developers/docs/upg/]

## 8. Status and error codes

Outcomes are adapter interpretations. Evaluate the code in its operation and field namespace. On unresolved mutations, `retryable` means reconcile or repeat the documented idempotent action with the same identifiers, as appropriate. Persian entries paraphrase the source descriptions unless the guide shows an actual wire message. [src: https://www.mydigipay.com/developers/docs/upg/]

| HTTP | Meaning | Persian description | Adapter outcome | Source |
|---|---|---|---|---|
| 200 | Processed or registered | پردازش یا ثبت موفق | `paid` / `already-verified` for successful Verify, `pending` for accepted Refund. For other calls, inspect that operation's response. | [src: https://www.mydigipay.com/developers/docs/upg/] |
| 400 | Malformed request | ساختار نامعتبر | `failed` | [src: https://www.mydigipay.com/developers/docs/upg/] |
| 401 | Authentication failure, invalid or expired token | خطای احراز هویت | `retryable` after refresh or login for an expired token, `failed` for rejected credentials | [src: https://www.mydigipay.com/developers/docs/upg/] |
| 403 | Access forbidden | دسترسی رد شد | `failed` | [src: https://www.mydigipay.com/developers/docs/upg/] |
| 404 | Resource absent at gateway layer | منبع موجود نیست | `failed` | [src: https://www.mydigipay.com/developers/docs/upg/] |
| 422 | Business error | خطای کسب‌وکار | Use `result.status` below, `failed` for a definite rejection or `pending` when a refund mutation is unresolved | [src: https://www.mydigipay.com/developers/docs/upg/] |
| 500 | Internal error | خطای داخلی | `retryable` with reconciliation first for an ambiguous mutation | [src: https://www.mydigipay.com/developers/docs/upg/] |

| `result.status` / documented refund reason | Meaning | Persian description | Adapter outcome | Source |
|---|---|---|---|---|
| 0 | Operation succeeded | عملیات با موفقیت انجام شد | `paid` or `already-verified` for matched Verify success. `pending` for accepted Refund, and inspect top-level `status` for Inquiry. | [src: https://www.mydigipay.com/developers/docs/upg/] |
| 1054 | Invalid input | ورودی نامعتبر | `failed` | [src: https://www.mydigipay.com/developers/docs/upg/] |
| 1103 | Feature not found | قابلیت پیدا نشد | `failed` | [src: https://www.mydigipay.com/developers/docs/upg/] |
| 1121 | Transaction missing. In Refund registration, original sale missing. In Inquiry, refund missing. | تراکنش موجود نیست | `failed` for missing sale, `retryable` after correcting the cause when Inquiry confirms no refund exists | [src: https://www.mydigipay.com/developers/docs/upg/] |
| 6024 | Duplicate request ID with conflicting data | تکرار شناسه با دادهٔ متفاوت | `failed` for new registration. Reconcile the original refund under that ID. | [src: https://www.mydigipay.com/developers/docs/upg/] |
| 6312 | Refund disabled for this request type | عودت این نوع فعال نیست | `failed` | [src: https://www.mydigipay.com/developers/docs/upg/] |
| 6313 | Refund failed and automatic retry unavailable | شکست عودت بدون امکان تکرار خودکار | `failed` | [src: https://www.mydigipay.com/developers/docs/upg/] |
| 9000 | Purchase data missing | دادهٔ خرید موجود نیست | `failed` | [src: https://www.mydigipay.com/developers/docs/upg/] |
| 9001 | Invalid payment token | توکن پرداخت نامعتبر است | `failed` | [src: https://www.mydigipay.com/developers/docs/upg/] |
| 9003 | Purchase expired | مهلت خرید تمام شده | `failed` | [src: https://www.mydigipay.com/developers/docs/upg/] |
| 9004 | Purchase in progress | خرید در جریان است | `pending` | [src: https://www.mydigipay.com/developers/docs/upg/] |
| 9005 | Purchase not payable | پرداخت خرید ممکن نیست | `failed` | [src: https://www.mydigipay.com/developers/docs/upg/] |
| 9006 | Payment gateway communication failure | ارتباط با درگاه قطع شد | `retryable` | [src: https://www.mydigipay.com/developers/docs/upg/] |
| 9007 | Purchase unsuccessful | خرید موفق نبود | `failed` | [src: https://www.mydigipay.com/developers/docs/upg/] |
| 9008 | Purchase already registered with different data | خرید پیش‌تر با مشخصات دیگری ثبت شده | `failed` | [src: https://www.mydigipay.com/developers/docs/upg/] |
| 9009 | Verify window elapsed | مهلت تأیید پایان یافته | `failed` | [src: https://www.mydigipay.com/developers/docs/upg/] |
| 9010 | Purchase verification failed | تأیید خرید شکست خورد | `failed` | [src: https://www.mydigipay.com/developers/docs/upg/] |
| 9011 | Verification outcome unknown | نتیجهٔ تأیید روشن نیست | `retryable` via idempotent Verify | [src: https://www.mydigipay.com/developers/docs/upg/] |
| 9012 | Purchase state invalid for this operation | وضعیت خرید با درخواست سازگار نیست | `failed` | [src: https://www.mydigipay.com/developers/docs/upg/] |
| 9022 | Total refund would exceed purchase amount | مجموع عودت بالاتر از مبلغ خرید است | `failed` | [src: https://www.mydigipay.com/developers/docs/upg/] |
| 9030 | Registered user must supply mobile number | کاربر ثبت‌شده باید شمارهٔ همراه بدهد | `failed` | [src: https://www.mydigipay.com/developers/docs/upg/] |
| 9031 | Ticket cannot be issued for customer | صدور تیکت برای کاربر ممکن نیست | `failed` | [src: https://www.mydigipay.com/developers/docs/upg/] |
| 9035 | Refund forbidden for purchase, e.g. different merchant | مجوز عودت این خرید وجود ندارد | `failed` | [src: https://www.mydigipay.com/developers/docs/upg/] |
| 9036 | Destination user not verified by merchant | پذیرنده هویت گیرنده را تأیید نکرده | `failed` | [src: https://www.mydigipay.com/developers/docs/upg/] |
| 10205 | Amount outside permitted range for refund type | مبلغ خارج از بازهٔ این نوع عودت است | `failed` | [src: https://www.mydigipay.com/developers/docs/upg/] |

For Refund Inquiry specifically, a nonzero `result.status` other than `1121` means retry the inquiry after a few minutes, regardless of the general mapping above. An undocumented refund registration error leaves the refund `pending` reconciliation. [src: https://www.mydigipay.com/developers/docs/upg/]

| Field and value | Meaning | Persian description | Adapter outcome | Source |
|---|---|---|---|---|
| Callback `result=SUCCESS` | Browser reported success | بازگشت موفق | `pending` Verify | [src: https://www.mydigipay.com/developers/docs/upg/] |
| Callback `result=FAILURE` | Browser reported failure | بازگشت ناموفق | `failed` hint | [src: https://www.mydigipay.com/developers/docs/upg/] |
| Empty cancellation GET | Browser returned without payment details | بازگشت خالی پس از انصراف | `cancelled` hint | [src: https://www.mydigipay.com/developers/docs/upg/] |
| Refund Inquiry `status=0` | Refund completed | عودت انجام شد | `cancelled` for a complete cancellation, or successful refund task for a partial return with purchase still `paid` | [src: https://www.mydigipay.com/developers/docs/upg/] |
| Refund Inquiry `status=1` | Refund failed | عودت شکست خورد | `failed`; use `resultCode` | [src: https://www.mydigipay.com/developers/docs/upg/] |
| Refund Inquiry `status=2` | Refund in progress or result unknown | نتیجهٔ عودت در انتظار است | `pending`; poll again | [src: https://www.mydigipay.com/developers/docs/upg/] |

The ticket, purchase type, gateway, installment, item type and refund destination numbers are routing or data enums, listed with their fields in §§6–7. They carry no independent payment outcome. [src: https://www.mydigipay.com/developers/docs/upg/]

## 9. BNPL specifics

- Digipay describes BNPL as BPG. UPG also supports CPG Credit and Wallet. The UPG guide names single repayment and four installments. The Business Academy also lists six installments as a product option. Use the UPG wire contract, where callback `repaymentOption` distinguishes single and multiple repayments. A six-installment-specific wire value is not documented (searched: UPG Callback; Business Academy merchant FAQ). [src: https://www.mydigipay.com/developers/docs/upg/] [src: https://www.mydigipay.com/academy/faq/]
- Pre-check eligibility: not documented (searched: UPG service catalog, ticket fields and errors). The phone is required in local `09xxxxxxxxx` format. A merchant-supplied national code: not documented (searched: ticket fields, basket, callback and Verify). [src: https://www.mydigipay.com/developers/docs/upg/]
- Credit/BNPL ticket examples include a basket ID and line SKU, brand, product type and quantity. Per-line amount, merchant discount, merchant surcharge or price-difference fields: not documented (searched: UPG basket and ticket fields). Cash and credit shares and prepayment plus fee appear in Verify. Credit/BNPL Refund Inquiry includes corresponding refund breakdowns. [src: https://www.mydigipay.com/developers/docs/upg/]
- Verify within three minutes. Report Delivery for Credit/BNPL after goods or services have actually been delivered. Separate settlement operation or Delivery cutoff: not documented (searched: UPG Verify, Delivery and flow index). [src: https://www.mydigipay.com/developers/docs/upg/]
- Before Verify, the documented timed reversal is automatic. Full or partial post-purchase money return uses amount-based Refund and Refund Inquiry. A cancel API and an item-level partial update API: not documented (searched: UPG Verify, Delivery and Refund). [src: https://www.mydigipay.com/developers/docs/upg/]

## 10. Gotchas

- Persist the merchant purchase `providerId`, issued `ticket`, and callback purchase `trackingCode` separately. Ticket response does not return the code required by Verify. Refund introduces a separate merchant `providerId` and a separate provider tracking code. [src: https://www.mydigipay.com/developers/docs/upg/]
- Choose `type` from the proper namespace. Ticket type `11`, BNPL purchase type `13`, and Verify `paymentGateway=10` occur in the same BNPL flow. Refund has its own table. [src: https://www.mydigipay.com/developers/docs/upg/]
- The three-minute Verify clock starts at successful payment. Match the callback to the saved order immediately and compare the server-reported amount before recording payment. Browser returns can be empty, and Verify replays look like the original HTTP 200. [src: https://www.mydigipay.com/developers/docs/upg/]
- The adapter needs a fulfillment-time Delivery action. Calling Delivery during synchronous payment verification would report fulfillment before it occurs. Repeat Delivery cannot edit the first confirmation. [src: https://www.mydigipay.com/developers/docs/upg/]
- Accepted Refund can still fail. Persist the original refund ID and inquire with it when the initial response is lost. For partial refunds, preserve the purchase state and reconcile each distinct refund separately. [src: https://www.mydigipay.com/developers/docs/upg/]
- Use current Verify path, Delivery timestamp and response envelope where multipay differs. The current guide supplies matching field definitions and wire examples. The legacy driver's reverse, refund configuration, and ticket option fields need provider confirmation. [src: https://www.mydigipay.com/developers/docs/upg/] [secondary: https://raw.githubusercontent.com/shetabit/multipay/master/src/Drivers/Digipay/Digipay.php]

## 11. Open questions

- What exact successful callback encoding is enabled for this merchant, and how can the merchant recover the purchase tracking code and type if the callback never arrives before auto-reversal? Both are not documented (searched: current UPG Callback, Verify and flow index). [src: https://www.mydigipay.com/developers/docs/upg/]
- Is there a merchant-specific BNPL eligibility or payment-method restriction interface, and does it require national code? It is not documented (searched: current UPG service list and ticket fields; multipay purchase). [src: https://www.mydigipay.com/developers/docs/upg/] [secondary: https://raw.githubusercontent.com/shetabit/multipay/master/src/Drivers/Digipay/Digipay.php]
- Which sandbox host, test credentials and scenarios are provisioned for merchant integration? They are not documented (searched: current UPG infrastructure and OAuth). [src: https://www.mydigipay.com/developers/docs/upg/]
- Confirm the basket rules, merchant-specific minimum and maximum amounts, refund cutoffs, Delivery deadline and payout timing. These are not documented (searched: UPG ticket, Verify, Delivery, Refund and Refund Inquiry). [src: https://www.mydigipay.com/developers/docs/upg/]
- Confirm if the legacy manual reverse and refund configuration routes still apply to this merchant. They are not documented (searched: current UPG service list and multipay). [src: https://www.mydigipay.com/developers/docs/upg/] [secondary: https://raw.githubusercontent.com/shetabit/multipay/master/src/Drivers/Digipay/Digipay.php]
- Confirm which amount or ID fields vary for Credit Card and which refund type is valid for it. Credit Card appears in Callback type codes but its refund type is not documented (searched: UPG Callback, Verify and Refund type tables). [src: https://www.mydigipay.com/developers/docs/upg/]
- The guide links a Digipay-distributed WordPress plugin. Plugin internals and independent SDK corroboration: not documented (searched: official UPG downloads, linked WordPress archive and public WordPress/GitHub listings). The archive was inaccessible from this session. [src: https://www.mydigipay.com/developers/docs/upg/] [secondary: https://www.mydigipay.com/api/website/proxy/get-file/public/2026/10/wp-digipay-V1.7.2.zip]

## 12. Sources

| Role | URL | Accessed |
|---|---|---|
| Primary | <https://www.mydigipay.com/developers/docs/upg/> — official UPG merchant guide covering Credit, BNPL and Wallet | 2026-12-12 |
| Primary | <https://merchant.mydigipay.com/> — merchant portal linked by the UPG guide | 2026-12-12 (link checked in guide) |
| Primary | <https://www.mydigipay.com/academy/faq/> — Business Academy merchant FAQ covering enrollment, available rails and commercial settlement terms | 2026-12-12 |
| Primary | <https://www.mydigipay.com/academy/%D9%85%D8%AD%D8%A7%D8%B3%D8%A8%D8%A7%D8%AA-%D9%88%D8%A7%D8%B1%DB%8C%D8%B2-%D9%88%D8%AC%D9%87-%D8%AF%DB%8C%D8%AC%DB%8C%E2%80%8C%D9%BE%DB%8C-%D8%A8%D9%87-%D8%AD%D8%B3%D8%A7%D8%A8-%D9%81%D8%B1%D9%88/> — Business Academy merchant payout calculation | 2026-12-12 |
| Secondary | <https://www.mydigipay.com/api/website/proxy/get-file/public/2026/10/wp-digipay-V1.7.2.zip> — Digipay-distributed WordPress plugin, linked by guide | 2026-12-12 (archive fetch attempted) |
| Secondary | <https://raw.githubusercontent.com/shetabit/multipay/master/src/Drivers/Digipay/Digipay.php> — multipay Digipay driver | 2026-12-12 |
| Secondary | <https://github.com/mortexafarhadi/django-iranian-payment/blob/main/docs/gateways/digipay.md> — experimental Django integration, UAT host lead | 2026-12-12 |
