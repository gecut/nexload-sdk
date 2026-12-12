# SnappPay gateway reference

- Slug: `snapppay` · Kind: BNPL
- Researched: 2026-12-12 · Primary docs: https://academy.snapppay.ir/self-cms/ (Self-CMS guide, header "revision 2.1", last changelog row 2.0 dated 2026-01-19), https://github.com/backendprogramer/laravel-snapp-pay/blob/main/resources/documents/SnappPay%20Rest%20API%20document-%20Installment%20service%20_Fa.pdf (provider REST PDF rev 1.7, 2022-09-20, mirrored in a third-party repo) · API version: URL path `v1`; Self-CMS 2.1, REST 1.7 [src: https://academy.snapppay.ir/self-cms/] [src: https://github.com/backendprogramer/laravel-snapp-pay/blob/main/resources/documents/SnappPay%20Rest%20API%20document-%20Installment%20service%20_Fa.pdf]

Source rule. Self-CMS 2.1 is the current provider guide and wins over REST 1.7 where they differ. The REST PDF supplies JSON examples, the error table and field lists that Self-CMS prose omits. `shetabit/multipay` is `[secondary]`.

## 1. Summary

Flow: OAuth token (password grant) -> `eligible` -> `token` (cart, returns `paymentToken` + `paymentPageUrl`) -> redirect customer -> customer returns by POST form to `returnURL` -> `verify` (once) -> `settle` (mandatory) -> later `cancel` (full) or `update` (lower amount). [src: https://academy.snapppay.ir/self-cms/]
Wire unit: IRR (rial), whole integers. [src: https://academy.snapppay.ir/self-cms/]
Gotcha: callback is a POST carrying merchant `transactionId`, not `paymentToken`. Missing `verify` makes SnappPay refund the customer and set the order `REVERT`. `settle` is mandatory after `verify`, and Self-CMS says do not cache the JWT. [src: https://academy.snapppay.ir/self-cms/]

## 2. Environments

- Production base URL: `https://api.snapppay.ir`. The activation guide shows it under "API address" as the endpoint for all installment requests, but also labels it an example and tells merchants to use the Production Base URL on their Technical Access page. Treat it as the likely default and confirm per merchant. [src: https://academy.snapppay.ir/2026/04/21/activation/] [src: https://academy.snapppay.ir/2026/06/06/snapppay-gateway-tech-guide/]
- The REST PDF uses the placeholder `https://{url}`. Self-CMS lists only relative paths. [src: https://github.com/backendprogramer/laravel-snapp-pay/blob/main/resources/documents/SnappPay%20Rest%20API%20document-%20Installment%20service%20_Fa.pdf] [src: https://academy.snapppay.ir/self-cms/]
- Sandbox (Stage): SnappPay provisions Stage first; production follows pre-demo and demo approval. Public Stage host: not documented (searched: Self-CMS, activation guide, technical-access guide). `shetabit/multipay` defaults to `https://fms-gateway-staging.apps.public.teh-1.snappcloud.io` [secondary: https://github.com/shetabit/multipay/blob/master/config/payment.php]. Confirm with SnappPay.
- Stage test credentials and fixtures: not documented (searched: Self-CMS, FAQ, technical-access guide, shetabit config; shetabit values are placeholders).
- Sandbox switch: by base URL and issued credentials only; no flag documented.
- Stage eligibility test limits: `eligible` returns false below 4,000 IRT (40,000 IRR) and above 10,000,000 IRT (100,000,000 IRR). The FAQ gives only toman. Production limits: not documented. [src: https://academy.snapppay.ir/self-cms/]
- IP allowlist: caller IP must be allowlisted for every call including OAuth, else "Access Denied". Maximum 3 active IPs. [src: https://academy.snapppay.ir/self-cms/] [src: https://academy.snapppay.ir/2026/04/21/activation/]
- `returnURL` must be HTTPS, POST-capable and match the base address registered at activation. [src: https://academy.snapppay.ir/2026/04/21/activation/] [src: https://academy.snapppay.ir/self-cms/]

## 3. Credentials

Source: merchant portal, Technical Development -> Technical Access. Portal `Report-Username`/`Report-Password` are for portal login only. Client Secret and Password are hidden, shown once on regeneration; regenerating invalidates the old value. [src: https://academy.snapppay.ir/2026/04/21/activation/] [src: https://academy.snapppay.ir/2026/06/06/snapppay-gateway-tech-guide/]

| Field | Format | Secret | Notes |
|---|---|---|---|
| `baseUrl` | HTTPS URL | no | Production Base URL from Technical Access [src: https://academy.snapppay.ir/2026/06/06/snapppay-gateway-tech-guide/] |
| `clientId` | non-empty string | no | OAuth Basic username [src: https://academy.snapppay.ir/2026/06/06/snapppay-gateway-tech-guide/] |
| `clientSecret` | non-empty string | yes | OAuth Basic password [src: https://academy.snapppay.ir/2026/06/06/snapppay-gateway-tech-guide/] |
| `username` | non-empty string | merchant-sensitive | OAuth form field; may end with `-report` per tech guide [src: https://academy.snapppay.ir/2026/06/06/snapppay-gateway-tech-guide/] |
| `password` | non-empty string | yes | OAuth form field [src: https://academy.snapppay.ir/2026/06/06/snapppay-gateway-tech-guide/] |

Length and character rules: not documented (searched: Self-CMS, REST 1.7). Non-empty is an adapter choice. Field names match [secondary: https://raw.githubusercontent.com/shetabit/multipay/master/src/Drivers/SnappPay/SnappPay.php].

## 4. Authentication

- Token: `POST /api/online/v1/oauth/token`, `Content-Type: application/x-www-form-urlencoded`, header `Authorization: Basic base64(clientId:clientSecret)`. Form: `grant_type=password`, `scope=online-merchant`, `username`, `password`. [src: https://github.com/backendprogramer/laravel-snapp-pay/blob/main/resources/documents/SnappPay%20Rest%20API%20document-%20Installment%20service%20_Fa.pdf] [secondary: https://raw.githubusercontent.com/shetabit/multipay/master/src/Drivers/SnappPay/SnappPay.php]
- Response (top-level, not enveloped): `access_token`, `token_type` ("bearer"), `expires_in` (3600), `scope`, `iat`, `jti`. [src: https://github.com/backendprogramer/laravel-snapp-pay/blob/main/resources/documents/SnappPay%20Rest%20API%20document-%20Installment%20service%20_Fa.pdf]
- All other calls: `Authorization: Bearer <access_token>`. [src: https://academy.snapppay.ir/self-cms/]
- Lifetime 3600 s. Self-CMS 2.1 says explicitly not to cache the JWT. REST 1.7 only says request a new token after expiry. Reference trusts Self-CMS (current). `conflict: resolved` with design's general OAuth caching assumption; see section 13. Adapter default: fetch a token per operation, or cache only briefly and re-fetch once on HTTP 401 / `1003`. [src: https://academy.snapppay.ir/self-cms/]
- No refresh-token grant documented (searched: Self-CMS, REST 1.7). OAuth error body: not documented; FAQ names "Access Denied" (IP) and "Unauthorized" (Basic encoding, credentials, method/endpoint). [src: https://academy.snapppay.ir/self-cms/]
- shetabit token timeout 10 s. [secondary: https://raw.githubusercontent.com/shetabit/multipay/master/src/Drivers/SnappPay/SnappPay.php]

## 5. Money

- Wire unit IRR for `amount`, `discountAmount`, `externalSourceAmount`, `shippingAmount`, `taxAmount`, `totalAmount`, item `amount`, eligibility `amount`, callback `amount`. [src: https://academy.snapppay.ir/self-cms/] [src: https://github.com/backendprogramer/laravel-snapp-pay/blob/main/resources/documents/SnappPay%20Rest%20API%20document-%20Installment%20service%20_Fa.pdf]
- Send whole-rial integers (examples are integers; fractional handling not documented, searched: Self-CMS, REST 1.7). shetabit converts toman to rial. [secondary: https://raw.githubusercontent.com/shetabit/multipay/master/config/payment.php]
- Min/max in production: not documented. Stage test limits in section 2.
- Merchant-side fee: no surcharge field. `discountAmount` and `externalSourceAmount` reduce the payable total. The FAQ requires the installment item price to be at or below the cash price. [src: https://academy.snapppay.ir/2026/04/20/faq/] [src: https://academy.snapppay.ir/self-cms/]

## 6. Operations

Envelope for merchant calls after OAuth: success HTTP 2xx `{"successful":true,"response":{...}}`; failure HTTP 4xx/5xx `{"successful":false,"errorData":{"errorCode":<int>,"message":"","data":null}}`. Do not rely on HTTP status alone. [src: https://github.com/backendprogramer/laravel-snapp-pay/blob/main/resources/documents/SnappPay%20Rest%20API%20document-%20Installment%20service%20_Fa.pdf] [secondary: https://raw.githubusercontent.com/shetabit/multipay/master/src/Drivers/SnappPay/SnappPay.php]

### 6.1 OAuth token
See section 4. Example:
```
POST /api/online/v1/oauth/token
Authorization: Basic <base64(clientId:clientSecret)>
Content-Type: application/x-www-form-urlencoded

grant_type=password&scope=online-merchant&username=U&password=P
```
```json
{"access_token":"JWT","token_type":"bearer","expires_in":3600,"scope":"online-merchant","iat":1645369630,"jti":"ID"}
```
Idempotency: each call issues a token; invalidation of older tokens not documented. [src: https://github.com/backendprogramer/laravel-snapp-pay/blob/main/resources/documents/SnappPay%20Rest%20API%20document-%20Installment%20service%20_Fa.pdf]

### 6.2 Eligibility
`GET /api/online/offer/v1/eligible`, query, no body. Read, idempotent. Recheck on every price change; installment amounts must not be computed any other way. Show the returned title and description unchanged; hide the option when `eligible` is false; do not hard-code the texts. Treat timeout or error as unavailable. [src: https://academy.snapppay.ir/self-cms/]

| Query | Type | Req | Meaning |
|---|---|---|---|
| `amount` | number | yes | Proposed payable, IRR |
| `paymentMethodTypes` | enum array | no | `POSTPAID`, `INSTALLMENT`, `FINANCING`; omit or empty = all active methods. Array encoding: not documented |

Response: `response.eligible` (bool), `response.titleMessage` (string), `response.description` (string). Current guide calls the title `title`; third-party SDK accepts both `titleMessage` and `title_message` [secondary: https://raw.githubusercontent.com/eamirgh/snapp-pay-laravel/master/src/DTOs/EligibilityResult.php]. Confirm wire key. Changelog 2.0 added a "payment list" to eligible and token (shape not documented). [src: https://academy.snapppay.ir/self-cms/] [src: https://github.com/backendprogramer/laravel-snapp-pay/blob/main/resources/documents/SnappPay%20Rest%20API%20document-%20Installment%20service%20_Fa.pdf]
```
GET /api/online/offer/v1/eligible?amount=1000000
{"successful":true,"response":{"eligible":true,"titleMessage":"TITLE","description":"DESC"}}
```
Whether customer is considered: not documented; request has only amount and method types.

### 6.3 Create payment token
`POST /api/online/payment/v1/token`, JSON. [src: https://academy.snapppay.ir/self-cms/]

| Field | Type | Req | Meaning |
|---|---|---|---|
| `amount` | int IRR | yes | Sum of cart totals minus `discountAmount` minus `externalSourceAmount` |
| `discountAmount` | int IRR | yes (2.1; optional in REST 1.7) | Total discount. Send `0` |
| `externalSourceAmount` | int IRR | yes (2.1; optional in 1.7) | Amount paid from an external source. Send `0` |
| `mobile` | string | yes (2.1; optional in 1.7) | Customer mobile. Format not documented; shetabit rewrites leading `0` to `+98` [secondary: https://raw.githubusercontent.com/shetabit/multipay/master/src/Drivers/SnappPay/SnappPay.php] |
| `returnURL` | URL | yes | HTTPS POST callback matching registered base address |
| `transactionId` | string | yes | Merchant id, unique per purchase and per open checkout tab. 5 to 10 digits; above 10 characters it must include a letter. Max length and full charset not documented |
| `cartList` | array | yes | Below |
| `forcedPaymentMethodTypes` | enum array | cond. | `POSTPAID`, `INSTALLMENT`, `FINANCING`. Needs provider activation; mandatory for month-end payment |
| `paymentMethodTypeDto` | string | legacy | REST 1.7 and shetabit send `INSTALLMENT`. Replaced by `forcedPaymentMethodTypes` in 2.1; whether still accepted: not documented. Do not send for new integrations unless Stage requires it |

`cartList[]`: `cartId` (required, integer in example; legacy table typo `cardId`), `cartItems` (required array), `isShipmentIncluded` (bool, shipping already inside item amounts), `isTaxIncluded` (bool), `shippingAmount` (add only when not included), `taxAmount` (add only when not included), `totalAmount` (required) = sum(count x item amount) + excluded shipping + excluded tax.
`cartItems[]`: `id` (required), `name` (required), `category` (required string; vocabulary not documented), `count` (required, positive int), `amount` (required; unit price per the cart formula), `commissionType` (optional positive int; Self-CMS suggests `100` for stores with few categories, otherwise the merchant's contracted category code; absent from the 2.1 parameter table). [src: https://academy.snapppay.ir/self-cms/] [src: https://github.com/backendprogramer/laravel-snapp-pay/blob/main/resources/documents/SnappPay%20Rest%20API%20document-%20Installment%20service%20_Fa.pdf] [src: https://academy.snapppay.ir/2026/03/03/%D8%A7%D9%81%D8%B2%D9%88%D9%86%D9%87-%D9%81%D8%B9%D8%A7%D9%84%D8%B3%D8%A7%D8%B2%DB%8C-%D8%AF%D8%B1%DA%AF%D8%A7%D9%87-%D8%A7%D9%82%D8%B3%D8%B7%DB%8C-%D8%A7%D8%B3%D9%86%D9%BE%D9%BE/]
```json
{"amount":1000000,"discountAmount":0,"externalSourceAmount":0,"mobile":"+989000000000",
 "returnURL":"https://merchant.example/payment/callback","transactionId":"12345",
 "cartList":[{"cartId":1,"totalAmount":1000000,"cartItems":[{"id":1,"name":"Item","category":"Goods","count":1,"amount":1000000,"commissionType":100}]}]}
```
Response: `{"successful":true,"response":{"paymentToken":"...","paymentPageUrl":"https://..."}}`. Store `paymentToken` (the adapter `authority`); it is unique per request and needed for every later call. [src: https://github.com/backendprogramer/laravel-snapp-pay/blob/main/resources/documents/SnappPay%20Rest%20API%20document-%20Installment%20service%20_Fa.pdf]
Idempotency: duplicate `transactionId` gives HTTP 409 `1008`. Whether a retry returns the same token, token TTL, and lookup by `transactionId`: not documented (searched: Self-CMS, REST 1.7).

### 6.4 Redirect
Navigate the browser to `paymentPageUrl`; shetabit uses GET and keeps its query string [secondary: https://raw.githubusercontent.com/shetabit/multipay/master/src/Drivers/SnappPay/SnappPay.php]. Reopen behaviour and checkout expiry: not documented (searched: Self-CMS, REST 1.7).

### 6.5 Callback
`POST <returnURL>` from the browser. See section 7.

### 6.6 Verify
`POST /api/online/payment/v1/verify`, JSON `{"paymentToken":"..."}`. Response `{"successful":true,"response":{"transactionId":"12345"}}`. Call once per attempt even if the return URL is hit repeatedly. Must be called within a limited, unspecified time, else SnappPay refunds the customer and the order becomes `REVERT`. Behaviour of a second call: not documented. Error `1011` for invalid state. [src: https://academy.snapppay.ir/self-cms/] [src: https://github.com/backendprogramer/laravel-snapp-pay/blob/main/resources/documents/SnappPay%20Rest%20API%20document-%20Installment%20service%20_Fa.pdf]
Client timeout 30 s (Self-CMS; shetabit uses 60 s). After timeout call Status: `VERIFY` -> call Settle; `PENDING` -> call Verify again; anything else -> treat as failed. [src: https://academy.snapppay.ir/self-cms/] [secondary: https://raw.githubusercontent.com/shetabit/multipay/master/src/Drivers/SnappPay/SnappPay.php]

### 6.7 Settle (confirm)
`POST /api/online/payment/v1/settle`, JSON `{"paymentToken":"..."}`; same response shape. Mandatory for every order that reached verify; finalizes the purchase; `revert` is impossible afterwards. Deadline: not documented (searched: Self-CMS, REST 1.7). If settle returns false or no response, call Status: `VERIFY` -> retry Settle; `SETTLE` -> final. Duplicate-call response: not documented. Error `1011` for wrong state. [src: https://academy.snapppay.ir/self-cms/] [src: https://github.com/backendprogramer/laravel-snapp-pay/blob/main/resources/documents/SnappPay%20Rest%20API%20document-%20Installment%20service%20_Fa.pdf]

### 6.8 Revert (reverse before settle)
`POST /api/online/payment/v1/revert`, JSON `{"paymentToken":"..."}`; same response shape. Returns the debited amount when the purchase succeeded but cannot be fulfilled (for example stock out). Not possible after settle. Self-CMS section on Revert says no implementation is needed unless SnappPay support requests it, while the callback section says call Revert on `FAILED`. `conflict: unresolved` between those two sentences; see section 11. Do not use timeout-driven reversal as a standard path. Duplicate behaviour: not documented. [src: https://academy.snapppay.ir/self-cms/] [src: https://github.com/backendprogramer/laravel-snapp-pay/blob/main/resources/documents/SnappPay%20Rest%20API%20document-%20Installment%20service%20_Fa.pdf]

### 6.9 Status inquiry
`GET /api/online/payment/v1/status?paymentToken=<url-encoded token>`. Response `response.transactionId`, `response.status` (`SETTLE` | `CANCEL` | `VERIFY` | `PENDING` | `REVERT`), `response.amount` (IRR; added in revision 1.8; presence in every state not documented). Read, idempotent. Poll interval and retention: not documented. [src: https://academy.snapppay.ir/self-cms/] [src: https://github.com/backendprogramer/laravel-snapp-pay/blob/main/resources/documents/SnappPay%20Rest%20API%20document-%20Installment%20service%20_Fa.pdf]
```json
{"successful":true,"response":{"transactionId":"12345","status":"SETTLE","amount":1000000}}
```

### 6.10 Cancel (full, after settle)
`POST /api/online/payment/v1/cancel`, JSON `{"paymentToken":"..."}`. Voids the whole settled order. Implementation mandatory; irreversible, so get admin approval first. No amount argument. Whether it works before settle (use `revert`), duplicate behaviour, refund timing: not documented. After an ambiguous result, Status reports `CANCEL`. [src: https://academy.snapppay.ir/self-cms/] [src: https://github.com/backendprogramer/laravel-snapp-pay/blob/main/resources/documents/SnappPay%20Rest%20API%20document-%20Installment%20service%20_Fa.pdf]

### 6.11 Update (partial, after settle)
`POST /api/online/payment/v1/update`, JSON. Settled orders only. `amount` must be strictly lower than the order total (the first installment is already paid). Remove fully removed products from `cartItems`. Mandatory for multi-item stores; irreversible; admin approval first. [src: https://academy.snapppay.ir/self-cms/]

| Field | Type | Req | Meaning |
|---|---|---|---|
| `paymentToken` | string | yes | Settled token |
| `amount` | int IRR | yes | New total, lower than the order total |
| `cartList` | array | yes | Full remaining cart, same shape as 6.3 |
| `discountAmount` | int IRR | REST 1.7 optional | Revised discount; current requiredness not documented, newer SDK always sends it [secondary: https://raw.githubusercontent.com/eamirgh/snapp-pay-laravel/master/src/DTOs/UpdateOrderRequest.php] |
| `externalSourceAmount` | int IRR | REST 1.7 optional | Same |
| `paymentMethodTypeDto` | string | REST 1.7 yes | Legacy `INSTALLMENT`; newer SDK omits it. Confirm on Stage |

Response `{"successful":true,"response":{"transactionId":"12345"}}`. Repeated updates (compare against original or current total) and deadlines: not documented. [src: https://github.com/backendprogramer/laravel-snapp-pay/blob/main/resources/documents/SnappPay%20Rest%20API%20document-%20Installment%20service%20_Fa.pdf]

### 6.12 Refund
No standalone refund endpoint (searched: Self-CMS, REST 1.7, shetabit). Value returns through `revert` (before settle), `cancel` (full, after settle) or `update` (partial, after settle).

## 7. Callback

Browser POST form to `returnURL`; exact form media type not documented. [src: https://academy.snapppay.ir/self-cms/]

| Field | Meaning |
|---|---|
| `transactionId` | Merchant id from the token request. Map back to the stored `paymentToken`; the callback carries no token |
| `state` | `OK`: call verify (or revert if undeliverable). `FAILED`: checkout failed |
| `amount` | IRR amount; a hint only |

Trust only server-side results: call `verify`, then `status`, and compare `transactionId` and `amount`. No signature or HMAC documented. Distinct customer-cancel signal: not documented (searched: Self-CMS, REST 1.7). The callback can fire repeatedly; verify once. [src: https://academy.snapppay.ir/self-cms/] [src: https://github.com/backendprogramer/laravel-snapp-pay/blob/main/resources/documents/SnappPay%20Rest%20API%20document-%20Installment%20service%20_Fa.pdf]

## 8. Status and error codes

Persian messages: none documented; `errorData.message` is runtime free text. Mappings are adapter decisions.

| Signal | Code | Meaning | Outcome |
|---|---|---|---|
| Callback | `OK` | Checkout finished, verify needed | pending |
| Callback | `FAILED` | Checkout failed | failed |
| Status | `PENDING` | Verification still pending | pending |
| Status | `VERIFY` | Verified, awaiting settle | pending (settle next); `already-verified` for the verify step |
| Status | `SETTLE` | Purchase final | paid (after id and amount match) |
| Status | `CANCEL` | Settled purchase cancelled | cancelled |
| Status | `REVERT` | Reversed before settle (includes missed verify) | cancelled |
| HTTP 500 / `1000` | Internal server error, all services | retryable (reconcile writes via Status) |
| HTTP 401 / `1003` | Invalid token, all services | retryable (fresh JWT once) |
| HTTP 409 / `1008` | Transaction duplicated, Token | failed for a new attempt; pending when reconciling an uncertain original |
| HTTP 400 / `1011` | Invalid transaction status, Verify/Settle/Revert (PDF typo "Invaid") | query Status; `already-verified` if `VERIFY`/`SETTLE`, else failed |
| HTTP 401 / `1013` | Venture (merchant) blocked, all services | failed |
| HTTP 400 / `400` | Generic envelope example, not enumerated | failed |
| Plain-text | "Access Denied" | IP not allowlisted (FAQ) | failed |
| Plain-text | "Unauthorized" | bad Basic header, credentials, method or endpoint (FAQ) | failed |

[src: https://github.com/backendprogramer/laravel-snapp-pay/blob/main/resources/documents/SnappPay%20Rest%20API%20document-%20Installment%20service%20_Fa.pdf] [src: https://academy.snapppay.ir/self-cms/]

## 9. BNPL specifics

- Eligibility: amount (+ optional method list) only, no customer id; rerun on each price change. [src: https://academy.snapppay.ir/self-cms/]
- Cart: `cartList` with `cartItems`; arithmetic in 6.3. Item `amount` is unit price. Shipping and tax are added only when not included. [src: https://academy.snapppay.ir/self-cms/]
- Fee or price difference: no field. Use `discountAmount` and `externalSourceAmount` for reductions; installment item price must not exceed the cash price. Negative-amount items: not documented. [src: https://academy.snapppay.ir/2026/04/20/faq/]
- Settle: mandatory after verify, no documented deadline. Verify must come within an unspecified limited period or the order reverts. [src: https://academy.snapppay.ir/self-cms/]
- Cancel (full) and update (strictly lower amount, remaining cart) are post-settle. Revert is pre-settle. [src: https://academy.snapppay.ir/self-cms/]
- Customer data: `mobile` required in 2.1; national code not part of the API. [src: https://academy.snapppay.ir/self-cms/]

## 10. Gotchas

1. Callback is a POST with `transactionId`, not the payment token. [src: https://academy.snapppay.ir/self-cms/]
2. Verify exactly once; recover from timeouts with Status, not blind retries. [src: https://academy.snapppay.ir/self-cms/]
3. Missed verify triggers automatic refund and `REVERT`. [src: https://academy.snapppay.ir/self-cms/]
4. Settle mandatory; revert impossible after it. [src: https://academy.snapppay.ir/self-cms/]
5. Update only lowers the total; cancel and update need admin approval and are irreversible. [src: https://academy.snapppay.ir/self-cms/]
6. Do not cache the JWT (current guide). [src: https://academy.snapppay.ir/self-cms/]
7. IP allowlist (max 3 IPs) and exact HTTPS callback URL; the per-attempt URL suffix needs Stage validation. [src: https://academy.snapppay.ir/2026/04/21/activation/]
8. `transactionId` is 5 to 10 digits (letter needed above 10). [src: https://academy.snapppay.ir/self-cms/]
9. 2.1 requires `discountAmount`, `externalSourceAmount`, `mobile`; shetabit and REST 1.7 treat them as optional. [src: https://academy.snapppay.ir/self-cms/]
10. shetabit verify returns without settling and uses a 60 s timeout; do not copy it. [secondary: https://raw.githubusercontent.com/shetabit/multipay/master/src/Drivers/SnappPay/SnappPay.php]
11. Amounts are rial; do not double-convert from shetabit's toman default. [secondary: https://raw.githubusercontent.com/shetabit/multipay/master/config/payment.php]
12. Log nothing sensitive: Basic header, JWT, payment token, mobile, checkout URLs.

## 11. Open questions

1. Verify deadline and settle deadline, and when each timer starts. Not documented.
2. Revert on `FAILED`: required or only on support request?
3. Per-merchant production base URL (is `https://api.snapppay.ir` universal?) and a public Stage host with test credentials.
4. Exact eligibility response key (`titleMessage` vs `title`), array encoding for `paymentMethodTypes`, and the 2.0 "payment list" shape.
5. Does the legacy `paymentMethodTypeDto` still work on token and update; update's current required fields; repeated updates.
6. Customer-cancel callback signal; callback content type; whether `amount` is always in Status.
7. Second verify/settle/cancel behaviour; token retry with the same `transactionId`.
8. Mobile format; production min/max; `commissionType` values; Persian error messages; full error catalog (Postman collection referenced in the FAQ).

## 12. Sources

Primary, accessed 2026-12-12:
- https://academy.snapppay.ir/self-cms/
- https://github.com/backendprogramer/laravel-snapp-pay/blob/main/resources/documents/SnappPay%20Rest%20API%20document-%20Installment%20service%20_Fa.pdf
- https://academy.snapppay.ir/2026/04/21/activation/
- https://academy.snapppay.ir/2026/06/06/snapppay-gateway-tech-guide/
- https://academy.snapppay.ir/2026/04/20/faq/
- https://academy.snapppay.ir/2026/03/03/%D8%A7%D9%81%D8%B2%D9%88%D9%86%D9%87-%D9%81%D8%B9%D8%A7%D9%84%D8%B3%D8%A7%D8%B2%DB%8C-%D8%AF%D8%B1%DA%AF%D8%A7%D9%87-%D8%A7%D9%82%D8%B3%D8%B7%DB%8C-%D8%A7%D8%B3%D9%86%D9%BE%D9%BE/

Secondary:
- https://raw.githubusercontent.com/shetabit/multipay/master/src/Drivers/SnappPay/SnappPay.php
- https://raw.githubusercontent.com/shetabit/multipay/master/config/payment.php
- https://github.com/shetabit/multipay/blob/master/config/payment.php
- https://raw.githubusercontent.com/eamirgh/snapp-pay-laravel/master/src/DTOs/EligibilityResult.php
- https://raw.githubusercontent.com/eamirgh/snapp-pay-laravel/master/src/DTOs/UpdateOrderRequest.php

## 13. Reconciliation log

| # | Conflict | Resolution | Settled by |
|---|---|---|---|
| 1 | Production host: sonnet "not documented", codex `https://api.snapppay.ir` | `https://api.snapppay.ir` documented as the API address, but page also calls it an example and defers to the merchant's Technical Access page. Kept as likely default, open question 3 | activation guide, tech guide (refetched) |
| 2 | Stage host: sonnet shetabit staging URL, codex same plus "not documented" | Same fact. Official Stage host not documented; shetabit URL marked secondary | Self-CMS, activation guide |
| 3 | `discountAmount`, `externalSourceAmount`, `mobile` optional (sonnet, REST 1.7) vs required (codex, Self-CMS 2.1) | Required, per current guide | Self-CMS (refetched) |
| 4 | `paymentMethodTypeDto: INSTALLMENT` (sonnet) vs `forcedPaymentMethodTypes` (codex) | 2.1 uses `forcedPaymentMethodTypes` (optional, activation-gated); legacy field kept as legacy, still-accepted status unresolved | Self-CMS |
| 5 | Status enum: sonnet only `VERIFY`, codex five values | `SETTLE`, `CANCEL`, `VERIFY`, `PENDING`, `REVERT`; `amount` added in 1.8 | Self-CMS (refetched); changelog 1.8 |
| 6 | JWT caching: sonnet "cache until expiry", codex "do not cache" | Do not cache; sonnet's caching advice dropped | Self-CMS (quote "do not cache the access token") |
| 7 | `transactionId` constraints: sonnet none, codex 5-10 digits | 5 to 10 digits, letter required above 10 | Self-CMS |
| 8 | Eligibility params: sonnet `amount` only, codex adds `paymentMethodTypes` | Added (optional) | Self-CMS |
| 9 | Item `amount` semantics: sonnet undocumented, codex unit price | Unit price (cart formula quantity x item amount) | Self-CMS |
| 10 | Verify timeout/recovery: sonnet shetabit 60 s, codex 30 s | 30 s, with Status recovery (`VERIFY`->settle, `PENDING`->verify, else failed) | Self-CMS |
| 11 | Settle deadline: both "not documented" | Confirmed not documented; Verify only has "limited period". Settle retry procedure added | Self-CMS |
| 12 | Revert: sonnet "use on FAILED and undeliverable", codex notes support-only | Kept both statements; page contradicts itself. `conflict: unresolved` | Self-CMS |
| 13 | Stage eligibility bounds: codex 4,000 IRT to 10,000,000 IRT (40,000 to 100,000,000 IRR) | FAQ gives toman only; rial values are derived (an intermediate extraction misstated them as 4 million and 10 billion IRR; the Persian quote is 4 thousand and 10 million toman) | Self-CMS FAQ (re-quoted) |
| 14 | `commissionType`: sonnet undocumented, codex `100` default | `100` suggested for few categories; absent from 2.1 parameter table | Self-CMS, WooCommerce guide |
| 15 | Credential regeneration, IP limit 3 | Added (codex only) | activation guide, tech guide |
| 16 | Status endpoint: sonnet no `amount`, codex `amount` | Added, from changelog 1.8 | Self-CMS |
| 17 | Cancel before settle: sonnet "use revert", codex post-settle | Post-settle only documented | Self-CMS |
| 18 | OAuth response citation | Sonnet and codex both cite REST 1.7 | PDF (not reopened; PDF binary unreachable via fetch tool) |

Operations union: OAuth, eligible, token, redirect, callback, verify, settle, revert, status, cancel, update, refund (none) = 12 subsections. Status codes union: 5 numeric error codes plus generic 400, 5 status values, 2 callback states.
