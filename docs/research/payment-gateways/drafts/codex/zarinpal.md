# Zarinpal gateway reference

- Slug: `zarinpal` · Kind: intermediary IPG [src: https://www.zarinpal.com/docs/paymentGateway/]
- Researched: 2026-12-12 · Primary docs: https://www.zarinpal.com/docs/paymentGateway/ · API version: REST v4 [src: https://www.zarinpal.com/docs/paymentGateway/connectToGateway]

## 1. Summary

Create a payment with an integer amount, save the returned authority, and send the browser to StartPay. [src: https://www.zarinpal.com/docs/paymentGateway/connectToGateway]
Read the browser callback, match its authority to the attempt, and verify server-side against the saved amount. [src: https://www.zarinpal.com/docs/paymentGateway/connectToGateway] [src: https://www.zarinpal.com/docs/paymentGateway/]
Use IRR for the adapter. Requests can select IRT, while the verify guide specifies IRR. [src: https://www.zarinpal.com/docs/paymentGateway/moreFeatures/currency] [src: https://www.zarinpal.com/docs/paymentGateway/connectToGateway]
A successful verify returns `100` once and `101` on subsequent calls. Accept both in their documented contexts. [src: https://www.zarinpal.com/docs/paymentGateway/connectToGateway]

## 2. Environments

| Environment | REST base | Browser base | Setup |
| --- | --- | --- | --- |
| Production | `https://payment.zarinpal.com/pg/v4/payment/` | `https://payment.zarinpal.com/pg/StartPay/` | Use the live terminal merchant ID. The production authority starts with `A`. [src: https://www.zarinpal.com/docs/paymentGateway/connectToGateway] [src: https://www.zarinpal.com/docs/paymentGateway/] |
| Sandbox | `https://sandbox.zarinpal.com/pg/v4/payment/` | `https://sandbox.zarinpal.com/pg/StartPay/` | Switch hosts for both REST and StartPay. Use any UUID, for example `123e4567-e89b-42d3-a456-426614174000`. Sandbox authorities start with `S`. The sandbox simulates payments without moving funds. [src: https://www.zarinpal.com/docs/paymentGateway/sandBox] [src: https://raw.githubusercontent.com/ZarinPal/ZarinPal-node-SDK/main/src/Zarinpal.ts] [src: https://raw.githubusercontent.com/ZarinPal/ZarinPal-node-SDK/main/src/resources/Payments.ts] |

- Sandbox card fixtures and feature parity for fee calculation, inquiry, unVerified and reverse: not documented (searched: https://www.zarinpal.com/docs/paymentGateway/sandBox, https://raw.githubusercontent.com/ZarinPal/ZarinPal-node-SDK/main/src/Zarinpal.ts).
- Shetabit uses `api.zarinpal.com` for live REST and `www.zarinpal.com` for live StartPay. Use `payment.zarinpal.com` for both because the current connection guide and official SDK agree. [secondary: https://github.com/shetabit/multipay/blob/master/config/payment.php] [src: https://www.zarinpal.com/docs/paymentGateway/connectToGateway] [src: https://raw.githubusercontent.com/ZarinPal/ZarinPal-node-SDK/main/src/Zarinpal.ts] [src: https://raw.githubusercontent.com/ZarinPal/ZarinPal-node-SDK/main/src/resources/Payments.ts]

## 3. Credentials

| Merchant setting | Format and origin | Secret |
| --- | --- | --- |
| `merchant_id` | Zarinpal assigns a unique 36-character string to each merchant gateway. The official SDK's UUID validator expects lowercase hexadecimal groups of length 8-4-4-4-12. In sandbox use a UUID of your choice. [src: https://www.zarinpal.com/docs/paymentGateway/] [src: https://raw.githubusercontent.com/ZarinPal/ZarinPal-node-SDK/main/src/utils/Validator.ts] [src: https://www.zarinpal.com/docs/paymentGateway/sandBox] | Treat as a sealed, server-side credential in this adapter. Provider secrecy classification is not documented (searched: https://www.zarinpal.com/docs/paymentGateway/, https://www.zarinpal.com/docs/paymentGateway/connectToGateway). |
| Server egress IP | Register the site's main server IP with Zarinpal in the gateway settings. Reverse explicitly requires this setting. [src: https://www.zarinpal.com/docs/paymentGateway/] [src: https://www.zarinpal.com/docs/paymentGateway/moreFeatures/reverse] | No. This is terminal configuration. [src: https://www.zarinpal.com/docs/paymentGateway/moreFeatures/reverse] |
| Registered terminal domain | Set the callback to the terminal's registered domain. The precise matching rules for ports and subdomains are not documented (searched: https://www.zarinpal.com/docs/paymentGateway/, https://www.zarinpal.com/docs/paymentGateway/errorList). [src: https://www.zarinpal.com/docs/paymentGateway/errorList] | No. This is terminal configuration. [src: https://www.zarinpal.com/docs/paymentGateway/errorList] |

The REST credentials schema needs only `merchant_id`. Mode, server IP and callback domain belong to deployment or terminal configuration. This schema is an adapter decision based on the documented REST calls. [src: https://raw.githubusercontent.com/ZarinPal/ZarinPal-node-SDK/main/src/Zarinpal.ts] [src: https://www.zarinpal.com/docs/paymentGateway/connectToGateway] [src: https://www.zarinpal.com/docs/paymentGateway/moreFeatures/reverse] [src: https://www.zarinpal.com/docs/paymentGateway/errorList]

## 4. Authentication

- Request, verify, inquiry, unVerified, fee calculation and reverse send `merchant_id` in the JSON body. The official REST client sets `Content-Type: application/json` and `Accept: application/json`. Reverse additionally requires the server IP setting. [src: https://www.zarinpal.com/docs/paymentGateway/connectToGateway] [src: https://www.zarinpal.com/docs/paymentGateway/otherMethods/Inquiry] [src: https://www.zarinpal.com/docs/paymentGateway/otherMethods/unVerified] [src: https://www.zarinpal.com/docs/paymentGateway/otherMethods/feeCalculation] [src: https://www.zarinpal.com/docs/paymentGateway/moreFeatures/reverse] [src: https://raw.githubusercontent.com/ZarinPal/ZarinPal-node-SDK/main/src/Zarinpal.ts]
- StartPay uses the authority in the browser URL. The callback carries query parameters. Callback signature and replay protection are not documented (searched: https://www.zarinpal.com/docs/paymentGateway/connectToGateway). [src: https://www.zarinpal.com/docs/paymentGateway/connectToGateway]
- OAuth grant, token endpoint, token lifetime and refresh are inapplicable to this merchant-ID REST flow. The provider's separate account GraphQL API uses an OAuth access token in `Authorization: Bearer …`. [src: https://raw.githubusercontent.com/ZarinPal/ZarinPal-node-SDK/main/src/Zarinpal.ts] [src: https://www.zarinpal.com/docs/apiDocs/]

## 5. Money

- Send `amount` as an integer JSON number. Use `currency: "IRR"` at request time and the same frozen integer IRR amount for verify. The request also supports `"IRT"`. Its dedicated example interprets `10000` as 10,000 tomans. Verify accepts no `currency` field and describes its amount as rials. [src: https://www.zarinpal.com/docs/paymentGateway/connectToGateway] [src: https://www.zarinpal.com/docs/paymentGateway/moreFeatures/currency]
- The official REST example uses 1,000 IRR and the SDK validators enforce a minimum of 1,000. The provider-hosted Node and PHP guides instead say 10,000 IRR. Use 10,000 IRR as a conservative adapter floor pending confirmation of the terminal's actual lower bound. The IRT minimum is not documented (searched: https://www.zarinpal.com/docs/paymentGateway/moreFeatures/currency, https://www.zarinpal.com/docs/sdk/nodejs/method/request). [src: https://www.zarinpal.com/docs/paymentGateway/connectToGateway] [src: https://raw.githubusercontent.com/ZarinPal/ZarinPal-node-SDK/main/src/utils/Validator.ts] [src: https://raw.githubusercontent.com/ZarinPal/zarinpal-php-sdk/main/src/Validator.php] [src: https://www.zarinpal.com/docs/sdk/nodejs/method/request] [src: https://www.zarinpal.com/docs/sdk/php/method/request]
- Request code `-41` documents a maximum of 100,000,000 tomans (1,000,000,000 IRR). A particular terminal can face a separate limit (`-13`). [src: https://www.zarinpal.com/docs/paymentGateway/errorList]
- The terminal chooses who pays the provider fee, `Merchant` or `Payer`. Fee calculation quotes the fee and a suggested amount. Checkout can also display a merchant-defined payment cost in `cart_data.added_costs.payment` in IRR. Whether that field changes the transaction total or permits merchant fee pass-through is not documented (searched: https://www.zarinpal.com/docs/paymentGateway/moreFeatures/checkout, https://www.zarinpal.com/docs/paymentGateway/otherMethods/feeCalculation, https://www.zarinpal.com/docs/paymentGateway/connectToGateway). Use the submitted `amount` as the verify input. [src: https://www.zarinpal.com/docs/paymentGateway/connectToGateway] [src: https://www.zarinpal.com/docs/paymentGateway/moreFeatures/checkout] [src: https://www.zarinpal.com/docs/paymentGateway/otherMethods/feeCalculation]

## 6. Operations

Examples are minimal adaptations of the cited wire examples. The production URLs below use the sandbox host from §2 for sandbox calls. The eight subsections include six JSON methods and two browser steps. [src: https://www.zarinpal.com/docs/paymentGateway/] [src: https://www.zarinpal.com/docs/paymentGateway/connectToGateway] [src: https://www.zarinpal.com/docs/paymentGateway/sandBox] [src: https://www.zarinpal.com/docs/paymentGateway/otherMethods/feeCalculation] [src: https://www.zarinpal.com/docs/paymentGateway/otherMethods/Inquiry] [src: https://www.zarinpal.com/docs/paymentGateway/otherMethods/unVerified] [src: https://www.zarinpal.com/docs/paymentGateway/moreFeatures/reverse]

### Fee calculation

`POST https://payment.zarinpal.com/pg/v4/payment/feeCalculation.json` · `application/json`. [src: https://www.zarinpal.com/docs/paymentGateway/otherMethods/feeCalculation]

| Request field | Type | Required | Constraints and meaning |
| --- | --- | --- | --- |
| `merchant_id` | string | Yes | Terminal ID from §3. [src: https://www.zarinpal.com/docs/paymentGateway/otherMethods/feeCalculation] [src: https://www.zarinpal.com/docs/paymentGateway/] |
| `amount` | number | Yes | Transaction amount. The table says above 1,000 IRR, while the page notes and SDK say at least 1,000. Use integer IRR for the adapter. [src: https://www.zarinpal.com/docs/paymentGateway/otherMethods/feeCalculation] [src: https://raw.githubusercontent.com/ZarinPal/ZarinPal-node-SDK/main/src/utils/Validator.ts] |
| `currency` | string | No | `IRR` by default. Also accepts `IRT`. Exact IRT conversion semantics for this quote are not documented (searched: https://www.zarinpal.com/docs/paymentGateway/otherMethods/feeCalculation). [src: https://www.zarinpal.com/docs/paymentGateway/otherMethods/feeCalculation] |

| Response field | Type | Meaning |
| --- | --- | --- |
| `data.code`, `data.message` | number, string | `100` and a success message for a successful quote. [src: https://www.zarinpal.com/docs/paymentGateway/otherMethods/feeCalculation] |
| `data.amount`, `data.fee` | number, number | Original amount and fee in IRR. [src: https://www.zarinpal.com/docs/paymentGateway/otherMethods/feeCalculation] |
| `data.fee_type` | string | `Merchant` or `Payer`. [src: https://www.zarinpal.com/docs/paymentGateway/otherMethods/feeCalculation] |
| `data.suggested_amount` | string in table, number in example | Suggested settlement amount. Quoted output has conflicting types in the official page. [src: https://www.zarinpal.com/docs/paymentGateway/otherMethods/feeCalculation] |
| `errors` | array in success example | Empty on success. Failure envelope and HTTP status mapping are not documented (searched: https://www.zarinpal.com/docs/paymentGateway/otherMethods/feeCalculation, https://www.zarinpal.com/docs/paymentGateway/errorList). [src: https://www.zarinpal.com/docs/paymentGateway/otherMethods/feeCalculation] |

Example request and response. [src: https://www.zarinpal.com/docs/paymentGateway/otherMethods/feeCalculation]

```json
{"merchant_id":"xxxxxxxx-xxxx-xxxx-xxxx-xxxxxxxxxxxx","amount":100000,"currency":"IRR"}
```

```json
{"data":{"amount":100000,"fee":4200,"fee_type":"Merchant","suggested_amount":104329,"code":100,"message":"Success"},"errors":[]}
```

Repeating a quote creates no payment. Quote validity and expiry are not documented (searched: https://www.zarinpal.com/docs/paymentGateway/otherMethods/feeCalculation). [src: https://www.zarinpal.com/docs/paymentGateway/otherMethods/feeCalculation]

### Request payment

`POST https://payment.zarinpal.com/pg/v4/payment/request.json` · `application/json`. [src: https://www.zarinpal.com/docs/paymentGateway/connectToGateway]

| Request field | Type | Required | Constraints and meaning |
| --- | --- | --- | --- |
| `merchant_id` | string | Yes | 36-character terminal ID. [src: https://www.zarinpal.com/docs/paymentGateway/connectToGateway] |
| `amount` | integer | Yes | Transaction total in the chosen unit. Limits in §5. [src: https://www.zarinpal.com/docs/paymentGateway/connectToGateway] [src: https://www.zarinpal.com/docs/paymentGateway/errorList] |
| `currency` | string | No | `IRR` by default, or `IRT`. Send `IRR` explicitly for this adapter. [src: https://www.zarinpal.com/docs/paymentGateway/moreFeatures/currency] [src: https://www.zarinpal.com/docs/sdk/nodejs/method/request] |
| `description` | string | Yes | Description up to 500 characters. [src: https://www.zarinpal.com/docs/paymentGateway/connectToGateway] [src: https://www.zarinpal.com/docs/paymentGateway/errorList] |
| `callback_url` | string | Yes | Browser return URL on the registered terminal domain. The SDK expects HTTP or HTTPS. [src: https://www.zarinpal.com/docs/paymentGateway/connectToGateway] [src: https://www.zarinpal.com/docs/paymentGateway/errorList] [src: https://raw.githubusercontent.com/ZarinPal/ZarinPal-node-SDK/main/src/utils/Validator.ts] |
| `referrer_id` | string | No | Affiliate identifier from the Zarinpal panel. Exact format is not documented (searched: https://www.zarinpal.com/docs/paymentGateway/moreFeatures/referrer-id). [src: https://www.zarinpal.com/docs/paymentGateway/moreFeatures/referrer-id] |
| `metadata` | JSON object in examples | No | Optional transaction metadata. The guide calls it an array in its table but shows a keyed object. Use the JSON object. [src: https://www.zarinpal.com/docs/paymentGateway/connectToGateway] [src: https://www.zarinpal.com/docs/paymentGateway/moreFeatures/session-validation] |
| `metadata.mobile` | string | No | Buyer phone. SDK validates `09` followed by nine ASCII digits. The provider may use it for saved cards. [src: https://www.zarinpal.com/docs/paymentGateway/connectToGateway] [src: https://raw.githubusercontent.com/ZarinPal/ZarinPal-node-SDK/main/src/utils/Validator.ts] [src: https://www.zarinpal.com/docs/paymentGateway/moreFeatures/card-pan] |
| `metadata.email` | string | No | Buyer email. The SDK expects a local part, `@` and a dotted domain. [src: https://www.zarinpal.com/docs/paymentGateway/connectToGateway] [src: https://raw.githubusercontent.com/ZarinPal/ZarinPal-node-SDK/main/src/utils/Validator.ts] |
| `metadata.order_id` | string | No | Merchant order number. Deduplication semantics are not documented (searched: https://www.zarinpal.com/docs/paymentGateway/connectToGateway). [src: https://www.zarinpal.com/docs/paymentGateway/connectToGateway] |
| `metadata.auto_verify` | boolean | No | `true` enables automatic bank verification, `false` requires merchant verify, omission inherits the terminal setting. [src: https://www.zarinpal.com/docs/paymentGateway/moreFeatures/session-validation] |
| `metadata.card_pan` | string in JSON example, integer in table | No | A specific preverified 16-digit card. The wire example uses a string, which preserves all digits. A different card fails the restricted payment. [src: https://www.zarinpal.com/docs/paymentGateway/moreFeatures/card-pan] [src: https://raw.githubusercontent.com/ZarinPal/ZarinPal-node-SDK/main/src/utils/Validator.ts] |
| `cart_data` | object | No | Optional checkout display data. Child fields below. [src: https://www.zarinpal.com/docs/paymentGateway/moreFeatures/checkout] |
| `cart_data.items` | array | Within cart | Item objects with required `item_name`, `item_amount` (unit price in IRR), `item_count` and `item_amount_sum` (merchant-calculated unit price × count). The table gives strings, while examples use numbers for amount and count. Requiredness of the array itself is not documented (searched: https://www.zarinpal.com/docs/paymentGateway/moreFeatures/checkout). [src: https://www.zarinpal.com/docs/paymentGateway/moreFeatures/checkout] |
| `cart_data.added_costs` | object | No | Optional `tax`, `payment` and `transport` amounts in IRR. Table gives strings, example uses numbers. [src: https://www.zarinpal.com/docs/paymentGateway/moreFeatures/checkout] |
| `cart_data.deductions` | object | No | Optional `discount` in IRR. Table gives string, example uses number. [src: https://www.zarinpal.com/docs/paymentGateway/moreFeatures/checkout] |
| `wages` | array | No | Split settlement. The PHP SDK sends a top-level array of entries with `iban`, positive `amount` and `description`. The client checks `iban` against `^IR[0-9]{2}[0-9A-Z]{1,24}$` and requires a description of at most 255 bytes. Server-side limits, amount unit and terminal permissions are not documented (searched: https://www.zarinpal.com/docs/paymentGateway/connectToGateway, https://www.zarinpal.com/docs/paymentGateway/errorList). [src: https://raw.githubusercontent.com/ZarinPal/zarinpal-php-sdk/main/src/Endpoint/PaymentGateway/RequestTypes/RequestRequest.php] [src: https://raw.githubusercontent.com/ZarinPal/zarinpal-php-sdk/main/src/Validator.php] |

| Response field | Type | Meaning |
| --- | --- | --- |
| `data.code`, `data.message` | integer, string | `100` and `Success` for accepted creation. [src: https://www.zarinpal.com/docs/paymentGateway/connectToGateway] |
| `data.authority` | string | Unique token for this request. Official SDK validator accepts `^[AS][0-9a-zA-Z]{35}$`. [src: https://www.zarinpal.com/docs/paymentGateway/] [src: https://www.zarinpal.com/docs/paymentGateway/sandBox] [src: https://raw.githubusercontent.com/ZarinPal/ZarinPal-node-SDK/main/src/utils/Validator.ts] |
| `data.fee_type`, `data.fee` | string, integer | Designated fee payer and quoted fee. The request page gives no fee unit (searched: https://www.zarinpal.com/docs/paymentGateway/connectToGateway). The fee quote method specifies IRR for its own fee field. [src: https://www.zarinpal.com/docs/paymentGateway/connectToGateway] [src: https://www.zarinpal.com/docs/paymentGateway/otherMethods/feeCalculation] |
| `errors` | array in success example | Empty on success. The official PHP client reads `errors.code` and `errors.message` on general gateway errors. [src: https://raw.githubusercontent.com/ZarinPal/zarinpal-php-sdk/main/src/Endpoint/PaymentGateway/PaymentGateway.php] Exact per-error envelopes and HTTP statuses are not documented (searched: https://www.zarinpal.com/docs/paymentGateway/connectToGateway, https://www.zarinpal.com/docs/paymentGateway/errorList). Codes in §8. [src: https://www.zarinpal.com/docs/paymentGateway/connectToGateway] [src: https://www.zarinpal.com/docs/paymentGateway/errorList] |

Example request and response. [src: https://www.zarinpal.com/docs/paymentGateway/connectToGateway] [src: https://www.zarinpal.com/docs/paymentGateway/moreFeatures/currency]

```json
{"merchant_id":"xxxxxxxx-xxxx-xxxx-xxxx-xxxxxxxxxxxx","amount":10000,"currency":"IRR","description":"Order 123","callback_url":"https://example.com/payment/callback/attempt-123"}
```

```json
{"data":{"code":100,"message":"Success","authority":"A0000000000000000000000000000wwOGYpd","fee_type":"Merchant","fee":100},"errors":[]}
```

- Idempotency: the overview assigns a unique authority per purchase request. Replay keys and ambiguous-timeout recovery without an authority are not documented (searched: https://www.zarinpal.com/docs/paymentGateway/, https://www.zarinpal.com/docs/paymentGateway/connectToGateway). [src: https://www.zarinpal.com/docs/paymentGateway/]
- Deadline: authority lifetime and a supported `expire_in` field contract are not documented (searched: https://www.zarinpal.com/docs/paymentGateway/connectToGateway, https://www.zarinpal.com/docs/paymentGateway/errorList). Code `-40` mentions the name without giving its request shape or bounds. [src: https://www.zarinpal.com/docs/paymentGateway/errorList]

Use the top-level `referrer_id` placement prescribed by the REST and affiliate guides. The PHP SDK serializer nests it in `metadata`. The dedicated feature guide documents the direct wire contract. [src: https://www.zarinpal.com/docs/paymentGateway/connectToGateway] [src: https://www.zarinpal.com/docs/paymentGateway/moreFeatures/referrer-id] [src: https://raw.githubusercontent.com/ZarinPal/zarinpal-php-sdk/main/src/Endpoint/PaymentGateway/RequestTypes/RequestRequest.php]

### StartPay redirect

Browser `GET https://payment.zarinpal.com/pg/StartPay/{authority}`. This is the merchant's browser redirect target. There is no request body in the documented flow. [src: https://www.zarinpal.com/docs/paymentGateway/connectToGateway] [src: https://raw.githubusercontent.com/ZarinPal/ZarinPal-node-SDK/main/src/resources/Payments.ts] [secondary: https://raw.githubusercontent.com/shetabit/multipay/master/src/Drivers/Zarinpal/Strategies/Normal.php]

| Request field | Type | Required | Constraints and meaning |
| --- | --- | --- | --- |
| `authority` | string path segment | Yes | Exact token from request. Preserve its case and environment. [src: https://www.zarinpal.com/docs/paymentGateway/connectToGateway] [src: https://www.zarinpal.com/docs/paymentGateway/] [src: https://www.zarinpal.com/docs/paymentGateway/sandBox] |

| Response | Type | Meaning |
| --- | --- | --- |
| Payment navigation | Browser page or redirect | Starts the hosted checkout. Gateway HTTP status, content type and error body are not documented (searched: https://www.zarinpal.com/docs/paymentGateway/connectToGateway). [src: https://www.zarinpal.com/docs/paymentGateway/connectToGateway] |

Example merchant response header and resulting browser request. [src: https://www.zarinpal.com/docs/paymentGateway/connectToGateway]

```http
Location: https://payment.zarinpal.com/pg/StartPay/A0000000000000000000000000000wwOGYpd

GET /pg/StartPay/A0000000000000000000000000000wwOGYpd HTTP/1.1
Host: payment.zarinpal.com
```

Repeat navigation behavior and checkout expiry are not documented (searched: https://www.zarinpal.com/docs/paymentGateway/connectToGateway, https://www.zarinpal.com/docs/paymentGateway/sandBox).

### Browser callback

Browser `GET` to the merchant's `callback_url`. Query parameters carry the return data. No request body or content type is shown. [src: https://www.zarinpal.com/docs/paymentGateway/connectToGateway] [src: https://www.zarinpal.com/docs/sdk/php/method/verify]

| Request field | Type | Required | Constraints and meaning |
| --- | --- | --- | --- |
| `Authority` | string query parameter | Yes in documented return | Case-sensitive name. Token from initial request. [src: https://www.zarinpal.com/docs/paymentGateway/connectToGateway] |
| `Status` | string query parameter | Yes in documented return | `OK` or `NOK`. `NOK` covers both cancellation and failure. [src: https://www.zarinpal.com/docs/paymentGateway/connectToGateway] |

| Response | Type | Meaning |
| --- | --- | --- |
| Merchant response | Merchant-defined | Gateway does not prescribe a response schema or acknowledgement. Not documented (searched: https://www.zarinpal.com/docs/paymentGateway/connectToGateway). |

Example incoming request. [src: https://www.zarinpal.com/docs/paymentGateway/connectToGateway]

```http
GET /payment/callback/attempt-123?Authority=A0000000000000000000000000000wwOGYpd&Status=OK HTTP/1.1
Host: example.com
```

Example callback response, callback retry guarantee and delivery deadline are not documented (searched: https://www.zarinpal.com/docs/paymentGateway/connectToGateway, https://www.zarinpal.com/docs/paymentGateway/sandBox). For repeated `OK` callbacks, use the stored attempt and verify semantics below. [src: https://www.zarinpal.com/docs/paymentGateway/connectToGateway]

### Verify

`POST https://payment.zarinpal.com/pg/v4/payment/verify.json` · `application/json`. [src: https://www.zarinpal.com/docs/paymentGateway/connectToGateway]

| Request field | Type | Required | Constraints and meaning |
| --- | --- | --- | --- |
| `merchant_id` | string | Yes | 36-character ID used for this payment. [src: https://www.zarinpal.com/docs/paymentGateway/connectToGateway] |
| `amount` | integer | Yes | Original expected amount in IRR. The provider documents `-50` for an amount mismatch. [src: https://www.zarinpal.com/docs/paymentGateway/connectToGateway] [src: https://www.zarinpal.com/docs/paymentGateway/errorList] |
| `authority` | string | Yes | Token from the original payment request. [src: https://www.zarinpal.com/docs/paymentGateway/connectToGateway] |

| Response field | Type | Meaning |
| --- | --- | --- |
| `data.code`, `data.message` | integer, string | `100` first successful verification, `101` subsequently. The `100` example says `Verified`. [src: https://www.zarinpal.com/docs/paymentGateway/connectToGateway] |
| `data.ref_id` | integer | Provider's payment reference for tracking. Shetabit expects a reference on `101`. A provider guarantee on `101` and numeric bounds are not documented (searched: https://www.zarinpal.com/docs/paymentGateway/connectToGateway, https://www.zarinpal.com/docs/paymentGateway/errorList). [src: https://www.zarinpal.com/docs/paymentGateway/] [src: https://www.zarinpal.com/docs/paymentGateway/connectToGateway] [secondary: https://raw.githubusercontent.com/shetabit/multipay/master/src/Drivers/Zarinpal/Strategies/Normal.php] |
| `data.order_id` | not documented (searched: https://www.zarinpal.com/docs/paymentGateway/connectToGateway) | Shetabit reads this field when present. [secondary: https://raw.githubusercontent.com/shetabit/multipay/master/src/Drivers/Zarinpal/Strategies/Normal.php] |
| `data.authority` | string in PHP DTO | The PHP model declares it. Its wire presence is not documented (searched: https://www.zarinpal.com/docs/paymentGateway/connectToGateway, https://raw.githubusercontent.com/ZarinPal/zarinpal-php-sdk/main/src/Endpoint/PaymentGateway/ResponseTypes/VerifyResponse.php). [src: https://raw.githubusercontent.com/ZarinPal/zarinpal-php-sdk/main/src/Endpoint/PaymentGateway/ResponseTypes/VerifyResponse.php] |
| `data.card_pan`, `data.card_hash` | string, string | Masked card PAN and SHA-256 card hash. [src: https://www.zarinpal.com/docs/paymentGateway/connectToGateway] |
| `data.fee_type`, `data.fee` | string, integer | Terminal-selected fee payer and fee amount. Verify fee unit is not documented (searched: https://www.zarinpal.com/docs/paymentGateway/connectToGateway). [src: https://www.zarinpal.com/docs/paymentGateway/connectToGateway] |
| `errors` | array in success example | Empty on success. The official PHP client reads `errors.code` and `errors.message` on general gateway errors. [src: https://raw.githubusercontent.com/ZarinPal/zarinpal-php-sdk/main/src/Endpoint/PaymentGateway/PaymentGateway.php] Exact verify error response envelopes and HTTP codes are not documented (searched: https://www.zarinpal.com/docs/paymentGateway/connectToGateway, https://www.zarinpal.com/docs/paymentGateway/errorList). See §8 for provider codes. [src: https://www.zarinpal.com/docs/paymentGateway/connectToGateway] [src: https://www.zarinpal.com/docs/paymentGateway/errorList] |

Example request and response. The illustrative hash is abbreviated. [src: https://www.zarinpal.com/docs/paymentGateway/connectToGateway]

```json
{"merchant_id":"xxxxxxxx-xxxx-xxxx-xxxx-xxxxxxxxxxxx","amount":10000,"authority":"A0000000000000000000000000000wwOGYpd"}
```

```json
{"data":{"code":100,"message":"Verified","card_hash":"<SHA-256 hex>","card_pan":"502229******5995","ref_id":201,"fee_type":"Merchant","fee":0},"errors":[]}
```

- Idempotency: first success returns `100`, subsequent verifies of the same transaction return `101`. The documented success lacks an echoed amount. For `100`, associate the verified amount with the exact frozen IRR input accepted by the gateway. Amount revalidation on `101` is not documented (searched: https://www.zarinpal.com/docs/paymentGateway/connectToGateway, https://www.zarinpal.com/docs/paymentGateway/errorList). [src: https://www.zarinpal.com/docs/paymentGateway/connectToGateway] [src: https://www.zarinpal.com/docs/paymentGateway/errorList]
- Deadline: with manual verification, funds return to the buyer if the PSP window elapses. Its duration and clock origin are not documented (searched: https://www.zarinpal.com/docs/paymentGateway/moreFeatures/session-validation, https://www.zarinpal.com/docs/paymentGateway/connectToGateway). [src: https://www.zarinpal.com/docs/paymentGateway/moreFeatures/session-validation]
- Settle/confirm: a separate REST call is not documented (searched: https://www.zarinpal.com/docs/paymentGateway/, https://www.zarinpal.com/docs/paymentGateway/moreFeatures/session-validation). Verify initiates the final PSP check in manual mode. [src: https://www.zarinpal.com/docs/paymentGateway/moreFeatures/session-validation]

### Inquiry

`POST https://payment.zarinpal.com/pg/v4/payment/inquiry.json` · `application/json`. [src: https://www.zarinpal.com/docs/paymentGateway/otherMethods/Inquiry]

| Request field | Type | Required | Constraints and meaning |
| --- | --- | --- | --- |
| `merchant_id` | string | Yes | 36-character terminal ID. [src: https://www.zarinpal.com/docs/paymentGateway/otherMethods/Inquiry] |
| `authority` | string | Yes | Token for the transaction to inspect. [src: https://www.zarinpal.com/docs/paymentGateway/otherMethods/Inquiry] |

| Response field | Type | Meaning |
| --- | --- | --- |
| `data.status` | string enum | `VERIFIED`, `PAID`, `IN_BANK`, `FAILED` or `REVERSED`. See §8. [src: https://www.zarinpal.com/docs/paymentGateway/otherMethods/Inquiry] |
| `data.code`, `data.message` | integer, string | Inquiry result. `100` indicates the lookup succeeded. [src: https://www.zarinpal.com/docs/paymentGateway/otherMethods/Inquiry] |
| `errors` | empty array or object in examples | On the documented invalid authority path, `errors.authority` is a string array with the message and `"-54"`. [src: https://www.zarinpal.com/docs/paymentGateway/otherMethods/Inquiry] |
| `message` | string on error | Top-level error summary in the invalid authority example. [src: https://www.zarinpal.com/docs/paymentGateway/otherMethods/Inquiry] |

Example request, success and error. [src: https://www.zarinpal.com/docs/paymentGateway/otherMethods/Inquiry]

```json
{"merchant_id":"xxxxxxxx-xxxx-xxxx-xxxx-xxxxxxxxxxxx","authority":"A0000000000000000000000000000wwOGYpd"}
```

```json
{"data":{"status":"PAID","code":100,"message":"Success"},"errors":[]}
```

```json
{"message":"Invalid authority","errors":{"authority":["Invalid authority.","-54"]}}
```

Repeated calls read current status and do not verify. Inquiry lookback, freshness and retry limits are not documented (searched: https://www.zarinpal.com/docs/paymentGateway/otherMethods/Inquiry). [src: https://www.zarinpal.com/docs/paymentGateway/otherMethods/Inquiry]

### List unverified payments

`POST https://payment.zarinpal.com/pg/v4/payment/unVerified.json` · `application/json`. Preserve the capital `V`. [src: https://www.zarinpal.com/docs/paymentGateway/otherMethods/unVerified] [src: https://raw.githubusercontent.com/ZarinPal/ZarinPal-node-SDK/main/src/resources/Unverified.ts] [src: https://raw.githubusercontent.com/ZarinPal/ZarinPal-node-SDK/main/src/Zarinpal.ts]

| Request field | Type | Required | Constraints and meaning |
| --- | --- | --- | --- |
| `merchant_id` | string | Yes | 36-character terminal ID. [src: https://www.zarinpal.com/docs/paymentGateway/otherMethods/unVerified] |

| Response field | Type | Meaning |
| --- | --- | --- |
| `data.code`, `data.message` | integer in table, string code in example | Success code `"100"` and message in the example. [src: https://www.zarinpal.com/docs/paymentGateway/otherMethods/unVerified] |
| `data.authorities` | array in example and SDK docs, string in REST table | Latest 100 successful payments awaiting verification. The JSON example gives records with the fields below. [src: https://www.zarinpal.com/docs/paymentGateway/otherMethods/unVerified] [src: https://www.zarinpal.com/docs/sdk/nodejs/method/unVerified] |
| `authority`, `amount` | string, integer in example | Payment token and amount. Unit for this list is not documented (searched: https://www.zarinpal.com/docs/paymentGateway/otherMethods/unVerified). [src: https://www.zarinpal.com/docs/paymentGateway/otherMethods/unVerified] |
| `callback_url`, `referer`, `date` | strings in example | Return target, referring page, and timestamp in `YYYY-MM-DD HH:mm:ss` form. Timestamp zone is not documented (searched: https://www.zarinpal.com/docs/paymentGateway/otherMethods/unVerified). [src: https://www.zarinpal.com/docs/paymentGateway/otherMethods/unVerified] |
| `errors` | not documented (searched: https://www.zarinpal.com/docs/paymentGateway/otherMethods/unVerified, https://www.zarinpal.com/docs/paymentGateway/errorList) | The success example omits this field. [src: https://www.zarinpal.com/docs/paymentGateway/otherMethods/unVerified] |

Example request and response. [src: https://www.zarinpal.com/docs/paymentGateway/otherMethods/unVerified] [src: https://raw.githubusercontent.com/ZarinPal/ZarinPal-node-SDK/main/src/resources/Unverified.ts] [src: https://raw.githubusercontent.com/ZarinPal/ZarinPal-node-SDK/main/src/Zarinpal.ts]

```json
{"merchant_id":"xxxxxxxx-xxxx-xxxx-xxxx-xxxxxxxxxxxx"}
```

```json
{"data":{"code":"100","message":"Success","authorities":[{"authority":"A0000000000000000000000000000wwOGYpd","amount":50500,"callback_url":"https://example.com/verify","referer":"https://example.com/cart","date":"2020-07-01 17:33:25"}]}}
```

Repeating this read returns the current latest records. Pagination and time limit are not documented (searched: https://www.zarinpal.com/docs/paymentGateway/otherMethods/unVerified). The 100-record cap means absence is inconclusive. [src: https://www.zarinpal.com/docs/paymentGateway/otherMethods/unVerified]

### Reverse

`POST https://payment.zarinpal.com/pg/v4/payment/reverse.json` · `application/json`. A successful transaction can be returned to the buyer without a reversal fee within 30 minutes after payment. Configure the terminal's server IP first. [src: https://www.zarinpal.com/docs/paymentGateway/moreFeatures/reverse]

| Request field | Type | Required | Constraints and meaning |
| --- | --- | --- | --- |
| `merchant_id` | string | Yes | 36-character terminal ID with IP setting active. [src: https://www.zarinpal.com/docs/paymentGateway/moreFeatures/reverse] |
| `authority` | string | Yes | Token of the successful payment. There is no partial amount field in the documented request. [src: https://www.zarinpal.com/docs/paymentGateway/moreFeatures/reverse] |

| Response field | Type | Meaning |
| --- | --- | --- |
| `data.code`, `data.message` | integer, string | `100` and `Reversed` on success. [src: https://www.zarinpal.com/docs/paymentGateway/moreFeatures/reverse] |
| `errors` | array on success, object on error | On failure, `data` is `{}` and `errors` includes integer `code`, string `message` and array `validations`. Codes `-60` through `-63` in §8. [src: https://www.zarinpal.com/docs/paymentGateway/moreFeatures/reverse] [src: https://www.zarinpal.com/docs/paymentGateway/errorList] |

Example request, success and error. [src: https://www.zarinpal.com/docs/paymentGateway/moreFeatures/reverse]

```json
{"merchant_id":"xxxxxxxx-xxxx-xxxx-xxxx-xxxxxxxxxxxx","authority":"A0000000000000000000000000000wwOGYpd"}
```

```json
{"data":{"code":100,"message":"Reversed"},"errors":[]}
```

```json
{"data":{},"errors":{"code":-61,"message":"Session is not in success status.","validations":[]}}
```

- Idempotency: `-61` can mean the payment was unsuccessful or already reversed. After an ambiguous reverse response, use inquiry to check for `REVERSED`. An idempotency key is not documented (searched: https://www.zarinpal.com/docs/paymentGateway/moreFeatures/reverse, https://www.zarinpal.com/docs/paymentGateway/errorList). [src: https://www.zarinpal.com/docs/paymentGateway/errorList] [src: https://www.zarinpal.com/docs/paymentGateway/otherMethods/Inquiry] [src: https://www.zarinpal.com/docs/paymentGateway/moreFeatures/reverse]
- Deadline: at most 30 minutes after payment. `-63` reports expiry. Eligibility for each pre- and post-verify state is not documented (searched: https://www.zarinpal.com/docs/paymentGateway/moreFeatures/reverse, https://www.zarinpal.com/docs/paymentGateway/errorList). [src: https://www.zarinpal.com/docs/paymentGateway/moreFeatures/reverse] [src: https://www.zarinpal.com/docs/paymentGateway/errorList]

Separate REST v4 cancel, update and refund operations: not documented (searched: https://www.zarinpal.com/docs/paymentGateway/, https://www.zarinpal.com/docs/paymentGateway/connectToGateway, https://raw.githubusercontent.com/ZarinPal/ZarinPal-node-SDK/main/src/resources/Refunds.ts). The official SDK implements refund creation and lookup through the separate OAuth-backed GraphQL account API (`AddRefund`, `GetRefund`, `GetRefunds`). Do not wire those mutations or the short-window reverse into the REST adapter's general refund capability. [src: https://www.zarinpal.com/docs/paymentGateway/] [src: https://raw.githubusercontent.com/ZarinPal/ZarinPal-node-SDK/main/src/resources/Refunds.ts] [src: https://raw.githubusercontent.com/ZarinPal/ZarinPal-node-SDK/main/src/Zarinpal.ts] [src: https://www.zarinpal.com/docs/apiDocs/]

## 7. Callback

The buyer returns to the supplied `callback_url` through a browser GET carrying exactly the documented query parameters below. [src: https://www.zarinpal.com/docs/paymentGateway/connectToGateway] [src: https://www.zarinpal.com/docs/sdk/php/method/verify]

| Parameter | Meaning | Adapter handling |
| --- | --- | --- |
| `Authority` | Original payment token. [src: https://www.zarinpal.com/docs/paymentGateway/connectToGateway] | Compare with the authority stored for the local attempt before using it. [src: https://www.zarinpal.com/docs/paymentGateway/connectToGateway] [src: https://www.zarinpal.com/docs/paymentGateway/] |
| `Status=OK` | Browser reported the successful path. [src: https://www.zarinpal.com/docs/paymentGateway/connectToGateway] | Treat as `pending` until server-side verify confirms. Use the stored authority, amount and terminal. [src: https://www.zarinpal.com/docs/paymentGateway/connectToGateway] [src: https://www.zarinpal.com/docs/paymentGateway/errorList] |
| `Status=NOK` | Browser reported cancellation or failure. [src: https://www.zarinpal.com/docs/paymentGateway/connectToGateway] | Treat as an unsuccessful hint and skip callback-triggered verify, as the guide directs. The callback cannot distinguish failure from cancellation. [src: https://www.zarinpal.com/docs/paymentGateway/connectToGateway] |

There is no amount, reference ID or signature in the documented return. Use the provider's verify response for payment confirmation and its reference. Missing-parameter and malformed-parameter behavior is not documented (searched: https://www.zarinpal.com/docs/paymentGateway/connectToGateway). [src: https://www.zarinpal.com/docs/paymentGateway/connectToGateway]

## 8. Status and error codes

Outcomes below are adapter mappings. Interpret `100` in the context of its operation. Persian descriptions paraphrase the cited source. The validation bullets under `-9` are reasons within that code, rather than distinct API statuses. [src: https://www.zarinpal.com/docs/paymentGateway/errorList] [src: https://www.zarinpal.com/docs/paymentGateway/connectToGateway]

| Code / context | English meaning | Persian description | Adapter outcome |
| --- | --- | --- | --- |
| `-9` | Invalid request. Documented reasons include missing merchant ID or callback URL, missing or overlong description, amount outside bounds and invalid referral code. | داده‌های درخواست معتبر نیستند. | `failed` [src: https://www.zarinpal.com/docs/paymentGateway/errorList] |
| `-10` | Invalid terminal merchant ID or IP. | شناسه پذیرنده یا نشانی آی‌پی معتبر نیست. | `failed` [src: https://www.zarinpal.com/docs/paymentGateway/errorList] |
| `-11` | Terminal inactive. Contact support. | درگاه فعال نیست. با پشتیبانی تماس بگیرید. | `failed` [src: https://www.zarinpal.com/docs/paymentGateway/errorList] |
| `-12` | Too many attempts in a short period. Try later. | تعداد تلاش‌ها در مدت کوتاه از حد مجاز گذشته است. | `retryable` [src: https://www.zarinpal.com/docs/paymentGateway/errorList] |
| `-13` | Terminal transaction limit reached. Documentation directs the merchant to complete its documents. | سقف تراکنش درگاه پر شده است. مدارک پذیرنده باید تکمیل شود. | `failed` [src: https://www.zarinpal.com/docs/paymentGateway/errorList] |
| `-14` | Callback domain differs from the terminal's registered domain. | دامنه بازگشت با دامنه درگاه یکسان نیست. | `failed` [src: https://www.zarinpal.com/docs/paymentGateway/errorList] |
| `-15` | Terminal suspended. Contact support. | درگاه به حالت تعلیق درآمده است. | `failed` [src: https://www.zarinpal.com/docs/paymentGateway/errorList] |
| `-16` | Merchant verification tier below Silver. | سطح تأیید پذیرنده به نقره‌ای نرسیده است. | `failed` [src: https://www.zarinpal.com/docs/paymentGateway/errorList] |
| `-17` | Merchant restricted at Blue tier. | پذیرنده مشمول محدودیت سطح آبی است. | `failed` [src: https://www.zarinpal.com/docs/paymentGateway/errorList] |
| `-18` | Referring address differs from the registered domain. | نشانی ارجاع با دامنه ثبت‌شده مطابقت ندارد. | `failed` [src: https://www.zarinpal.com/docs/paymentGateway/errorList] |
| `-19` | Terminal barred from creating transactions. | ثبت تراکنش برای این درگاه مجاز نیست. | `failed` [src: https://www.zarinpal.com/docs/paymentGateway/errorList] |
| `-40` | Invalid extra parameter `expire_in`. | not documented (searched: https://www.zarinpal.com/docs/paymentGateway/errorList) | `failed` [src: https://www.zarinpal.com/docs/paymentGateway/errorList] |
| `-41` | Amount exceeds the 100 million toman maximum. | مبلغ از سقف صد میلیون تومان بیشتر است. | `failed` [src: https://www.zarinpal.com/docs/paymentGateway/errorList] |
| `-50` | Verify amount differs from paid amount. | مبلغ پرداختی و مبلغ ارسالی برای تأیید برابر نیستند. | `failed` [src: https://www.zarinpal.com/docs/paymentGateway/errorList] |
| `-51` | No active paid attempt on the session. | پرداخت به نتیجه نرسیده است. | `failed` [src: https://www.zarinpal.com/docs/paymentGateway/errorList] |
| `-52` | Unexpected verify error. Contact support. | خطای پیش‌بینی‌نشده رخ داده است. با پشتیبانی تماس بگیرید. | `retryable` as an ambiguous verify outcome. Automatic retry eligibility is not documented (searched: https://www.zarinpal.com/docs/paymentGateway/errorList). [src: https://www.zarinpal.com/docs/paymentGateway/errorList] |
| `-53` | Payment session belongs to another merchant. | تراکنش به پذیرنده فعلی تعلق ندارد. | `failed` [src: https://www.zarinpal.com/docs/paymentGateway/errorList] |
| `-54` | Invalid authority. Inquiry can return it as a string in a field error. | شناسه آتوریتی معتبر نیست. | `failed` [src: https://www.zarinpal.com/docs/paymentGateway/errorList] [src: https://www.zarinpal.com/docs/paymentGateway/otherMethods/Inquiry] |
| `-55` | Manual payment request not found. | درخواست پرداخت پیدا نشد. | `failed` [src: https://www.zarinpal.com/docs/paymentGateway/errorList] |
| `-60` | Bank cannot reverse the payment. | بانک نمی‌تواند مبلغ این تراکنش را برگرداند. | `failed` [src: https://www.zarinpal.com/docs/paymentGateway/errorList] [src: https://www.zarinpal.com/docs/paymentGateway/moreFeatures/reverse] |
| `-61` | Payment unsuccessful or already reversed. | تراکنش موفق نبوده یا قبلاً برگشت خورده است. | `failed` for the call, `cancelled` only if inquiry confirms `REVERSED`. [src: https://www.zarinpal.com/docs/paymentGateway/errorList] [src: https://www.zarinpal.com/docs/paymentGateway/otherMethods/Inquiry] |
| `-62` | Terminal IP restriction must be enabled. | نشانی آی‌پی درگاه تنظیم نشده است. | `failed` [src: https://www.zarinpal.com/docs/paymentGateway/errorList] [src: https://www.zarinpal.com/docs/paymentGateway/moreFeatures/reverse] |
| `-63` | 30-minute reversal window elapsed. | مهلت نیم‌ساعته برگشت تراکنش پایان یافته است. | `failed` [src: https://www.zarinpal.com/docs/paymentGateway/errorList] [src: https://www.zarinpal.com/docs/paymentGateway/moreFeatures/reverse] |
| `100` verify | First successful payment verification. | تأیید پرداخت انجام شد. | `paid` [src: https://www.zarinpal.com/docs/paymentGateway/errorList] [src: https://www.zarinpal.com/docs/paymentGateway/connectToGateway] |
| `100` request, fee quote, inquiry or unVerified | Successful API operation. The list example uses `"100"`. | درخواست با موفقیت انجام شد. | `pending` at payment level. For inquiry, use the status below. [src: https://www.zarinpal.com/docs/paymentGateway/errorList] [src: https://www.zarinpal.com/docs/paymentGateway/connectToGateway] [src: https://www.zarinpal.com/docs/paymentGateway/otherMethods/feeCalculation] [src: https://www.zarinpal.com/docs/paymentGateway/otherMethods/Inquiry] [src: https://www.zarinpal.com/docs/paymentGateway/otherMethods/unVerified] |
| `100` reverse | Transaction successfully reversed. | مبلغ تراکنش برگشت خورد. | `cancelled` [src: https://www.zarinpal.com/docs/paymentGateway/moreFeatures/reverse] |
| `101` verify | Payment was previously verified. | تأیید این تراکنش پیش‌تر انجام شده است. | `already-verified` [src: https://www.zarinpal.com/docs/paymentGateway/errorList] [src: https://www.zarinpal.com/docs/paymentGateway/connectToGateway] |
| `429` affiliate request | Invalid referral-code format rejects the request. HTTP versus application code is not documented (searched: https://www.zarinpal.com/docs/paymentGateway/moreFeatures/referrer-id). | ساختار کد معرف درست نیست. | `failed` [src: https://www.zarinpal.com/docs/paymentGateway/moreFeatures/referrer-id] |
| `VERIFIED` inquiry | Transaction verified. | تراکنش تأیید شده است. | `already-verified` as a status hint. Verify for local confirmation. [src: https://www.zarinpal.com/docs/paymentGateway/otherMethods/Inquiry] |
| `PAID` inquiry | Paid and awaiting verification. | پرداخت شده و در انتظار تأیید است. | `pending`, then verify. [src: https://www.zarinpal.com/docs/paymentGateway/otherMethods/Inquiry] [src: https://www.zarinpal.com/docs/paymentGateway/connectToGateway] |
| `IN_BANK` inquiry | Payment in progress. | پرداخت در حال انجام است. | `pending` [src: https://www.zarinpal.com/docs/paymentGateway/otherMethods/Inquiry] |
| `FAILED` inquiry | Payment failed or remained incomplete. | پرداخت به پایان نرسیده است. | `failed` [src: https://www.zarinpal.com/docs/paymentGateway/otherMethods/Inquiry] |
| `REVERSED` inquiry | Transaction reversed. | مبلغ به خریدار برگشت داده شده است. | `cancelled` [src: https://www.zarinpal.com/docs/paymentGateway/otherMethods/Inquiry] [src: https://www.zarinpal.com/docs/paymentGateway/moreFeatures/reverse] |
| `OK` callback | Browser reports successful payment path. | مسیر بازگشت موفق گزارش شده است. | `pending` until verify. [src: https://www.zarinpal.com/docs/paymentGateway/connectToGateway] |
| `NOK` callback | Browser reports failed or cancelled payment. | پرداخت ناموفق بوده یا خریدار آن را لغو کرده است. | `failed` as a hint covering cancellation too. [src: https://www.zarinpal.com/docs/paymentGateway/connectToGateway] |

Affiliate decoding failure, missing affiliate, self-referral and an already-referred terminal silently ignore the affiliate field. Those cases have no separate documented code. [src: https://www.zarinpal.com/docs/paymentGateway/moreFeatures/referrer-id]

Shetabit maps `-18` to a callback domain mismatch. Use the provider error list because it distinguishes `-14` for the callback and `-18` for the referrer. [src: https://www.zarinpal.com/docs/paymentGateway/errorList] [secondary: https://raw.githubusercontent.com/shetabit/multipay/master/src/Drivers/Zarinpal/Strategies/Normal.php]

Shetabit also lists these split-settlement codes. They are secondary-only. Provider definitions are not documented (searched: https://www.zarinpal.com/docs/paymentGateway/errorList, https://raw.githubusercontent.com/ZarinPal/zarinpal-php-sdk/main/src/Validator.php). [secondary: https://raw.githubusercontent.com/shetabit/multipay/master/src/Drivers/Zarinpal/Strategies/Normal.php]

| Code | English meaning | Persian description | Adapter outcome |
| --- | --- | --- | --- |
| `-30` | Terminal lacks floating split-settlement access. | دسترسی به تسویه اشتراکی شناور وجود ندارد. | `failed` [secondary: https://raw.githubusercontent.com/shetabit/multipay/master/src/Drivers/Zarinpal/Strategies/Normal.php] |
| `-31` | Settlement bank account must be added or split values are invalid. | حساب تسویه باید به پنل اضافه شود یا مقادیر تسهیم بررسی شود. | `failed` [secondary: https://raw.githubusercontent.com/shetabit/multipay/master/src/Drivers/Zarinpal/Strategies/Normal.php] |
| `-32` | Invalid split values. | مقادیر تسهیم معتبر نیستند. | `failed` [secondary: https://raw.githubusercontent.com/shetabit/multipay/master/src/Drivers/Zarinpal/Strategies/Normal.php] |
| `-33` | Invalid split percentages. | درصدهای تسهیم معتبر نیستند. | `failed` [secondary: https://raw.githubusercontent.com/shetabit/multipay/master/src/Drivers/Zarinpal/Strategies/Normal.php] |
| `-34` | Split amount exceeds transaction total. | مبلغ تسهیم از مبلغ کل بیشتر است. | `failed` [secondary: https://raw.githubusercontent.com/shetabit/multipay/master/src/Drivers/Zarinpal/Strategies/Normal.php] |
| `-35` | Too many split recipients. | تعداد دریافت‌کنندگان بیشتر از حد مجاز است. | `failed` [secondary: https://raw.githubusercontent.com/shetabit/multipay/master/src/Drivers/Zarinpal/Strategies/Normal.php] |
| `-39` | Invalid wages data. | اطلاعات تسهیم معتبر نیست. | `failed` [secondary: https://raw.githubusercontent.com/shetabit/multipay/master/src/Drivers/Zarinpal/Strategies/Normal.php] |

## 9. BNPL specifics

not applicable [src: https://www.zarinpal.com/docs/paymentGateway/]

## 10. Gotchas

- Request and inquiry can both return `100` before a payment is verified. For reconciliation, use inquiry to decide whether to call verify. It does not confirm the paid amount or provide the verify reference. [src: https://www.zarinpal.com/docs/paymentGateway/connectToGateway] [src: https://www.zarinpal.com/docs/paymentGateway/otherMethods/Inquiry]
- Configure manual verification for a flow that owns final confirmation. `metadata.auto_verify: false` overrides the terminal's automatic setting per payment. In this mode, delayed verification can result in funds returning to the buyer. [src: https://www.zarinpal.com/docs/paymentGateway/moreFeatures/session-validation]
- Keep the frozen IRR amount on the attempt. Request may accept IRT, while verify specifies IRR and provides no returned amount. Never add the fee to verify's amount based on a quote or callback. [src: https://www.zarinpal.com/docs/paymentGateway/connectToGateway] [src: https://www.zarinpal.com/docs/paymentGateway/moreFeatures/currency] [src: https://www.zarinpal.com/docs/paymentGateway/otherMethods/feeCalculation] [src: https://www.zarinpal.com/docs/paymentGateway/errorList]
- Authority is opaque and case-sensitive. Its A/S-prefixed alphanumeric form differs from the merchant ID's hyphenated UUID form. [src: https://www.zarinpal.com/docs/paymentGateway/] [src: https://www.zarinpal.com/docs/paymentGateway/sandBox] [src: https://raw.githubusercontent.com/ZarinPal/ZarinPal-node-SDK/main/src/utils/Validator.ts]
- Separate `data.code` from HTTP status. Parse documented error shapes per method. Inquiry can return `errors.authority`, while reverse can return `errors.code` with `data: {}`. [src: https://www.zarinpal.com/docs/paymentGateway/otherMethods/Inquiry] [src: https://www.zarinpal.com/docs/paymentGateway/moreFeatures/reverse]
- A missing callback does not rule out payment. Inquiry and the bounded unVerified list support recovery. Verify still supplies the payment proof. [src: https://www.zarinpal.com/docs/paymentGateway/moreFeatures/session-validation] [src: https://www.zarinpal.com/docs/paymentGateway/otherMethods/Inquiry] [src: https://www.zarinpal.com/docs/paymentGateway/otherMethods/unVerified] [src: https://www.zarinpal.com/docs/paymentGateway/connectToGateway]
- Keep customer phone, email, card inputs and card hash out of shared provider data. This is an adapter redaction decision based on the documented fields. [src: https://www.zarinpal.com/docs/paymentGateway/connectToGateway] [src: https://www.zarinpal.com/docs/paymentGateway/moreFeatures/card-pan]
- Reverse requires IP configuration and is time-bound. The 30-minute reversal window does not establish a verify deadline. [src: https://www.zarinpal.com/docs/paymentGateway/moreFeatures/reverse] [src: https://www.zarinpal.com/docs/paymentGateway/moreFeatures/session-validation]
- For checkout display and card restrictions, the official tables and examples disagree on some JSON types. Keep those optional payloads out of the basic payment request until their exact wire types are verified. [src: https://www.zarinpal.com/docs/paymentGateway/moreFeatures/checkout] [src: https://www.zarinpal.com/docs/paymentGateway/moreFeatures/card-pan]

## 11. Open questions

- Exact manual verification deadline, its starting event and any PSP variation: not documented (searched: https://www.zarinpal.com/docs/paymentGateway/moreFeatures/session-validation, https://www.zarinpal.com/docs/paymentGateway/connectToGateway). Confirm before setting the reconciliation interval.
- When `101` returns `ref_id` and whether it revalidates the submitted amount, especially after automatic verification or a lost first response: not documented (searched: https://www.zarinpal.com/docs/paymentGateway/connectToGateway, https://www.zarinpal.com/docs/paymentGateway/errorList).
- Authority lifetime, `expire_in` schema and safe retry behavior when create times out before a token is received: not documented (searched: https://www.zarinpal.com/docs/paymentGateway/connectToGateway, https://www.zarinpal.com/docs/paymentGateway/errorList).
- Exact verify amount semantics after requesting IRT or using a payer-paid fee. The guide specifies IRR and links back from IRT without a paired example. A worked confirmation of these combinations is not documented (searched: https://www.zarinpal.com/docs/paymentGateway/connectToGateway, https://www.zarinpal.com/docs/paymentGateway/moreFeatures/currency, https://www.zarinpal.com/docs/paymentGateway/otherMethods/feeCalculation).
- Live request amount floor and fee quote acceptance at 1,000 IRR, given the conflicting bounds: not documented (searched: https://www.zarinpal.com/docs/paymentGateway/connectToGateway, https://www.zarinpal.com/docs/paymentGateway/otherMethods/feeCalculation, https://www.zarinpal.com/docs/sdk/nodejs/method/request, https://raw.githubusercontent.com/ZarinPal/zarinpal-php-sdk/main/src/Validator.php).
- Whether all cart numeric fields accept both numbers and strings, and whether `added_costs.payment` affects the bank charge: not documented (searched: https://www.zarinpal.com/docs/paymentGateway/moreFeatures/checkout, https://www.zarinpal.com/docs/paymentGateway/connectToGateway).
- Guaranteed error body shape and HTTP status per operation, including the layer that carries affiliate `429`: not documented (searched: https://www.zarinpal.com/docs/paymentGateway/connectToGateway, https://www.zarinpal.com/docs/paymentGateway/errorList, https://www.zarinpal.com/docs/paymentGateway/moreFeatures/referrer-id, https://www.zarinpal.com/docs/paymentGateway/otherMethods/Inquiry, https://www.zarinpal.com/docs/paymentGateway/moreFeatures/reverse).
- Reverse eligibility across `PAID` and `VERIFIED`, sandbox fixtures and method parity: not documented (searched: https://www.zarinpal.com/docs/paymentGateway/moreFeatures/reverse, https://www.zarinpal.com/docs/paymentGateway/otherMethods/Inquiry, https://www.zarinpal.com/docs/paymentGateway/sandBox).
- unVerified field types and empty-result shape, amount currency and timestamp timezone: not documented (searched: https://www.zarinpal.com/docs/paymentGateway/otherMethods/unVerified, https://raw.githubusercontent.com/ZarinPal/ZarinPal-node-SDK/main/src/resources/Unverified.ts).
- Callback retries, registered-domain matching and reverse IP setting details for multi-egress deployments: not documented (searched: https://www.zarinpal.com/docs/paymentGateway/connectToGateway, https://www.zarinpal.com/docs/paymentGateway/errorList, https://www.zarinpal.com/docs/paymentGateway/moreFeatures/reverse).

## 12. Sources

- Payment gateway overview · https://www.zarinpal.com/docs/paymentGateway/ · accessed 2026-12-12
- REST connection guide · https://www.zarinpal.com/docs/paymentGateway/connectToGateway · accessed 2026-12-12
- Sandbox · https://www.zarinpal.com/docs/paymentGateway/sandBox · accessed 2026-12-12
- Payment codes · https://www.zarinpal.com/docs/paymentGateway/errorList · accessed 2026-12-12
- Automatic and manual verification · https://www.zarinpal.com/docs/paymentGateway/moreFeatures/session-validation · accessed 2026-12-12
- Checkout cart data · https://www.zarinpal.com/docs/paymentGateway/moreFeatures/checkout · accessed 2026-12-12
- Currency selection · https://www.zarinpal.com/docs/paymentGateway/moreFeatures/currency · accessed 2026-12-12
- Card restrictions and saved cards · https://www.zarinpal.com/docs/paymentGateway/moreFeatures/card-pan · accessed 2026-12-12
- Affiliate referrals · https://www.zarinpal.com/docs/paymentGateway/moreFeatures/referrer-id · accessed 2026-12-12
- Bank reversal · https://www.zarinpal.com/docs/paymentGateway/moreFeatures/reverse · accessed 2026-12-12
- Unverified payments · https://www.zarinpal.com/docs/paymentGateway/otherMethods/unVerified · accessed 2026-12-12
- Payment inquiry · https://www.zarinpal.com/docs/paymentGateway/otherMethods/Inquiry · accessed 2026-12-12
- Fee quote · https://www.zarinpal.com/docs/paymentGateway/otherMethods/feeCalculation · accessed 2026-12-12
- Official Node SDK HTTP clients · https://raw.githubusercontent.com/ZarinPal/ZarinPal-node-SDK/main/src/Zarinpal.ts · accessed 2026-12-12
- Official Node SDK payment operations · https://raw.githubusercontent.com/ZarinPal/ZarinPal-node-SDK/main/src/resources/Payments.ts · accessed 2026-12-12
- Official Node SDK validation · https://raw.githubusercontent.com/ZarinPal/ZarinPal-node-SDK/main/src/utils/Validator.ts · accessed 2026-12-12
- Official Node SDK unverified operation · https://raw.githubusercontent.com/ZarinPal/ZarinPal-node-SDK/main/src/resources/Unverified.ts · accessed 2026-12-12
- Official Node SDK GraphQL refunds · https://raw.githubusercontent.com/ZarinPal/ZarinPal-node-SDK/main/src/resources/Refunds.ts · accessed 2026-12-12
- Account GraphQL API · https://www.zarinpal.com/docs/apiDocs/ · accessed 2026-12-12
- Official Node SDK payment request guide · https://www.zarinpal.com/docs/sdk/nodejs/method/request · accessed 2026-12-12
- Official PHP SDK payment request guide · https://www.zarinpal.com/docs/sdk/php/method/request · accessed 2026-12-12
- Official PHP SDK callback and verify example · https://www.zarinpal.com/docs/sdk/php/method/verify · accessed 2026-12-12
- Official Node SDK unverified response guide · https://www.zarinpal.com/docs/sdk/nodejs/method/unVerified · accessed 2026-12-12
- Official PHP SDK REST client · https://raw.githubusercontent.com/ZarinPal/zarinpal-php-sdk/main/src/Endpoint/PaymentGateway/PaymentGateway.php · accessed 2026-12-12
- Official PHP SDK payment request serializer · https://raw.githubusercontent.com/ZarinPal/zarinpal-php-sdk/main/src/Endpoint/PaymentGateway/RequestTypes/RequestRequest.php · accessed 2026-12-12
- Official PHP SDK validator · https://raw.githubusercontent.com/ZarinPal/zarinpal-php-sdk/main/src/Validator.php · accessed 2026-12-12
- Official PHP SDK verify response model · https://raw.githubusercontent.com/ZarinPal/zarinpal-php-sdk/main/src/Endpoint/PaymentGateway/ResponseTypes/VerifyResponse.php · accessed 2026-12-12
- Shetabit Multipay configuration (secondary) · https://github.com/shetabit/multipay/blob/master/config/payment.php · accessed 2026-12-12
- Shetabit Multipay normal strategy (secondary) · https://raw.githubusercontent.com/shetabit/multipay/master/src/Drivers/Zarinpal/Strategies/Normal.php · accessed 2026-12-12
