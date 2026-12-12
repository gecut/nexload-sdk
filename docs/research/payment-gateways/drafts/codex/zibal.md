# Zibal gateway reference

- Slug: `zibal` · Kind: intermediary IPG [src: https://zibal.ir/ipg]
- Researched: 2026-12-12 · Primary docs: https://api.zibal.ir/static/helpdocs/ipg.json, https://help.zibal.ir/ipg/ · API version: `1.0.0` (OpenAPI `info.version`). Standard JSON endpoints use `/v1`. The two Lazy endpoints use unversioned paths. [src: https://api.zibal.ir/static/helpdocs/ipg.json]

The source is a retained copy of Zibal's OpenAPI file. A fresh curl fetch could not resolve the host. The help viewer exposed its loading screen. [src: https://api.zibal.ir/static/helpdocs/ipg.json] [src: https://help.zibal.ir/ipg/]

## 1. Summary

Create a session with `POST /v1/request` and save the returned `trackId` with the requested amount. [src: https://api.zibal.ir/static/helpdocs/ipg.json]
Open `/start/{trackId}` in the payer's browser from the registered site so it sends the required matching `Referer`. [src: https://api.zibal.ir/static/helpdocs/ipg.json]
After the GET callback, verify the stored session server-side. On verify `201`, inquire and check the returned state and amount before recognising payment. [src: https://raw.githubusercontent.com/zibalco/zibal-payment-skill/main/references/callback.md]
Send and compare integer Iranian rials (IRR). The callback is a notification, with success and cancellation remaining hints until confirmed server-side. [src: https://api.zibal.ir/static/helpdocs/ipg.json] [src: https://raw.githubusercontent.com/zibalco/zibal-payment-skill/main/references/callback.md]

## 2. Environments

- Standard production API and payment page share `https://gateway.zibal.ir`. Send gateway API requests over HTTPS. [src: https://api.zibal.ir/static/helpdocs/ipg.json]
- Zibal publishes `https://gateway.zibal.io` as a production fallback during connectivity issues. Its WooCommerce plugin also uses the fallback for gateway calls and preserves the selected host for browser start. Cross-host session guarantees: not documented (searched: https://api.zibal.ir/static/helpdocs/ipg.json, https://t.me/s/zibal_ir/588). [src: https://t.me/s/zibal_ir/588] [secondary: https://raw.githubusercontent.com/zibalco/zibal-payment-gateway-for-woocommerce/master/class-wc-gateway-zibal.php]
- Sandbox uses the same standard host with the shared body credential `"merchant":"zibal"`. No separate sandbox host is specified. Test PANs, forced-outcome values, and special sandbox domain/IP rules: not documented (searched: https://api.zibal.ir/static/helpdocs/ipg.json, https://raw.githubusercontent.com/zibalco/zibal-payment-skill/main/SKILL.md). [src: https://api.zibal.ir/static/helpdocs/ipg.json]
- Zibal's setup guide requires merchant servers to register their IPs and says nonregistered or foreign IPs cannot connect. The API reference describes a configurable IP restriction, and the fallback announcement describes a foreign server rather than a merchant allowlist exemption. Confirm the production egress configuration with Zibal before assuming the fallback changes those rules. [src: https://help.zibal.ir/article/how-get-and-set-up-online-payment-gateway/] [src: https://api.zibal.ir/static/helpdocs/ipg.json] [src: https://t.me/s/zibal_ir/588]

## 3. Credentials

| Name | Format and origin | Secret |
|---|---|---|
| `merchant` | Non-empty string for this adapter. Get the live gateway code on the payment gateway page in the Zibal panel after Shaparak approval. Test literal `zibal` is public. Production pattern, length and rotation procedure: not documented (searched: https://api.zibal.ir/static/helpdocs/ipg.json, https://help.zibal.ir/article/how-get-and-set-up-online-payment-gateway/). [src: https://api.zibal.ir/static/helpdocs/ipg.json] [src: https://help.zibal.ir/article/how-get-and-set-up-online-payment-gateway/] | Yes for live values. [src: https://raw.githubusercontent.com/zibalco/zibal-payment-skill/main/SKILL.md] |

Adapter schema: `{ merchant: z.string().min(1) }`. Treat the registered site domain and IP allowlist as panel configuration rather than wire credentials. Zibal requires a new gateway to change the registered website address. [src: https://help.zibal.ir/article/how-get-and-set-up-online-payment-gateway/]

## 4. Authentication

- Every standard and Lazy checkout JSON call authenticates with `merchant` in the request body. OAuth, token issuance, refresh and extra auth headers: not documented (searched: https://api.zibal.ir/static/helpdocs/ipg.json). [src: https://api.zibal.ir/static/helpdocs/ipg.json]
- Browser start takes the session ID and a matching `Referer` header. Callback signature and trusted source IP list: not documented (searched: https://api.zibal.ir/static/helpdocs/ipg.json, https://raw.githubusercontent.com/zibalco/zibal-payment-skill/main/references/callback.md). [src: https://api.zibal.ir/static/helpdocs/ipg.json] [src: https://raw.githubusercontent.com/zibalco/zibal-payment-skill/main/references/callback.md]
- Result `115` reports an unregistered caller IP on request and verify. Keep the merchant code server-side. [src: https://api.zibal.ir/static/helpdocs/ipg.json] [src: https://raw.githubusercontent.com/zibalco/zibal-payment-skill/main/SKILL.md]

## 5. Money

- Wire unit is IRR. Request `amount` and verify/inquiry `amount` use JSON `int64` integers. Inquiry `wage` is in IRR. Convert whole tomans to rials before sending and compare the verified integer to the frozen requested amount. [src: https://api.zibal.ir/static/helpdocs/ipg.json] [src: https://raw.githubusercontent.com/zibalco/zibal-payment-skill/main/references/callback.md]
- Minimum is 1,000 IRR, inclusive. The older PHP code table words `105` as strictly greater, but its own simple request sends 1,000. Use the developer code table because it explicitly states the inclusive boundary. [src: https://api.zibal.ir/static/helpdocs/ipg.json] [src: https://raw.githubusercontent.com/zibalco/gateway-php-sample/master/functions.php] [src: https://raw.githubusercontent.com/zibalco/gateway-php-sample/master/simpleRequest.php]
- Result `113` describes a protocol ceiling of 4,000,000,000 IRR with possible lower limits per gateway. The setup guide states a transaction cap of 200 million IRT (2,000,000,000 IRR) and warns that individual gateways can have lower caps. Use the confirmed merchant limit and keep the lower figure as the default until confirmed. [src: https://api.zibal.ir/static/helpdocs/ipg.json] [src: https://help.zibal.ir/article/how-get-and-set-up-online-payment-gateway/]
- `feeMode: 0` deducts Zibal's fee from the transaction. `feeMode: 1` uses the linked wallet, with the API reference excluding that mode for payment facilitation. Merchant-side surcharges, a separate surcharge field and fee rounding: not documented (searched: https://api.zibal.ir/static/helpdocs/ipg.json, https://help.zibal.ir/article/how-get-and-set-up-online-payment-gateway/). [src: https://api.zibal.ir/static/helpdocs/ipg.json] [src: https://help.zibal.ir/article/how-get-and-set-up-online-payment-gateway/]

## 6. Operations

The IPG reference covers six gateway endpoints and two merchant callback operations. Sections 6.9–6.13 cover related capabilities and documentation gaps. [src: https://api.zibal.ir/static/helpdocs/ipg.json]

Server calls below send `Content-Type: application/json`. Zibal's checkout reference describes HTTP 200 responses with an operation `result`. Other HTTP statuses, error-body guarantees and rate limits: not documented (searched: https://api.zibal.ir/static/helpdocs/ipg.json). Never interpret HTTP 200 alone as payment. [src: https://api.zibal.ir/static/helpdocs/ipg.json]

### 6.1 Standard payment request

`POST https://gateway.zibal.ir/v1/request` · JSON. [src: https://api.zibal.ir/static/helpdocs/ipg.json]

| Field | Type | Required | Constraints | Meaning |
|---|---|---|---|---|
| `merchant` | string | Yes | Test value `zibal` | Gateway code [src: https://api.zibal.ir/static/helpdocs/ipg.json] |
| `amount` | int64 | Yes | Integer IRR, at least 1,000, subject to ceiling | Total order amount [src: https://api.zibal.ir/static/helpdocs/ipg.json] |
| `callbackUrl` | string | Yes | Absolute HTTP(S) URL tied to registered domain, maximum 5,000 characters. See results `106`, `117` and `140` | Callback destination [src: https://api.zibal.ir/static/helpdocs/ipg.json] |
| `description` | string | No | Length not documented (searched: https://api.zibal.ir/static/helpdocs/ipg.json) | Order description in reports [src: https://api.zibal.ir/static/helpdocs/ipg.json] |
| `orderId` | string | No | Use a unique merchant reference. Enforcement not documented (searched: https://api.zibal.ir/static/helpdocs/ipg.json) | Reference used in reports and echoed on return [src: https://api.zibal.ir/static/helpdocs/ipg.json] |
| `mobile` | string | No | Sample starts `09`. Formal format not documented (searched: https://api.zibal.ir/static/helpdocs/ipg.json) | Offers the payer's saved cards [src: https://api.zibal.ir/static/helpdocs/ipg.json] |
| `allowedCards` | string[] | No | 16 digits per value | Restricts payment to listed cards [src: https://api.zibal.ir/static/helpdocs/ipg.json] |
| `nationalCode` | string | No | 10 digits | Requires card owner's national code to match [src: https://api.zibal.ir/static/helpdocs/ipg.json] |
| `checkMobileWithCard` | boolean | No | Dependency behavior with missing `mobile` not documented (searched: https://api.zibal.ir/static/helpdocs/ipg.json) | Checks the submitted mobile against the card [src: https://api.zibal.ir/static/helpdocs/ipg.json] |
| `percentMode` | integer | No | `0` (default) or `1` | `1` makes shares percentage-based [src: https://api.zibal.ir/static/helpdocs/ipg.json] |
| `feeMode` | integer | No | Documented modes `0` and `1` | Selects fee deduction from transaction or linked wallet, respectively [src: https://api.zibal.ir/static/helpdocs/ipg.json] |
| `multiplexingInfos` | object[] | No | Each object requires `bankAccount` or `subMerchantId` | Allocates settlement shares [src: https://api.zibal.ir/static/helpdocs/ipg.json] |

| `multiplexingInfos[]` field | Type | Required | Constraints | Meaning |
|---|---|---|---|---|
| `bankAccount` | string | Conditional | Beneficiary IBAN (Sheba) | Beneficiary account [src: https://api.zibal.ir/static/helpdocs/ipg.json] |
| `subMerchantId` | string | Conditional | Use `self` for the main beneficiary | Beneficiary identifier [src: https://api.zibal.ir/static/helpdocs/ipg.json] |
| `amount` | int64 | not documented (searched: https://api.zibal.ir/static/helpdocs/ipg.json) | Amount or percentage per `percentMode` | Beneficiary's share [src: https://api.zibal.ir/static/helpdocs/ipg.json] |
| `wagePayer` | boolean | No | Effective with `feeMode: 0` | Selects the beneficiary whose share pays the fee. Defaults to `self` if no fee payer is specified [src: https://api.zibal.ir/static/helpdocs/ipg.json] |

Split-specific result codes cover invalid or inactive beneficiaries, mismatch between the split total and the payment, missing fee payer or `self`, and insufficient fee payer share or wallet balance. See §8. Older official PHP example uses `id: "self"` and an integer `orderId`. Use the current accessible reference's `subMerchantId` and string `orderId` for the documented schema. [src: https://api.zibal.ir/static/helpdocs/ipg.json] [src: https://raw.githubusercontent.com/zibalco/gateway-php-sample/master/requestAdvanced.php]

| Response field | Type | Meaning |
|---|---|---|
| `trackId` | int64 | Unique provider session ID. Persist before redirect [src: https://api.zibal.ir/static/helpdocs/ipg.json] |
| `result` | integer | `100` creates a session. Other documented results in §8 [src: https://api.zibal.ir/static/helpdocs/ipg.json] |
| `message` | string | Result message [src: https://api.zibal.ir/static/helpdocs/ipg.json] |

Minimal request adapted from Zibal's sample, with optional fields removed. [src: https://api.zibal.ir/static/helpdocs/ipg.json]

```json
{"merchant":"zibal","amount":160000,"callbackUrl":"https://yourapiurl.com/callback.php"}
```

Documented success response. [src: https://api.zibal.ir/static/helpdocs/ipg.json]

```json
{"trackId":15966442233311,"result":100,"message":"success"}
```

Errors use the request `result` table. A failure example, field presence on error and transport error envelope: not documented (searched: https://api.zibal.ir/static/helpdocs/ipg.json). [src: https://api.zibal.ir/static/helpdocs/ipg.json]
Idempotency, lookup by `orderId`, and unpaid session expiry: not documented (searched: https://api.zibal.ir/static/helpdocs/ipg.json). Treat timeout as an unknown request outcome. Avoid blind automatic request replay. [src: https://api.zibal.ir/static/helpdocs/ipg.json]

### 6.2 Lazy payment request

`POST https://gateway.zibal.ir/request/lazy` · JSON. Uses the request and response tables in §6.1. Zibal discourages combining Lazy mode with `allowedCards`. Same result table as standard request. [src: https://api.zibal.ir/static/helpdocs/ipg.json]

Minimal request adapted from Zibal’s Lazy example and its documented success response. [src: https://api.zibal.ir/static/helpdocs/ipg.json]

```json
{"merchant":"zibal","amount":160000,"callbackUrl":"https://yourapiurl.com/callback.php"}
```

```json
{"trackId":15966442233311,"result":100,"message":"success"}
```

Error response field presence, repeat request behavior and prepayment session expiry: not documented (searched: https://api.zibal.ir/static/helpdocs/ipg.json). The Lazy verify clock begins when the payer pays. [src: https://api.zibal.ir/static/helpdocs/ipg.json]

### 6.3 Browser redirect

`GET https://gateway.zibal.ir/start/{trackId}` · browser navigation, no request body. Shared by standard and Lazy. OpenAPI labels its request-example container `text/plain` and supplies no body values. Send the path and header shown below. [src: https://api.zibal.ir/static/helpdocs/ipg.json]

| Name | Type and location | Required | Constraints | Meaning |
|---|---|---|---|---|
| `trackId` | string, path | Yes | Render the stored session ID as decimal text | Identifies the session. [src: https://api.zibal.ir/static/helpdocs/ipg.json] |
| `Referer` | string, header | Yes | Domain matches the website registered with Zibal | Identifies the merchant site that sent the payer. [src: https://api.zibal.ir/static/helpdocs/ipg.json] [src: https://help.zibal.ir/article/how-get-and-set-up-online-payment-gateway/] |

Request illustration. The browser supplies the header. Zibal's API reference mentions manual configuration for mobile apps and bots, with a sample `android-app://com.example.yourapp`. App acceptance rules are not documented (searched: https://api.zibal.ir/static/helpdocs/ipg.json, https://help.zibal.ir/article/how-get-and-set-up-online-payment-gateway/). [src: https://api.zibal.ir/static/helpdocs/ipg.json]

```http
GET /start/15966442233311 HTTP/1.1
Host: gateway.zibal.ir
Referer: https://yourapiurl.com/
```

| Response | Meaning |
|---|---|
| Payment page | Opens the hosted flow. Response media type, exact status and response example: not documented (searched: https://api.zibal.ir/static/helpdocs/ipg.json). [src: https://api.zibal.ir/static/helpdocs/ipg.json] |
| Mismatched or missing referrer | Payer is blocked from proceeding. Response status, body and machine code: not documented (searched: https://api.zibal.ir/static/helpdocs/ipg.json, https://help.zibal.ir/article/how-get-and-set-up-online-payment-gateway/). [src: https://api.zibal.ir/static/helpdocs/ipg.json] [src: https://help.zibal.ir/article/how-get-and-set-up-online-payment-gateway/] |

Reopening the same session and time before the page expires: not documented (searched: https://api.zibal.ir/static/helpdocs/ipg.json). [src: https://api.zibal.ir/static/helpdocs/ipg.json]

### 6.4 Standard callback

`GET {callbackUrl}` · browser return with query parameters and no JSON body. [src: https://api.zibal.ir/static/helpdocs/ipg.json] [src: https://raw.githubusercontent.com/zibalco/zibal-payment-skill/main/references/callback.md]

| Parameter | Type | Meaning |
|---|---|---|
| `success` | query text | `1` signals payment, `0` signals otherwise [src: https://raw.githubusercontent.com/zibalco/zibal-payment-skill/main/references/callback.md] |
| `trackId` | query text | Zibal session ID. Match it against the stored attempt [src: https://raw.githubusercontent.com/zibalco/zibal-payment-skill/main/references/callback.md] |
| `orderId` | query text | Merchant order ID if supplied on request [src: https://raw.githubusercontent.com/zibalco/zibal-payment-skill/main/references/callback.md] |
| `status` | query text | Payment status from §8. `2` means awaiting verification and `3` identifies a user cancellation [src: https://raw.githubusercontent.com/zibalco/zibal-payment-skill/main/references/callback.md] |

Zibal's example request. [src: https://api.zibal.ir/static/helpdocs/ipg.json]

```http
GET /callback?trackId=9900&success=1&status=2&orderId=1 HTTP/1.1
Host: yourcallbackurl.com
```

Callback requiredness beyond the conditional `orderId`, merchant response contract and example, retry schedule, delivery deadline and repeat behavior: not documented (searched: https://raw.githubusercontent.com/zibalco/zibal-payment-skill/main/references/callback.md). Validate the stored session, verify server-side and make your state transition idempotent. Return the merchant's result page from the stored state. [src: https://raw.githubusercontent.com/zibalco/zibal-payment-skill/main/references/callback.md]

### 6.5 Lazy callback

`POST {callbackUrl}` · JSON. Sender and how the payer returns to the merchant page: not documented (searched: https://raw.githubusercontent.com/zibalco/zibal-payment-skill/main/references/callback.md). [src: https://raw.githubusercontent.com/zibalco/zibal-payment-skill/main/references/callback.md]

| Field | Type | Meaning |
|---|---|---|
| `success` | string in sample | `1` signals payment, `0` signals otherwise [src: https://raw.githubusercontent.com/zibalco/zibal-payment-skill/main/references/callback.md] |
| `trackId` | string in sample | Zibal session ID. Match it against the stored attempt [src: https://raw.githubusercontent.com/zibalco/zibal-payment-skill/main/references/callback.md] |
| `orderId` | string in sample | Merchant order ID if supplied on request [src: https://raw.githubusercontent.com/zibalco/zibal-payment-skill/main/references/callback.md] |
| `status` | null in sample | No payment state before merchant verification [src: https://raw.githubusercontent.com/zibalco/zibal-payment-skill/main/references/callback.md] |
| `cardNumber` | string | Masked payer card [src: https://raw.githubusercontent.com/zibalco/zibal-payment-skill/main/references/callback.md] |
| `hashedCardNumber` | string | Hashed payer card. Hash algorithm not documented (searched: https://raw.githubusercontent.com/zibalco/zibal-payment-skill/main/references/callback.md) [src: https://raw.githubusercontent.com/zibalco/zibal-payment-skill/main/references/callback.md] |

Sample body. [src: https://api.zibal.ir/static/helpdocs/ipg.json]

```json
{"success":"1","trackId":"15966442233311","orderId":"1234","status":null,"cardNumber":"62741****44","hashedCardNumber":"432DA439OSD345"}
```

Callback requiredness beyond conditional `orderId`, merchant response contract and example, retry and delivery behavior: not documented (searched: https://raw.githubusercontent.com/zibalco/zibal-payment-skill/main/references/callback.md). Match the stored session ID, use its stored flow to select verify, and keep the same idempotent state transition. The verify window is 20 minutes from payment. [src: https://raw.githubusercontent.com/zibalco/zibal-payment-skill/main/references/callback.md] [src: https://api.zibal.ir/static/helpdocs/ipg.json]

### 6.6 Standard verify

`POST https://gateway.zibal.ir/v1/verify` · JSON. Confirms payment and closes the session. [src: https://api.zibal.ir/static/helpdocs/ipg.json]

| Field | Type | Required | Constraints | Meaning |
|---|---|---|---|---|
| `merchant` | string | Yes | Same code as request | Gateway credential [src: https://api.zibal.ir/static/helpdocs/ipg.json] |
| `trackId` | int64 | Yes | JSON integer from the stored attempt | Session to look up [src: https://api.zibal.ir/static/helpdocs/ipg.json] |

| Response field | Type | Meaning |
|---|---|---|
| `result` | integer | Operation result from §8 [src: https://api.zibal.ir/static/helpdocs/ipg.json] |
| `message` | string | Result message [src: https://api.zibal.ir/static/helpdocs/ipg.json] |
| `status` | integer | Payment state from §8 [src: https://api.zibal.ir/static/helpdocs/ipg.json] |
| `amount` | int64 | Order amount in IRR [src: https://api.zibal.ir/static/helpdocs/ipg.json] |
| `paidAt` | string (date-time) | Payment time on success. Timezone not documented (searched: https://raw.githubusercontent.com/zibalco/zibal-payment-skill/main/references/callback.md) [src: https://api.zibal.ir/static/helpdocs/ipg.json] |
| `cardNumber` | string | Masked payer card [src: https://api.zibal.ir/static/helpdocs/ipg.json] |
| `refNumber` | integer | Bank transaction reference on success [src: https://api.zibal.ir/static/helpdocs/ipg.json] |
| `description` | string | Transaction description on success [src: https://api.zibal.ir/static/helpdocs/ipg.json] |
| `orderId` | string | Merchant order reference on success [src: https://api.zibal.ir/static/helpdocs/ipg.json] |
| `multiplexingInfos` | array | Split details, when applicable. Advanced example items carry `amount` (integer) and `bankAccount` (string). Item schema and requiredness are not documented (searched: https://api.zibal.ir/static/helpdocs/ipg.json) [src: https://api.zibal.ir/static/helpdocs/ipg.json] |

Minimal documented request and success sample. The examples provided for individual operations can use different amounts. Compare real responses to the saved amount for that `trackId`. [src: https://api.zibal.ir/static/helpdocs/ipg.json] [src: https://raw.githubusercontent.com/zibalco/zibal-payment-skill/main/references/callback.md]

```json
{"merchant":"zibal","trackId":15966442233311}
```

```json
{"paidAt":"2018-03-25T23:43:01.053000","amount":1600,"result":100,"status":1,"refNumber":12312,"description":"Hello World!","cardNumber":"62741****44","orderId":"2211","message":"success"}
```

- `100` requires authoritative `status: 1` and a matching amount before recording payment. Check `orderId` when sent and returned. Error fields beyond the generic result/message and the success fields returned with `201`: not documented (searched: https://api.zibal.ir/static/helpdocs/ipg.json, https://raw.githubusercontent.com/zibalco/zibal-payment-skill/main/references/callback.md). [src: https://api.zibal.ir/static/helpdocs/ipg.json] [src: https://raw.githubusercontent.com/zibalco/zibal-payment-skill/main/references/callback.md]
- Repeat verify can return `201`. If local success is not already stored, use inquiry to recover `status` and `amount`. If inquiry is unavailable or inconsistent, keep the attempt unresolved for review. The WooCommerce plugin sends an unresolved local `201` to review and shetabit raises a previously-verified exception. This reference follows Zibal's developer callback instructions because they specify how to recover and check the payment. [src: https://raw.githubusercontent.com/zibalco/zibal-payment-skill/main/references/callback.md] [secondary: https://raw.githubusercontent.com/zibalco/zibal-payment-gateway-for-woocommerce/master/class-wc-gateway-zibal.php] [secondary: https://raw.githubusercontent.com/shetabit/multipay/master/src/Drivers/Zibal/Zibal.php]
- A `202` does not prove permanent failure. Keep the attempt eligible for a later successful verify, including after an early or forged callback. Standard verify deadline and auto-reversal timing: not documented (searched: https://api.zibal.ir/static/helpdocs/ipg.json, https://raw.githubusercontent.com/zibalco/zibal-payment-skill/main/references/callback.md). [src: https://raw.githubusercontent.com/zibalco/zibal-payment-skill/main/references/callback.md]

### 6.7 Lazy verify

`POST https://gateway.zibal.ir/verify` · JSON. Use the request and response tables in §6.6. `-1` additionally signals concurrent processing. Error body field presence beyond the result and message: not documented (searched: https://api.zibal.ir/static/helpdocs/ipg.json). [src: https://api.zibal.ir/static/helpdocs/ipg.json]

Documented Lazy request and success response. [src: https://api.zibal.ir/static/helpdocs/ipg.json]

```json
{"merchant":"zibal","trackId":15966442233311}
```

```json
{"paidAt":"2018-03-25T23:43:01.053000","amount":1600,"result":100,"status":1,"refNumber":12312,"description":"Hello World!","cardNumber":"62741****44","orderId":"2211","message":"success"}
```

Repeated verification yields `201` once verified. If `-1` occurs, leave pending and recheck promptly. Whether `/v1/inquiry` covers Lazy sessions is not documented (searched: https://api.zibal.ir/static/helpdocs/ipg.json, https://raw.githubusercontent.com/zibalco/zibal-payment-skill/main/references/callback.md). Use manual review if the inquiry fallback cannot confirm a Lazy `201`. Verify within 20 minutes after the payer pays. Zibal returns the money to the paying card if the verify call is withheld past that window. [src: https://api.zibal.ir/static/helpdocs/ipg.json] [src: https://raw.githubusercontent.com/zibalco/zibal-payment-skill/main/references/callback.md] [src: https://api.zibal.ir/static/helpdocs/ipg.json]

### 6.8 Inquiry

`POST https://gateway.zibal.ir/v1/inquiry` · JSON. Reports the session state at any stage in standard mode. [src: https://api.zibal.ir/static/helpdocs/ipg.json]

| Field | Type | Required | Constraints | Meaning |
|---|---|---|---|---|
| `merchant` | string | Yes | Same code as request | Gateway credential [src: https://api.zibal.ir/static/helpdocs/ipg.json] |
| `trackId` | int64 | Yes | JSON integer from the stored attempt | Session to look up [src: https://api.zibal.ir/static/helpdocs/ipg.json] |

| Response field | Type | Meaning |
|---|---|---|
| `result` | integer | Operation result from §8 [src: https://api.zibal.ir/static/helpdocs/ipg.json] |
| `message` | string | Result message [src: https://api.zibal.ir/static/helpdocs/ipg.json] |
| `status` | integer | Payment state from §8 [src: https://api.zibal.ir/static/helpdocs/ipg.json] |
| `amount` | int64 | Order amount in IRR [src: https://api.zibal.ir/static/helpdocs/ipg.json] |
| `paidAt` | string (date-time) | Payment time on success. Timezone not documented (searched: https://raw.githubusercontent.com/zibalco/zibal-payment-skill/main/references/callback.md) [src: https://api.zibal.ir/static/helpdocs/ipg.json] |
| `cardNumber` | string | Masked payer card [src: https://api.zibal.ir/static/helpdocs/ipg.json] |
| `refNumber` | integer | Bank transaction reference on success [src: https://api.zibal.ir/static/helpdocs/ipg.json] |
| `description` | string | Transaction description [src: https://api.zibal.ir/static/helpdocs/ipg.json] |
| `orderId` | string | Merchant order reference [src: https://api.zibal.ir/static/helpdocs/ipg.json] |
| `multiplexingInfos` | array | Revenue-sharing information. Advanced sample item fields are `bankAccount` (string), `amount` (integer), and `walletID` (null in the sample). Item schema and requiredness are not documented (searched: https://api.zibal.ir/static/helpdocs/ipg.json) [src: https://api.zibal.ir/static/helpdocs/ipg.json] |
| `createdAt` | string (date-time) | Order creation time [src: https://api.zibal.ir/static/helpdocs/ipg.json] |
| `verifiedAt` | string (date-time) | Verification time [src: https://api.zibal.ir/static/helpdocs/ipg.json] |
| `wage` | integer | Transaction fee in IRR [src: https://api.zibal.ir/static/helpdocs/ipg.json] |

Minimal request from the documented schema and Zibal's response example. [src: https://api.zibal.ir/static/helpdocs/ipg.json]

```json
{"merchant":"zibal","trackId":15966442233311}
```

```json
{"message":"success","result":100,"refNumber":12312,"paidAt":"2022-07-06T14:18:21.742000","verifiedAt":"2022-07-06T14:18:21.742000","status":1,"amount":10000,"orderId":"231","description":"Hello World !","cardNumber":"62741****44","multiplexingInfos":[],"wage":0,"createdAt":"2022-07-06T14:17:52.918000"}
```

- `100` means report success. Map its `status` separately. `2` needs verify. On `1` reconcile the stored session and amount before recognising payment. Other documented results are listed in §8. Error example and error field presence: not documented (searched: https://api.zibal.ir/static/helpdocs/ipg.json). [src: https://api.zibal.ir/static/helpdocs/ipg.json] [src: https://raw.githubusercontent.com/zibalco/zibal-payment-skill/main/references/callback.md] [src: https://api.zibal.ir/static/helpdocs/ipg.json]
- Inquiry is a read operation and can return a different state on repeat as the payment advances. Query deadline, retention and whether it works in Lazy mode: not documented (searched: https://api.zibal.ir/static/helpdocs/ipg.json, https://raw.githubusercontent.com/zibalco/zibal-payment-skill/main/references/callback.md). [src: https://api.zibal.ir/static/helpdocs/ipg.json] [src: https://raw.githubusercontent.com/zibalco/zibal-payment-skill/main/references/callback.md]

### 6.9 Settle / confirm

Use §6.6 or §6.7 for payment confirmation. Independent merchant payout is described as daily and automatic, with dedicated fast settlement available. A checkout settle endpoint, its fields, examples, errors, repeat behavior and deadline: not documented (searched: https://api.zibal.ir/static/helpdocs/ipg.json, https://zibal.ir/ipg). [src: https://api.zibal.ir/static/helpdocs/ipg.json] [src: https://zibal.ir/ipg]

### 6.10 Refund

Zibal offers full or partial return to the original paying card through its panel or a web service, with corporate banking activation. It describes instant transfer where enabled, otherwise PAYA. It also describes unique identifiers to prevent duplicate payments. Specific duplicate response and refund submission deadline: not documented (searched: https://zibal.ir/ipg/refund, https://api.zibal.ir/static/helpdocs/ipg.json). [src: https://zibal.ir/ipg/refund]

The separate platform client identifies `POST https://api.zibal.ir/v1/account/refund` and reports that it uses a platform access token. This is corroboration only. Content type, required request fields, exact reply/error schemas, runnable examples and idempotency key semantics are not documented (searched: https://api.zibal.ir/static/helpdocs/ipg.json, https://help.zibal.ir/platform/, https://zibal.ir/ipg/refund). Keep refunds manual for the engine's first adapter. [secondary: https://docs.rs/zibal/latest/zibal/struct.Client.html] [src: https://zibal.ir/ipg/refund]

### 6.11 Refund inquiry

A separate platform client identifies `POST https://api.zibal.ir/v1/account/refund/inquiry` for one refund or refunds on a payment, and `POST https://api.zibal.ir/v1/account/refund/list` for paginated reporting. The product page confirms merchant refund reports in the panel. Request/response fields, media type, examples, errors, repeat guarantees and deadlines: not documented (searched: https://zibal.ir/ipg/refund, https://api.zibal.ir/static/helpdocs/ipg.json, https://help.zibal.ir/platform/). Treat these paths as leads pending the primary platform contract. [secondary: https://docs.rs/zibal/latest/zibal/struct.Client.html] [src: https://zibal.ir/ipg/refund]

### 6.12 Reverse and cancel

- Zibal says mistaken or cancelled refunds can be stopped before transfer and within 60 minutes. The exact starting event, action endpoint, media type, request/response fields, example, error codes and retry behavior: not documented (searched: https://zibal.ir/ipg/refund, https://api.zibal.ir/static/helpdocs/ipg.json). [src: https://zibal.ir/ipg/refund]
- Zibal lists payment status `18` for reversal. A third-party platform client exposes a reversal attempt via `tryReverse` on the refund call and describes full reversal where supported, with refund fallback. Dedicated checkout reversal endpoint, authoritative reversal wire contract, deadline, response example and duplicate behavior: not documented (searched: https://api.zibal.ir/static/helpdocs/ipg.json, https://zibal.ir/ipg/refund, https://help.zibal.ir/platform/). Lazy automatic return is documented in §6.7. [src: https://api.zibal.ir/static/helpdocs/ipg.json] [secondary: https://docs.rs/zibal/latest/zibal/platform/struct.RefundRequest.html]
- Standalone cancel or update for an issued checkout session: not documented (searched: https://api.zibal.ir/static/helpdocs/ipg.json, https://raw.githubusercontent.com/zibalco/zibal-payment-skill/main/references/callback.md). Method, path, media type, fields, response, example, idempotency and deadlines therefore remain unspecified. [src: https://api.zibal.ir/static/helpdocs/ipg.json]

### 6.13 Eligibility

Not applicable to card checkout. The IPG operation list has no eligibility check. `allowedCards`, `nationalCode` and `checkMobileWithCard` are optional payment request checks. [src: https://zibal.ir/ipg] [src: https://api.zibal.ir/static/helpdocs/ipg.json]

## 7. Callback

The standard browser return is GET with `success`, `trackId`, `orderId` when supplied, and `status` in its query. Status `2` means funds were paid and are unverified. Status `3` indicates customer cancellation. `success=0` can also describe failures. Lazy uses POST JSON with those names, plus `cardNumber` and `hashedCardNumber`. Lazy `status` is null in the sample before verification. See §6.4 and §6.5 for the full fields and examples. [src: https://raw.githubusercontent.com/zibalco/zibal-payment-skill/main/references/callback.md] [src: https://api.zibal.ir/static/helpdocs/ipg.json]

Treat every field as an untrusted hint. Select the merchant and verify mode from the stored attempt. Match callback `trackId` to that attempt before any payment action. Read the amount and final status from verify or from inquiry on recovery, and commit payment once. Persist only the card information the engine needs, with national code, mobile, card allowance inputs and the merchant credential excluded from diagnostics. The callback signature and provider source IP list are not documented (searched: https://raw.githubusercontent.com/zibalco/zibal-payment-skill/main/references/callback.md). [src: https://raw.githubusercontent.com/zibalco/zibal-payment-skill/main/references/callback.md] [src: https://api.zibal.ir/static/helpdocs/ipg.json]

Shetabit checks callback `success` against `[1, 2]` before verify. Zibal defines only `1` and `0` and instructs callers to verify regardless of the flag. Use the provider's handling to avoid discarding a genuine payment on an untrusted callback. [secondary: https://raw.githubusercontent.com/shetabit/multipay/master/src/Drivers/Zibal/Zibal.php] [src: https://raw.githubusercontent.com/zibalco/zibal-payment-skill/main/references/callback.md]

## 8. Status and error codes

`result` identifies the API operation outcome. `status` identifies payment state. The Persian column gives Zibal’s OpenAPI messages. Adapter outcomes are implementation mappings. Unrecognised values never establish payment. [src: https://api.zibal.ir/static/helpdocs/ipg.json]

### Payment status

Apply outcomes only to authoritative server responses. Callback outcomes remain hints. `15` and `18` describe money returned and must never establish a fresh payment. A later refund or reversal should be recorded against any payment already recognised. [src: https://api.zibal.ir/static/helpdocs/ipg.json] [src: https://raw.githubusercontent.com/zibalco/zibal-payment-skill/main/references/callback.md]

| Code | Meaning (English) | Persian message | Adapter outcome | Source |
|---|---|---|---|---|
| -1 | Awaiting payment | در انتظار پرداخت | `pending` | [src: https://api.zibal.ir/static/helpdocs/ipg.json] |
| -2 | Internal error | خطای داخلی | `retryable` | [src: https://api.zibal.ir/static/helpdocs/ipg.json] |
| 1 | Paid and verified | پرداخت شده - تاییدشده | `paid` | [src: https://api.zibal.ir/static/helpdocs/ipg.json] |
| 2 | Paid, awaiting verification | پرداخت شده - تاییدنشده | `pending` | [src: https://api.zibal.ir/static/helpdocs/ipg.json] |
| 3 | Cancelled by customer | لغوشده توسط کاربر | `cancelled` | [src: https://api.zibal.ir/static/helpdocs/ipg.json] |
| 4 | Invalid card number | شماره کارت نامعتبر می‌باشد. | `failed` | [src: https://api.zibal.ir/static/helpdocs/ipg.json] |
| 5 | Insufficient balance | موجودی حساب کافی نمی‌باشد. | `failed` | [src: https://api.zibal.ir/static/helpdocs/ipg.json] |
| 6 | Incorrect password | رمز واردشده اشتباه می‌باشد. | `failed` | [src: https://api.zibal.ir/static/helpdocs/ipg.json] |
| 7 | Request limit exceeded | تعداد درخواست‌ها بیش از حد مجاز می‌باشد. | `failed` | [src: https://api.zibal.ir/static/helpdocs/ipg.json] |
| 8 | Daily online payment count exceeded | تعداد پرداخت اینترنتی روزانه بیش از حد مجاز می‌باشد. | `failed` | [src: https://api.zibal.ir/static/helpdocs/ipg.json] |
| 9 | Daily online payment amount exceeded | مبلغ پرداخت اینترنتی روزانه بیش از حد مجاز می‌باشد. | `failed` | [src: https://api.zibal.ir/static/helpdocs/ipg.json] |
| 10 | Invalid card issuer | صادرکننده‌ی کارت نامعتبر می‌باشد. | `failed` | [src: https://api.zibal.ir/static/helpdocs/ipg.json] |
| 11 | Switch error | خطای سوییچ | `failed` | [src: https://api.zibal.ir/static/helpdocs/ipg.json] |
| 12 | Card unreachable | کارت قابل دسترسی نمی‌باشد. | `failed` | [src: https://api.zibal.ir/static/helpdocs/ipg.json] |
| 15 | Refunded | تراکنش استرداد شده | `failed` | [src: https://api.zibal.ir/static/helpdocs/ipg.json] |
| 16 | Refund in progress | تراکنش در حال استرداد | `pending` | [src: https://api.zibal.ir/static/helpdocs/ipg.json] |
| 18 | Reversed | تراکنش ریورس شده | `failed` | [src: https://api.zibal.ir/static/helpdocs/ipg.json] |
| 21 | Invalid acceptor | پذیرنده نامعتبر است | `failed` | [src: https://api.zibal.ir/static/helpdocs/ipg.json] |

### Request result

Applies to `/v1/request` and `/request/lazy`. On `100` the payment remains pending after successful session creation. [src: https://api.zibal.ir/static/helpdocs/ipg.json]

Zibal’s GitHub code table omits `117`. Use the OpenAPI table because it includes `117` for both flows and both request schemas declare `callbackUrl.maxLength: 5000`. [src: https://api.zibal.ir/static/helpdocs/ipg.json] [src: https://raw.githubusercontent.com/zibalco/zibal-payment-skill/main/references/result-codes.md]

| Code | Meaning (English) | Persian message | Adapter outcome | Source |
|---|---|---|---|---|
| 100 | Session created | با موفقیت انجام شد. | `pending` | [src: https://api.zibal.ir/static/helpdocs/ipg.json] |
| 102 | Merchant not found | `merchant`یافت نشد. | `failed` | [src: https://api.zibal.ir/static/helpdocs/ipg.json] |
| 103 | Merchant inactive or gateway agreement unsigned | `merchant`غیرفعال / عدم امضا قرارداد درگاه مربوطه | `failed` | [src: https://api.zibal.ir/static/helpdocs/ipg.json] |
| 104 | Invalid merchant | `merchant`نامعتبر | `failed` | [src: https://api.zibal.ir/static/helpdocs/ipg.json] |
| 105 | Amount below 1,000 IRR | `amount` باید حداقل 1,000 ریال باشد. | `failed` | [src: https://api.zibal.ir/static/helpdocs/ipg.json] |
| 106 | Invalid callback URL scheme or domain | `callbackUrl`نامعتبر می‌باشد. (باید با http یا https شروع شود و دامنه آن با وب‌سایت ثبت‌شده برای درگاه مرتبط باشد) | `failed` | [src: https://api.zibal.ir/static/helpdocs/ipg.json] |
| 107 | percentMode must be 0 or 1 | `percentMode`نامعتبر می‌باشد. (تنها 0 و 1 قابل قبول هستند) | `failed` | [src: https://api.zibal.ir/static/helpdocs/ipg.json] |
| 108 | Invalid split beneficiary | یک یا چند ذی‌نفع در `multiplexingInfos` نامعتبر می‌باشند. | `failed` | [src: https://api.zibal.ir/static/helpdocs/ipg.json] |
| 109 | Inactive split beneficiary | یک یا چند ذی‌نفع در `multiplexingInfos` غیرفعال می‌باشند. | `failed` | [src: https://api.zibal.ir/static/helpdocs/ipg.json] |
| 110 | No fee payer or self beneficiary in fee mode 0 | در حالت `feeMode: 0`، هیچ آیتمی در `multiplexingInfos` به‌عنوان `wagePayer` مشخص نشده و ذی‌نفع `self` هم در آن وجود ندارد. | `failed` | [src: https://api.zibal.ir/static/helpdocs/ipg.json] |
| 111 | Split shares do not sum to the amount | `amount` با مجموع سهم‌ها در `multiplexingInfos` برابر نمی‌باشد. | `failed` | [src: https://api.zibal.ir/static/helpdocs/ipg.json] |
| 112 | Fee wallet has insufficient balance | موجودی کیف پول کارمزد جهت کسر کارمزد کافی نیست. | `failed` | [src: https://api.zibal.ir/static/helpdocs/ipg.json] |
| 113 | Amount above limit | `amount` مبلغ تراکنش از سقف مجاز بیشتر است. (سقف کلی 4,000,000,000 ریال است و ممکن است برای درگاه شما سقف کمتری تعیین شده باشد) | `failed` | [src: https://api.zibal.ir/static/helpdocs/ipg.json] |
| 114 | Invalid national code | کد ملی ارسالی نامعتبر است. | `failed` | [src: https://api.zibal.ir/static/helpdocs/ipg.json] |
| 115 | Server IP not registered in panel | ip شما در پنل کاربری ثبت نشده است. | `failed` | [src: https://api.zibal.ir/static/helpdocs/ipg.json] |
| 116 | feeMode must be an integer | `feeMode` نامعتبر می‌باشد. (تنها عدد صحیح قابل قبول است) | `failed` | [src: https://api.zibal.ir/static/helpdocs/ipg.json] |
| 117 | Callback URL exceeds 5,000 characters | طول `callbackUrl` بیش از حد مجاز است. (حداکثر 5,000 کاراکتر) | `failed` | [src: https://api.zibal.ir/static/helpdocs/ipg.json] |
| 118 | Split item missing bankAccount or subMerchantId | ساختار `multiplexingInfos` نامعتبر است. (هر آیتم باید یکی از فیلدهای `bankAccount` یا `subMerchantId` را داشته باشد) | `failed` | [src: https://api.zibal.ir/static/helpdocs/ipg.json] |
| 140 | Callback URL omitted | `callbackUrl` ارسال نشده است. | `failed` | [src: https://api.zibal.ir/static/helpdocs/ipg.json] |
| 141 | Fee payer's share too small to cover fee | سهم ذی‌نفعی که کارمزد از آن کسر می‌شود (`wagePayer` یا `self`) از مبلغ کارمزد کمتر است. | `failed` | [src: https://api.zibal.ir/static/helpdocs/ipg.json] |

### Standard verify result

For `100`, require `status: 1` and matching amount. For `201`, use the stored payment or confirm via inquiry. Retry config-rejected verifications after correcting their configuration. `202` may be refined using authoritative payment status if available or inquiry. Keep it eligible for later reconciliation. [src: https://raw.githubusercontent.com/zibalco/zibal-payment-skill/main/references/callback.md] [src: https://api.zibal.ir/static/helpdocs/ipg.json]

| Code | Meaning (English) | Persian message | Adapter outcome | Source |
|---|---|---|---|---|
| 100 | Payment verified | با موفقیت تایید شد. | `paid` | [src: https://api.zibal.ir/static/helpdocs/ipg.json] |
| 102 | Merchant not found | `merchant` یافت نشد. | `retryable` | [src: https://api.zibal.ir/static/helpdocs/ipg.json] |
| 103 | Merchant inactive | `merchant` غیرفعال | `retryable` | [src: https://api.zibal.ir/static/helpdocs/ipg.json] |
| 104 | Invalid merchant | `merchant` نامعتبر | `retryable` | [src: https://api.zibal.ir/static/helpdocs/ipg.json] |
| 115 | Server IP not registered in panel | ip شما در پنل کاربری ثبت نشده است. | `retryable` | [src: https://api.zibal.ir/static/helpdocs/ipg.json] |
| 201 | Payment already verified | قبلا تایید شده | `already-verified` | [src: https://api.zibal.ir/static/helpdocs/ipg.json] |
| 202 | Order unpaid or payment failed | سفارش پرداخت نشده یا ناموفق بوده است. ( جهت اطلاعات بیشتر جدول وضعیت‌ها را مطالعه کنید) | `failed` | [src: https://api.zibal.ir/static/helpdocs/ipg.json] |
| 203 | Invalid trackId | `trackId` نامعتبر می‌باشد. | `failed` | [src: https://api.zibal.ir/static/helpdocs/ipg.json] |

### Lazy verify result

Applies to `POST /verify`. Recheck promptly if another request is processing the transaction. [src: https://api.zibal.ir/static/helpdocs/ipg.json]

| Code | Meaning (English) | Persian message | Adapter outcome | Source |
|---|---|---|---|---|
| -1 | Another request is processing this transaction | درخواست دیگری برای این تراکنش در حال پردازش است. | `retryable` | [src: https://api.zibal.ir/static/helpdocs/ipg.json] |
| 100 | Payment verified | با موفقیت تایید شد. | `paid` | [src: https://api.zibal.ir/static/helpdocs/ipg.json] |
| 102 | Merchant not found | `merchant` یافت نشد. | `retryable` | [src: https://api.zibal.ir/static/helpdocs/ipg.json] |
| 103 | Merchant inactive | `merchant` غیرفعال | `retryable` | [src: https://api.zibal.ir/static/helpdocs/ipg.json] |
| 104 | Invalid merchant | `merchant` نامعتبر | `retryable` | [src: https://api.zibal.ir/static/helpdocs/ipg.json] |
| 115 | Server IP not registered in panel | ip شما در پنل کاربری ثبت نشده است. | `retryable` | [src: https://api.zibal.ir/static/helpdocs/ipg.json] |
| 201 | Payment already verified | قبلا تایید شده | `already-verified` | [src: https://api.zibal.ir/static/helpdocs/ipg.json] |
| 202 | Order unpaid or payment failed | سفارش پرداخت نشده یا ناموفق بوده است. (به بخش جداول، جدول وضعیت‌ها مراجعه کنید) | `failed` | [src: https://api.zibal.ir/static/helpdocs/ipg.json] |
| 203 | Invalid trackId | `trackId` نامعتبر می‌باشد. | `failed` | [src: https://api.zibal.ir/static/helpdocs/ipg.json] |

### Inquiry result

`100` is report success. Start at `pending` and apply the authoritative payment status table before updating state. [src: https://api.zibal.ir/static/helpdocs/ipg.json]

| Code | Meaning (English) | Persian message | Adapter outcome | Source |
|---|---|---|---|---|
| 100 | Report created | با موفقیت گزارش ایجاد شد. | `pending` | [src: https://api.zibal.ir/static/helpdocs/ipg.json] |
| 102 | Merchant not found | `merchant` یافت نشد. | `failed` | [src: https://api.zibal.ir/static/helpdocs/ipg.json] |
| 103 | Merchant inactive | `merchant` غیرفعال | `failed` | [src: https://api.zibal.ir/static/helpdocs/ipg.json] |
| 104 | Invalid merchant | `merchant` نامعتبر | `failed` | [src: https://api.zibal.ir/static/helpdocs/ipg.json] |
| 203 | Invalid trackId | `trackId` نامعتبر می‌باشد. | `failed` | [src: https://api.zibal.ir/static/helpdocs/ipg.json] |

Refund and reversal API code tables: not documented (searched: https://zibal.ir/ipg/refund, https://api.zibal.ir/static/helpdocs/ipg.json, https://help.zibal.ir/platform/). Card payment refund/reversal status codes are in the payment status table above. [src: https://api.zibal.ir/static/helpdocs/ipg.json] [src: https://zibal.ir/ipg/refund]

## 9. BNPL specifics

not applicable. [src: https://zibal.ir/ipg]

## 10. Gotchas

- The registered site serves as a constraint on both callback and browser `Referer`. Initiate the actual navigation from a page on the registered site and preserve its referrer. WooCommerce uses `Referrer-Policy: origin` for its redirect. Exact subdomain matching and app compatibility require confirmation. [src: https://help.zibal.ir/article/how-get-and-set-up-online-payment-gateway/] [src: https://api.zibal.ir/static/helpdocs/ipg.json] [secondary: https://raw.githubusercontent.com/zibalco/zibal-payment-gateway-for-woocommerce/master/class-wc-gateway-zibal.php]
- Standard checkout uses `/v1/request` and `/v1/verify` with GET callback. Lazy uses `/request/lazy` and `/verify` with POST JSON callback. For Lazy the 20-minute timer starts when payment is made. [src: https://api.zibal.ir/static/helpdocs/ipg.json] [src: https://raw.githubusercontent.com/zibalco/zibal-payment-skill/main/references/callback.md]
- `trackId` is an `int64` on JSON requests and a string in callback examples. Preserve the decimal authority through storage and parse or serialise wire integers losslessly. The legacy PHP sample forwards the query string as-is. Use a JSON integer as specified by the published API schema. [src: https://api.zibal.ir/static/helpdocs/ipg.json] [src: https://raw.githubusercontent.com/zibalco/zibal-payment-skill/main/references/callback.md] [src: https://raw.githubusercontent.com/zibalco/gateway-php-sample/master/callback.php]
- Code `201` may follow a prior successful verify whose response was lost. Recover the amount through inquiry. Do not treat `201`, callback success or inquiry result `100` alone as proof of the amount or final state. [src: https://raw.githubusercontent.com/zibalco/zibal-payment-skill/main/references/callback.md] [src: https://api.zibal.ir/static/helpdocs/ipg.json]
- A gateway-only merchant code cannot be assumed to provide the corporate banking features required for web-service refund. Zibal advertises separate activation for refunds. [src: https://api.zibal.ir/static/helpdocs/ipg.json] [src: https://zibal.ir/ipg/refund]

## 11. Open questions

- Standard verify/auto-return deadline and unpaid session expiry: not documented (searched: https://api.zibal.ir/static/helpdocs/ipg.json, https://raw.githubusercontent.com/zibalco/zibal-payment-skill/main/references/callback.md). Verify the recovery window before setting worker expiry.
- Refund, reversal and cancellation wire contracts, credentials, duplicate behavior and error tables: not documented (searched: https://zibal.ir/ipg/refund, https://api.zibal.ir/static/helpdocs/ipg.json, https://help.zibal.ir/platform/). Validate with Zibal before enabling automation.
- Confirm the actual merchant's ceiling. The setup article says 2,000,000,000 IRR, and the result table lists 4,000,000,000 IRR as the overall API ceiling. [src: https://help.zibal.ir/article/how-get-and-set-up-online-payment-gateway/] [src: https://api.zibal.ir/static/helpdocs/ipg.json]
- Exact sandbox test-card and failure behavior, domain matching for nested subdomains and fixed foreign egress setup: not documented (searched: https://api.zibal.ir/static/helpdocs/ipg.json, https://help.zibal.ir/article/how-get-and-set-up-online-payment-gateway/, https://t.me/s/zibal_ir/588).
- Presence of `status` on verify `202`, Lazy callback origin and repeat behavior, and whether Lazy can use inquiry: not documented (searched: https://raw.githubusercontent.com/zibalco/zibal-payment-skill/main/references/callback.md, https://api.zibal.ir/static/helpdocs/ipg.json).
- Request deduplication and provider-side uniqueness enforcement of `orderId`: not documented (searched: https://api.zibal.ir/static/helpdocs/ipg.json, https://raw.githubusercontent.com/zibalco/zibal-payment-skill/main/references/callback.md).

## 12. Sources

Primary sources accessed 2026-12-12.

- https://api.zibal.ir/static/helpdocs/ipg.json — provider IPG OpenAPI document, retained copy read on 2026-12-12. Fresh curl attempts failed DNS resolution.
- https://help.zibal.ir/ipg/ — provider API viewer, loading shell visible.
- https://raw.githubusercontent.com/zibalco/zibal-payment-skill/main/references/api.md — provider-published IPG API wire reference consulted on 2026-12-12.
- https://raw.githubusercontent.com/zibalco/zibal-payment-skill/main/references/callback.md — provider-published callback contract and verification algorithm.
- https://raw.githubusercontent.com/zibalco/zibal-payment-skill/main/references/result-codes.md — provider-published code tables.
- https://raw.githubusercontent.com/zibalco/zibal-payment-skill/main/SKILL.md — provider-published snapshot date, test credential and integration guidance.
- https://zibal.ir/ipg — product classification and merchant settlement.
- https://help.zibal.ir/article/how-get-and-set-up-online-payment-gateway/ — onboarding, domain and IP rules, production amount-limit guidance.
- https://zibal.ir/ipg/refund — refund activation, return method and product-level cancellation.
- https://t.me/s/zibal_ir/588 — Zibal's production fallback notice.
- https://raw.githubusercontent.com/zibalco/gateway-php-sample/master/functions.php — older official PHP sample transport and code tables.
- https://raw.githubusercontent.com/zibalco/gateway-php-sample/master/simpleRequest.php — official PHP sample for minimum amount.
- https://raw.githubusercontent.com/zibalco/gateway-php-sample/master/requestAdvanced.php — older official PHP example of split fields.
- https://raw.githubusercontent.com/zibalco/gateway-php-sample/master/callback.php — older official PHP callback sample.

Secondary sources accessed 2026-12-12.

- https://raw.githubusercontent.com/zibalco/zibal-payment-gateway-for-woocommerce/master/class-wc-gateway-zibal.php — Zibal's WooCommerce plugin implementation for corroboration.
- https://raw.githubusercontent.com/shetabit/multipay/master/src/Drivers/Zibal/Zibal.php — shetabit/multipay integration behavior.
- https://docs.rs/zibal/latest/zibal/struct.Client.html — unofficial Rust client's platform operations.
- https://docs.rs/zibal/latest/zibal/platform/struct.RefundRequest.html — unofficial Rust client's reversal input description.

Primary documentation checked on 2026-12-12 but unavailable for field-level verification.

- https://help.zibal.ir/platform/
