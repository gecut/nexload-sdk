# SnappPay gateway reference

- Slug: `snapppay` · Kind: BNPL
- Researched: 2026-12-12 · Primary docs: "SnappPay Rest API document - Installment service" (Persian PDF, revision 1.7, last change 2022-09-20), obtained from the mirror [src: https://github.com/backendprogramer/laravel-snapp-pay/blob/HEAD/resources/documents/SnappPay%20Rest%20API%20document-%20Installment%20service%20_Fa.pdf]. SnappPay's own site and merchant academy publish no API docs [src: https://academy.snapppay.ir/] [src: https://snapppay.ir] · API version: document rev 1.7; URL path version `v1`

Source note. The official merchant PDF is gated by SnappPay (merchants receive it on onboarding). The only copy found is a mirror inside a third-party Laravel package repo. The reference trusts its content as primary because it is the provider's own document (title page "Snapp! Pay", revision table, curl samples), but the mirror is not SnappPay-hosted and may be older than the current doc. Facts from `shetabit/multipay` are labelled `[secondary: ...]`. Anything in neither is marked `not documented`.

## 1. Summary

Flow: get OAuth token (password grant) -> `eligible` (optional but required by the doc before showing the option) -> `token` (cart list, returns `paymentToken` + `paymentPageUrl`) -> redirect customer -> customer returns by POST form to `returnURL` -> `verify` (exactly once) -> merchant delivers goods -> `settle` (final). Failure path: `revert` instead of `settle`. Post-settle: `cancel` and `update` (only to a lower amount).
Wire unit is IRR (Rial) for every amount field [src: PDF, "Currency: IRR"].
Biggest gotcha: skip `verify` within the (unspecified) time window and SnappPay automatically refunds the customer and sets the order `reverted`; `verify` must be called exactly once even when the return URL is hit several times; and after `settle`, `revert` is impossible [src: PDF, sections Verify and Settle/Revert].

## 2. Environments

- Production base URL: not documented (searched: official PDF rev 1.7, snapppay.ir, academy.snapppay.ir, shetabit driver). The PDF uses the placeholder `https://{url}`; the URL is issued to the merchant. [src: PDF, OAuth curl sample]
- Sandbox/staging base URL seen in shetabit's shipped config: `https://fms-gateway-staging.apps.public.teh-1.snappcloud.io` [secondary: https://raw.githubusercontent.com/shetabit/multipay/master/config/payment.php]. It is a staging gateway, not a documented public sandbox; confirm with SnappPay.
- How sandbox is enabled: not documented (searched: PDF, academy, shetabit). Environment is selected only by base URL and the credentials issued.
- Sandbox test credentials: not documented (searched: same).
- IP whitelist: the calling machine's IP must be whitelisted by SnappPay beforehand; unknown sources are not processed [src: PDF, security section]. Consequence: sandbox and prod calls only work from registered egress IPs (here: `apps/api`).
- `returnURL` domain must match the domain registered with SnappPay at merchant onboarding; mismatching requests are rejected [src: PDF, general flow section].

## 3. Credentials

Zod-schema candidates (names from the doc's OAuth call and corroborated by two integrations):

| Field | Format | Secret | Where obtained |
|---|---|---|---|
| `baseUrl` | https URL, no trailing slash | no | issued by SnappPay (not documented in PDF) |
| `clientId` | string | no (treat as secret-adjacent) | issued by SnappPay [src: PDF OAuth sample `{client_id}`] |
| `clientSecret` | string | yes | issued by SnappPay [src: PDF] |
| `username` | string | no | issued by SnappPay [src: PDF `{username}`] |
| `password` | string | yes | issued by SnappPay [src: PDF `{password}`] |

Field names `client_id`, `client_secret`, `username`/`user_name`, `password`, `base_url` match [secondary: https://packagist.org/packages/backendprogramer/snapp-pay] and [secondary: https://raw.githubusercontent.com/shetabit/multipay/master/src/Drivers/SnappPay/SnappPay.php]. Where the merchant obtains them (panel vs support ticket): not documented (searched: PDF, academy).

## 4. Authentication

- Every service call must carry a JWT in the `Authorization` header (`Bearer <access_token>`) [src: PDF, security section and page after OAuth sample]. `Bearer` scheme confirmed by [secondary: shetabit driver].
- Token endpoint: `POST /api/online/v1/oauth/token`, `Content-Type: application/x-www-form-urlencoded`, header `Authorization: Basic base64(client_id:client_secret)` [src: PDF].
- Body fields: `grant_type=password`, `scope=online-merchant`, `username`, `password` [src: PDF].
- Response sample: `{"access_token":"eyJhbGciOiJ...","token_type":"bearer","expires_in":3600,"scope":"online-merchant","iat":1645369630,"jti":"ogYjKGgZACeJ_Qc7Jb5e7v2AWWU"}` [src: PDF].
- Lifetime: `expires_in` 3600 in the sample (seconds, assumed). The doc says the token has limited validity and a new token must be requested after expiry [src: PDF].
- Refresh: no refresh token in the sample response; the doc says to request a new token (re-run the password grant). Adapter should cache until `iat + expires_in - skew`, and re-fetch once on HTTP 401 / errorCode `1003`.
- Timeout used by shetabit for the token call: 10 s [secondary: shetabit driver].

## 5. Money

- Wire unit: IRR (Rial) for `amount`, `discountAmount`, `externalSourceAmount`, `shippingAmount`, `taxAmount`, `totalAmount`, `cartItems[].amount`, and the eligibility `amount` query param [src: PDF "Currency: IRR"]. Adapter `unit: "IRR"`.
- Callback `amount` is also IRR [src: PDF, callback table].
- Integer rules, minimum, maximum amount: not documented (searched: PDF rev 1.7). Min/max eligibility is decided server-side by the `eligible` call.
- Types of numeric fields (int vs decimal): not documented (searched: PDF; samples show bare `0`). Send integers.
- Merchant-side fee: not documented as a field. See section 9 for the consistency constraints that apply to the cart. The doc states the installment method may be reflected in the merchant's sale price ("increase your selling rate") but defines no fee field [src: PDF intro].
- shetabit's config marks the currency as Toman and converts to Rial internally, which confirms the wire unit is Rial [secondary: https://raw.githubusercontent.com/shetabit/multipay/master/config/payment.php].

## 6. Operations

Common to all calls [src: PDF, "response envelope"]:
- Success (HTTP 2xx): `{"successful": true, "response": { ... }}`
- Failure (HTTP 4xx/5xx): `{"errorData": {"errorCode": <int>, "message": "", "data": null}, "successful": false}`
- JSON bodies, `Content-Type: application/json` on POST (shetabit sends it explicitly) [secondary: shetabit driver]. Bearer header on all but the OAuth call.
- shetabit treats a call as failed when HTTP status != 200 or `successful === false` [secondary: shetabit driver].

### 6.1 OAuth token
See section 4. `POST /api/online/v1/oauth/token`, form-urlencoded. Idempotency: each call issues a new token (not documented as invalidating older ones). Deadlines: n/a.

### 6.2 Eligibility
- `GET /api/online/offer/v1/eligible?amount=<IRR>` [src: PDF]
- Request: query `amount` (required, IRR). Bearer header.
- Response: `{"response":{"eligible":true,"titleMessage":"string","description":"string"},"successful":true}` [src: PDF].
- Use: if `eligible` is true show the SnappPay option; if false hide it. The doc says the method may be unavailable for a given purchase and that calling this is mandatory in the integration [src: PDF, "eligibility" section].
- Idempotent (read). Timeout used by shetabit: 10 s [secondary: shetabit driver]. The nexload spec says to treat timeout/error as "unavailable".
- Whether `eligible` considers the customer (no mobile is passed) or only the amount: not documented. The request carries only `amount`.

### 6.3 Payment token request
- `POST /api/online/payment/v1/token`, JSON [src: PDF].
- Request fields:

| Name | Type | Required | Constraints / meaning |
|---|---|---|---|
| `amount` | number | yes | Total purchase amount, IRR |
| `cartList` | array | yes | See cart table below |
| `discountAmount` | number | no | IRR |
| `externalSourceAmount` | number | no | IRR (added in doc rev 1.7; meaning not defined in the PDF) |
| `mobile` | string | no per PDF | User mobile. shetabit rewrites a leading `0` to `+98` [secondary: shetabit driver]. PDF format not documented |
| `paymentMethodTypeDto` | string | yes | Always `INSTALLMENT` |
| `returnURL` | string | yes | Where SnappPay sends the customer. Must match the whitelisted domain. The doc says SnappPay redirects the user with POST |
| `transactionId` | string | yes | Merchant's unique id per purchase; must be unique in the merchant system and differ on every purchase, even for a repeat customer |

- `cartList[]` fields: `cartId` (required, cart identifier), `cartItems` (required array), `isShipmentIncluded` (optional bool), `isTaxIncluded` (optional bool), `shippingAmount` (optional, IRR), `taxAmount` (optional, IRR), `totalAmount` (required, IRR) [src: PDF].
- `cartItems[]` fields: `id` (required, item id), `amount` (required, IRR), `category` (required, string), `count` (required, 1,2,3,...), `name` (required), `commissionType` (optional, 1,2,3,...; added in rev 1.7, meaning of values not documented) [src: PDF].
- Request example [src: PDF]:

```json
{ "amount": 0,
  "cartList": [ { "cartId": 0,
    "cartItems": [ { "amount": 0, "category": "string", "count": 0, "id": 0, "name": "string", "commissionType": 0 } ],
    "isShipmentIncluded": true, "isTaxIncluded": true, "shippingAmount": 0, "taxAmount": 0, "totalAmount": 0 } ],
  "discountAmount": 0, "externalSourceAmount": 0, "mobile": "string",
  "paymentMethodTypeDto": "INSTALLMENT", "returnURL": "string", "transactionId": "string" }
```
- Response: `{"response":{"paymentToken":"string","paymentPageUrl":"string"},"successful":true}` [src: PDF]. The doc: redirect the customer to `paymentPageUrl`.
- The `paymentToken` is unique per request and must be stored and sent in all later calls [src: PDF].
- Idempotency: duplicate `transactionId` returns HTTP 409, errorCode `1008` "Transaction is duplicated" [src: PDF, error table]. Hence a retry after a timeout must reuse the stored attempt, not resend blindly; behaviour of the retry (does it return the same token?) is not documented.
- shetabit generates a 20-char `transactionId` when none is given; it rejects a missing `cartList` before the call [secondary: shetabit driver].

### 6.4 Redirect
`302`/navigation to `paymentPageUrl`. shetabit parses the URL's query string and submits it as a GET redirect form [secondary: shetabit driver], so `paymentPageUrl` carries query params; a plain GET navigation to the full URL is the documented behavior [src: PDF].

### 6.5 Callback
See section 7.

### 6.6 Verify
- `POST /api/online/payment/v1/verify`, JSON body `{"paymentToken":"string"}` [src: PDF].
- Response: `{"response":{"transactionId":"string"},"successful":true}` [src: PDF].
- Must be called when the callback reports success and the goods/service can be provided, within a limited time (length not documented). Not calling it refunds the customer's deducted amount automatically and sets the SnappPay-side order to `reverted` [src: PDF].
- Idempotency: the merchant must call verify exactly one time, even if the return URL is hit multiple times [src: PDF]. Behavior of a second call: not documented (searched: PDF); the adapter must guard itself (the nexload attempt lock already does).
- Errors: invalid transaction status -> HTTP 400 `1011` (Verify, Settle, Revert) [src: PDF].
- shetabit uses a 60 s timeout. On a connection exception it calls `status` and treats status `VERIFY` as success, else raises a timeout error [secondary: shetabit driver]. Adapter should copy this recovery.

### 6.7 Settle
- `POST /api/online/payment/v1/settle`, JSON `{"paymentToken":"string"}` [src: PDF].
- Response: `{"response":{"transactionId":"string"},"successful":true}` [src: PDF].
- Final step of a successful purchase, to be called after a successful `verify`. After settle the purchase is final on both sides and `revert` is no longer possible [src: PDF].
- Settle deadline: not documented (searched: PDF rev 1.7). The doc gives no time bound but flow requires verify then settle in the same flow; the spec says "verify includes the mandatory settle".
- Idempotency: not documented. Errors: `1011` for wrong state.

### 6.8 Revert
- `POST /api/online/payment/v1/revert`, JSON `{"paymentToken":"string"}` [src: PDF].
- Response: `{"response":{"transactionId":"string"},"successful":true}` [src: PDF].
- Use when the callback was successful (or `FAILED`) but the merchant cannot deliver (for example stock exhausted); refunds the amount deducted from the customer. Not possible once the transaction reached `settle` [src: PDF]. For callback `state=FAILED` the doc says to call revert to revert the transaction.
- The doc tells merchants to call `revert` instead of leaving time to elapse, and not to rely on timeout-driven reversal as a standard approach [src: PDF].
- Idempotency: not documented. Errors: `1011`.

### 6.9 Status inquiry
- `GET /api/online/payment/v1/status?paymentToken=<token>` [src: PDF].
- Response: `{"response":{"transactionId":"string","status":"string"},"successful":true}` [src: PDF].
- The set of `status` values is not documented in the PDF (searched: PDF rev 1.7 full text). Only `VERIFY` is seen, in [secondary: shetabit driver verify recovery]. Treat unknown values as `pending` and log them.
- Idempotent (read); usable at any stage per the doc ("each of the previous steps").

### 6.10 Cancel
- `POST /api/online/payment/v1/cancel`, JSON `{"paymentToken":"string"}` [src: PDF].
- Response: `{"response":{"transactionId":"string"},"successful":true}`.
- For a transaction already in `settle` state that must be cancelled after the purchase completed [src: PDF]. Whether cancel also works before settle: not documented (before settle use `revert`).
- Refund timing and idempotency: not documented.

### 6.11 Update
- `POST /api/online/payment/v1/update`, JSON [src: PDF].
- Request: `amount` (required, IRR, the new total), `cartList` (required, same shape as 6.3), `discountAmount` (opt), `externalSourceAmount` (opt), `paymentMethodTypeDto` (required, `INSTALLMENT`), `paymentToken` (required) [src: PDF].
- Response: `{"response":{"transactionId":"string"},"successful":true}`.
- Used for a transaction in `settle` state when the amount or cart items change. The customer already paid the first installment at the bank gateway, so the new amount must be lower than the original [src: PDF]. Increasing is not supported.
- Idempotency: not documented. Whether successive updates are cumulative or each replaces the cart: not documented; send the full remaining cart each time (the nexload spec does the same).

### 6.12 Refund
No separate refund endpoint. Refund is `revert` (before settle), `cancel` (full, after settle) or `update` with a lower amount (partial, after settle). The `refund` capability of the nexload adapter maps onto those.

## 7. Callback

- The customer's browser is sent to the `returnURL` you gave in the token request as a **POST form** [src: PDF, "returnURL ... (should be post)" and general-flow section]. Server must accept `application/x-www-form-urlencoded` POST (nexload's `parseCallback(request)` must read form data, not query).
- Fields [src: PDF, Verify section table]:

| Name | Values | Meaning |
|---|---|---|
| `transactionId` | merchant id | The `transactionId` sent in the token request |
| `state` | `OK` / `FAILED` | `OK`: purchase done; call `verify` (deliverable) or `revert` (not deliverable). `FAILED`: purchase failed; call `revert` to close it |
| `amount` | number (IRR) | Amount of the purchase |

- The callback carries `transactionId`, not `paymentToken`. The adapter must map `transactionId` back to the stored `paymentToken` (the attempt id is already in the callback URL path in the nexload design). A customer-cancel signal distinct from `FAILED`: not documented (searched: PDF).
- Trust: callback values are only hints. Confirm via `verify` (and optionally `status`). Compare `amount` with the attempt's payable amount.
- Callback may fire several times; verify only once [src: PDF].
- The callback has no signature or HMAC documented.

## 8. Status and error codes

Error body: `errorData.errorCode` (int), `message`, `data` [src: PDF]. The doc's full error table (only 5 codes):

| HTTP | errorCode | Meaning (doc note) | Services | Persian message | Adapter outcome |
|---|---|---|---|---|---|
| 500 | 1000 | Server internal error | All | not documented | retryable |
| 401 | 1003 | Invalid token | All | not documented | retryable (re-fetch OAuth token once, then fail) |
| 409 | 1008 | Transaction is duplicated | Token | not documented | failed for a new attempt; if retry of same attempt: pending (reconcile via status) |
| 400 | 1011 | Invalid transaction status (note: "Invaid" in the PDF) | Verify, Settle, Revert | not documented | already-verified if status shows `VERIFY`/settled; else failed |
| 401 | 1013 | Venture is blocked | All | not documented | failed (non-retryable, alert merchant) |

Callback `state`:

| Value | Meaning | Outcome |
|---|---|---|
| `OK` | Purchase done at SnappPay, awaiting verify | pending until verify, then paid |
| `FAILED` | Purchase failed; call revert | failed |

Status endpoint values: only `VERIFY` seen [secondary: shetabit driver]; others not documented (searched: PDF). Map `VERIFY` -> paid-pending-settle, unknown -> pending.

Persian messages: the doc lists none; `errorData.message` is free text returned by the server and shetabit surfaces it, with its own Persian fallbacks (`خطا در هنگام تایید تراکنش`, `خطا در status تراکنش`, `خطا در بروزرسانی تراکنش رخ داده است.`) [secondary: shetabit driver]. Other HTTP 4xx (e.g. validation 400) carry `errorCode` equal to the HTTP code in the doc's sample (`"errorCode": 400`) but are not enumerated.

## 9. BNPL specifics

- Eligibility: `GET eligible?amount=<IRR>` before showing the option (section 6.2); response includes `titleMessage` and `description` strings to display.
- Cart: `cartList` is mandatory; since rev 1.3 `cartList`, `totalAmount` and `cartItems` are required [src: PDF revision table]. Each cart has `cartId`, `totalAmount`, items with `id`, `name`, `category`, `count`, `amount`, optional `commissionType`. Optional `shippingAmount`, `taxAmount`, `isShipmentIncluded`, `isTaxIncluded` per cart.
- Whether item `amount` is a unit price or line total: not documented (searched: PDF). shetabit only converts it to Rial [secondary: shetabit driver]. Confirm in sandbox.
- Required arithmetic relation between `amount`, `discountAmount`, `externalSourceAmount`, carts' `totalAmount` and items: not documented (searched: PDF). Nexload spec requires that items sum to the paid amount.
- Fee / price difference: no field in the API. Represent the nexload method adjustment as an extra item (spec section 9) or fold into items; whether SnappPay accepts an item with a negative amount (discount) is not documented, so use `discountAmount` for negatives. `commissionType` is undocumented; leave unset.
- Settle obligation: after a successful `verify`, the merchant must call `settle` to finalize on both sides [src: PDF]. Deadline: not documented. Without verify in the time window, the money is returned and the order is `reverted` [src: PDF].
- Cancel/partial update: `cancel` for full cancel and `update` for lower amount, both for transactions in `settle` state [src: PDF]. Update amount must be lower than original.
- Customer data: `mobile` optional per the PDF; shetabit makes it a required field and uses `+98` format [secondary: shetabit driver]. National code: not part of the API.
- IP whitelist and return-domain whitelist (section 2).

## 10. Gotchas

1. The callback is a POST form, not a GET redirect, and carries `transactionId` (merchant id), not `paymentToken` [src: PDF].
2. `verify` is single-shot: call it exactly once even if the return URL is hit repeatedly [src: PDF]. Use the attempt lock.
3. Not calling `verify` in time triggers an automatic refund and `reverted` state; do not use that as a normal flow [src: PDF].
4. `settle` is mandatory after verify; `revert` is impossible after settle; afterwards only `cancel`/`update` [src: PDF].
5. `update` can only lower the amount [src: PDF].
6. `transactionId` must be globally unique per purchase; reuse gives 409 `1008` [src: PDF].
7. Callers must be IP-whitelisted and `returnURL` domain must be whitelisted [src: PDF]. Local dev calls will fail.
8. Success responses carry HTTP 2xx and `successful: true`; do not rely on HTTP status alone [src: PDF] [secondary: shetabit driver].
9. After a verify network timeout, recover with `status` rather than re-verify [secondary: shetabit driver].
10. Amounts are Rial everywhere. shetabit's config default is Toman with conversion; do not double convert [secondary: config/payment.php].
11. The revert path has a leading slash in one package's config while others do not (cosmetic) [secondary: https://packagist.org/packages/backendprogramer/snapp-pay].
12. Library version drift: shetabit driver is "version 1.8" (2023-01-08) while the mirrored PDF is rev 1.7 [secondary: shetabit driver]. Both use the same paths and fields.

## 11. Open questions

1. Production base URL and a public sandbox with test credentials (only a staging host in shetabit config).
2. Verify time window length, and settle deadline, if any.
3. Full `status` enum (only `VERIFY` known) and meaning of each state.
4. Customer-cancelled return: is it `state=FAILED`, or no callback at all?
5. Does `eligible` take customer into account; min/max amounts for installments.
6. Item `amount` semantics (unit vs line total), required sum relations with `discountAmount`, `externalSourceAmount`, shipping and tax; meaning of `externalSourceAmount` and `commissionType` values.
7. Behavior of a second `verify`/`settle`/`cancel`/`revert` call (idempotent or `1011`), and of a token request retry with the same `transactionId`.
8. Whether `cancel` is allowed before settle; whether `update` can be called repeatedly; refund timing to the customer.
9. Whether `mobile` is really optional and its accepted format (`09...` vs `+98...`).
10. Full error code list (PDF lists 5) and Persian messages.
11. Whether the current doc revision is newer than 1.7 (callback signature, new fields).

## 12. Sources

Primary (provider document, mirrored), accessed 2026-12-12:
- https://github.com/backendprogramer/laravel-snapp-pay/blob/HEAD/resources/documents/SnappPay%20Rest%20API%20document-%20Installment%20service%20_Fa.pdf (SnappPay REST API, installment service, Persian, rev 1.7, 2022-09-20)

Provider pages checked, no API docs (2026-12-12):
- https://snapppay.ir
- https://academy.snapppay.ir/

Secondary (2026-12-12):
- https://raw.githubusercontent.com/shetabit/multipay/master/src/Drivers/SnappPay/SnappPay.php
- https://raw.githubusercontent.com/shetabit/multipay/master/config/payment.php
- https://packagist.org/packages/backendprogramer/snapp-pay
