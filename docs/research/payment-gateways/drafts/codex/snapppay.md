# SnappPay gateway reference

- Slug: `snapppay` · Kind: BNPL
- Researched: 2026-12-12 · Primary docs: https://academy.snapppay.ir/self-cms/, https://github.com/backendprogramer/laravel-snapp-pay/blob/main/resources/documents/SnappPay%20Rest%20API%20document-%20Installment%20service%20_Fa.pdf · API version: `v1` endpoint paths, Self-CMS guide revision 2.1. [src: https://academy.snapppay.ir/self-cms/] [src: https://github.com/backendprogramer/laravel-snapp-pay/blob/main/resources/documents/SnappPay%20Rest%20API%20document-%20Installment%20service%20_Fa.pdf]

## 1. Summary

Obtain an OAuth JWT, check eligibility, then request a payment token and send the customer to `paymentPageUrl`. [src: https://academy.snapppay.ir/self-cms/]\
SnappPay returns the customer by POST. Verify server-side, then Settle before treating the purchase as final. [src: https://academy.snapppay.ir/self-cms/]\
The wire unit is Iranian rial (IRR). After an ambiguous Verify or Settle, query Status before deciding whether to repeat the call. [src: https://academy.snapppay.ir/self-cms/]

## 2. Environments

| Environment | Base URL and access |
| --- | --- |
| Production | `https://api.snapppay.ir`. Use the Production Base URL issued in the merchant's Technical Access page. Production access follows technical approval at pre-demo and demo. [src: https://academy.snapppay.ir/2026/04/21/activation/] [src: https://academy.snapppay.ir/2026/06/06/snapppay-gateway-tech-guide/] [src: https://academy.snapppay.ir/self-cms/] |
| Sandbox (Stage) | SnappPay provisions Stage first for integration and scenario testing. Canonical public Stage host: not documented (searched: Self-CMS 2.1, activation guide, merchant technical-access guide). Shetabit defaults to `https://fms-gateway-staging.apps.public.teh-1.snappcloud.io`. Use the Stage host provisioned to the merchant. [src: https://academy.snapppay.ir/self-cms/] [secondary: https://github.com/shetabit/multipay/blob/master/config/payment.php] |
| Stage credentials and fixtures | Shared test credentials, merchant IDs, and test customer/card fixtures: not documented (searched: Self-CMS 2.1 FAQ, merchant technical-access guide, Shetabit configuration). Shetabit's credential values are placeholders. [secondary: https://github.com/shetabit/multipay/blob/master/config/payment.php] |

SnappPay must allowlist the caller's outbound IP for every API call, including OAuth. Register the HTTPS callback URL during activation. The onboarding guide allows up to three active IPs. [src: https://academy.snapppay.ir/self-cms/] [src: https://academy.snapppay.ir/2026/04/21/activation/]

## 3. Credentials

Obtain API values from the merchant portal under Technical Development → Technical Access. Portal `Report-Username` and `Report-Password` grant portal access. The API uses the separate values below. [src: https://academy.snapppay.ir/2026/04/21/activation/] [src: https://academy.snapppay.ir/2026/06/06/snapppay-gateway-tech-guide/]

| Adapter field | Format for validation | Secret | Issuance and use |
| --- | --- | --- | --- |
| `baseUrl` | HTTPS URL | No | Merchant-provisioned environment base URL. [src: https://academy.snapppay.ir/2026/04/21/activation/] [src: https://academy.snapppay.ir/2026/06/06/snapppay-gateway-tech-guide/] |
| `clientId` | Nonempty string | No | Technical Access Client ID. OAuth Basic username component. [src: https://academy.snapppay.ir/2026/06/06/snapppay-gateway-tech-guide/] [src: https://github.com/backendprogramer/laravel-snapp-pay/blob/main/resources/documents/SnappPay%20Rest%20API%20document-%20Installment%20service%20_Fa.pdf] |
| `clientSecret` | Nonempty string | Yes | Technical Access Client Secret. OAuth Basic password component. [src: https://academy.snapppay.ir/2026/06/06/snapppay-gateway-tech-guide/] [src: https://github.com/backendprogramer/laravel-snapp-pay/blob/main/resources/documents/SnappPay%20Rest%20API%20document-%20Installment%20service%20_Fa.pdf] |
| `username` | Nonempty string | No, merchant-sensitive | Technical Access API Username. OAuth form field. [src: https://academy.snapppay.ir/2026/04/21/activation/] [src: https://github.com/backendprogramer/laravel-snapp-pay/blob/main/resources/documents/SnappPay%20Rest%20API%20document-%20Installment%20service%20_Fa.pdf] |
| `password` | Nonempty string | Yes | Technical Access API Password. OAuth form field. [src: https://academy.snapppay.ir/2026/06/06/snapppay-gateway-tech-guide/] [src: https://github.com/backendprogramer/laravel-snapp-pay/blob/main/resources/documents/SnappPay%20Rest%20API%20document-%20Installment%20service%20_Fa.pdf] |

Nonempty strings are adapter validation choices. Provider length and character rules are not documented (searched: Self-CMS 2.1 §3, technical-access guide, REST 1.7 OAuth example). Regeneration invalidates the old secret or password and displays its replacement once. [src: https://academy.snapppay.ir/2026/04/21/activation/] [src: https://academy.snapppay.ir/2026/06/06/snapppay-gateway-tech-guide/]

## 4. Authentication

Send `POST /api/online/v1/oauth/token` with `Authorization: Basic <base64(clientId + ":" + clientSecret)>` and an `application/x-www-form-urlencoded` body. The password grant uses `grant_type=password`, `scope=online-merchant`, `username`, and `password`. Section 6.1 has the wire example. [src: https://github.com/backendprogramer/laravel-snapp-pay/blob/main/resources/documents/SnappPay%20Rest%20API%20document-%20Installment%20service%20_Fa.pdf] [secondary: https://raw.githubusercontent.com/shetabit/multipay/master/src/Drivers/SnappPay/SnappPay.php]

Send `Authorization: Bearer <access_token>` on subsequent merchant API calls. The JWT lifetime is 3,600 seconds. Obtain a fresh token with the same grant after expiry. Self-CMS 2.1 explicitly directs merchants to avoid JWT caching, which conflicts with the payment-engine design's general OAuth caching assumption. Follow the provider's current instruction. Refresh-token grant and automatic re-authentication rules are not documented (searched: Self-CMS 2.1 §3 and FAQ, REST 1.7 OAuth response). [src: https://academy.snapppay.ir/self-cms/] [src: https://github.com/backendprogramer/laravel-snapp-pay/blob/main/resources/documents/SnappPay%20Rest%20API%20document-%20Installment%20service%20_Fa.pdf] [secondary: https://raw.githubusercontent.com/shetabit/multipay/master/src/Drivers/SnappPay/SnappPay.php]

## 5. Money

- Send IRR for order, discount, external contribution, shipping, tax and item amounts. Integrate with whole-rial integers. The REST 1.7 examples use integers, and Shetabit converts its optional Toman input to rial before sending. Fractional acceptance, rounding and integer width are not documented (searched: Self-CMS 2.1 §§4–6, REST 1.7 amount examples). [src: https://academy.snapppay.ir/self-cms/] [src: https://github.com/backendprogramer/laravel-snapp-pay/blob/main/resources/documents/SnappPay%20Rest%20API%20document-%20Installment%20service%20_Fa.pdf] [secondary: https://raw.githubusercontent.com/shetabit/multipay/master/src/Drivers/SnappPay/SnappPay.php] [secondary: https://github.com/shetabit/multipay/blob/master/config/payment.php]
- The Stage FAQ says eligibility should be false below 4,000 IRT (40,000 IRR) and above 10,000,000 IRT (100,000,000 IRR). Production minimum, maximum, and eligibility at the exact Stage boundaries are not documented (searched: Self-CMS 2.1 §4 and FAQ, REST 1.7 eligibility). [src: https://academy.snapppay.ir/self-cms/]
- `discountAmount` and `externalSourceAmount` reduce the payable total. `commissionType` identifies the contracted commission category. The merchant's installment item price must be at or below its cash price. [src: https://academy.snapppay.ir/2026/04/20/faq/] A separate surcharge field is not documented (searched: Self-CMS 2.1 §6, REST 1.7 token/update fields, WooCommerce commission guide). [src: https://academy.snapppay.ir/self-cms/] [src: https://github.com/backendprogramer/laravel-snapp-pay/blob/main/resources/documents/SnappPay%20Rest%20API%20document-%20Installment%20service%20_Fa.pdf] [src: https://academy.snapppay.ir/2026/03/03/%D8%A7%D9%81%D8%B2%D9%88%D9%86%D9%87-%D9%81%D8%B9%D8%A7%D9%84%D8%B3%D8%A7%D8%B2%DB%8C-%D8%AF%D8%B1%DA%AF%D8%A7%D9%87-%D8%A7%D9%82%D8%B3%D8%B7%DB%8C-%D8%A7%D8%B3%D9%86%D9%BE%D9%BE/]

## 6. Operations

The paths below are relative to the environment base URL in §2. Browser redirect and callback use URLs supplied during the payment flow. The examples use placeholders and normalize legacy samples to valid JSON. Current Self-CMS prose governs conflicts with the mirrored REST 1.7 guide. Sample-only or legacy fields need Stage confirmation where called out. [src: https://academy.snapppay.ir/self-cms/] [src: https://github.com/backendprogramer/laravel-snapp-pay/blob/main/resources/documents/SnappPay%20Rest%20API%20document-%20Installment%20service%20_Fa.pdf] [src: https://academy.snapppay.ir/2026/04/21/activation/]

For the merchant services after OAuth, the documented response format is a JSON envelope. The error table in §8 distinguishes HTTP status from provider status and application code. [src: https://academy.snapppay.ir/self-cms/] [src: https://github.com/backendprogramer/laravel-snapp-pay/blob/main/resources/documents/SnappPay%20Rest%20API%20document-%20Installment%20service%20_Fa.pdf] [secondary: https://raw.githubusercontent.com/shetabit/multipay/master/src/Drivers/SnappPay/SnappPay.php]

| Response field | Type | Meaning |
| --- | --- | --- |
| `successful` | boolean | `true` on 2xx success and `false` in the documented 4xx/5xx error envelope. [src: https://academy.snapppay.ir/self-cms/] [src: https://github.com/backendprogramer/laravel-snapp-pay/blob/main/resources/documents/SnappPay%20Rest%20API%20document-%20Installment%20service%20_Fa.pdf] |
| `response` | object | Successful operation payload. Each operation below lists its known fields. [src: https://github.com/backendprogramer/laravel-snapp-pay/blob/main/resources/documents/SnappPay%20Rest%20API%20document-%20Installment%20service%20_Fa.pdf] |
| `errorData.errorCode` | integer | Application error code on failure. [src: https://github.com/backendprogramer/laravel-snapp-pay/blob/main/resources/documents/SnappPay%20Rest%20API%20document-%20Installment%20service%20_Fa.pdf] |
| `errorData.message` | string | Provider-supplied error text on failure. [src: https://github.com/backendprogramer/laravel-snapp-pay/blob/main/resources/documents/SnappPay%20Rest%20API%20document-%20Installment%20service%20_Fa.pdf] [secondary: https://raw.githubusercontent.com/shetabit/multipay/master/src/Drivers/SnappPay/SnappPay.php] |
| `errorData.data` | nullable, other types not documented (searched: REST 1.7 response-format section) | Error details. The example uses `null`. [src: https://github.com/backendprogramer/laravel-snapp-pay/blob/main/resources/documents/SnappPay%20Rest%20API%20document-%20Installment%20service%20_Fa.pdf] |

Shared error example from REST 1.7. [src: https://github.com/backendprogramer/laravel-snapp-pay/blob/main/resources/documents/SnappPay%20Rest%20API%20document-%20Installment%20service%20_Fa.pdf]

```json
{"successful":false,"errorData":{"errorCode":400,"message":"","data":null}}
```

### 6.1 OAuth access token

`POST /api/online/v1/oauth/token` · `application/x-www-form-urlencoded`. [src: https://academy.snapppay.ir/self-cms/] [src: https://github.com/backendprogramer/laravel-snapp-pay/blob/main/resources/documents/SnappPay%20Rest%20API%20document-%20Installment%20service%20_Fa.pdf] [secondary: https://raw.githubusercontent.com/shetabit/multipay/master/src/Drivers/SnappPay/SnappPay.php]

| Request field | Type | Required | Constraints and meaning |
| --- | --- | --- | --- |
| `Authorization` | header string | Yes | `Basic` followed by base64 of the raw `clientId:clientSecret` pair. [src: https://github.com/backendprogramer/laravel-snapp-pay/blob/main/resources/documents/SnappPay%20Rest%20API%20document-%20Installment%20service%20_Fa.pdf] [secondary: https://raw.githubusercontent.com/shetabit/multipay/master/src/Drivers/SnappPay/SnappPay.php] |
| `grant_type` | form string | Yes | `password`. [src: https://github.com/backendprogramer/laravel-snapp-pay/blob/main/resources/documents/SnappPay%20Rest%20API%20document-%20Installment%20service%20_Fa.pdf] [secondary: https://raw.githubusercontent.com/shetabit/multipay/master/src/Drivers/SnappPay/SnappPay.php] |
| `scope` | form string | Yes in documented request | `online-merchant`. [src: https://github.com/backendprogramer/laravel-snapp-pay/blob/main/resources/documents/SnappPay%20Rest%20API%20document-%20Installment%20service%20_Fa.pdf] [secondary: https://raw.githubusercontent.com/shetabit/multipay/master/src/Drivers/SnappPay/SnappPay.php] |
| `username` | form string | Yes | API username. [src: https://academy.snapppay.ir/2026/04/21/activation/] [src: https://github.com/backendprogramer/laravel-snapp-pay/blob/main/resources/documents/SnappPay%20Rest%20API%20document-%20Installment%20service%20_Fa.pdf] |
| `password` | form string | Yes | API password. [src: https://academy.snapppay.ir/2026/04/21/activation/] [src: https://github.com/backendprogramer/laravel-snapp-pay/blob/main/resources/documents/SnappPay%20Rest%20API%20document-%20Installment%20service%20_Fa.pdf] |

| Response field | Type | Meaning |
| --- | --- | --- |
| `access_token` | string | Top-level JWT. [src: https://academy.snapppay.ir/self-cms/] [src: https://github.com/backendprogramer/laravel-snapp-pay/blob/main/resources/documents/SnappPay%20Rest%20API%20document-%20Installment%20service%20_Fa.pdf] [secondary: https://raw.githubusercontent.com/shetabit/multipay/master/src/Drivers/SnappPay/SnappPay.php] |
| `token_type` | string | `bearer` in the example. [src: https://github.com/backendprogramer/laravel-snapp-pay/blob/main/resources/documents/SnappPay%20Rest%20API%20document-%20Installment%20service%20_Fa.pdf] |
| `expires_in` | integer | Remaining lifetime in seconds. Example `3600`. [src: https://academy.snapppay.ir/self-cms/] [src: https://github.com/backendprogramer/laravel-snapp-pay/blob/main/resources/documents/SnappPay%20Rest%20API%20document-%20Installment%20service%20_Fa.pdf] |
| `scope` | string | `online-merchant` in the example. [src: https://github.com/backendprogramer/laravel-snapp-pay/blob/main/resources/documents/SnappPay%20Rest%20API%20document-%20Installment%20service%20_Fa.pdf] |
| `iat` | integer | Issued-at claim in the example. [src: https://github.com/backendprogramer/laravel-snapp-pay/blob/main/resources/documents/SnappPay%20Rest%20API%20document-%20Installment%20service%20_Fa.pdf] |
| `jti` | string | Token identifier in the example. [src: https://github.com/backendprogramer/laravel-snapp-pay/blob/main/resources/documents/SnappPay%20Rest%20API%20document-%20Installment%20service%20_Fa.pdf] |

Example adapted from REST 1.7. [src: https://github.com/backendprogramer/laravel-snapp-pay/blob/main/resources/documents/SnappPay%20Rest%20API%20document-%20Installment%20service%20_Fa.pdf]

```http
POST /api/online/v1/oauth/token
Authorization: Basic <base64(clientId:clientSecret)>
Content-Type: application/x-www-form-urlencoded

grant_type=password&scope=online-merchant&username=merchant&password=PASSWORD
```

```json
{"access_token":"JWT","token_type":"bearer","expires_in":3600,"scope":"online-merchant","iat":1645369630,"jti":"TOKEN_ID"}
```

OAuth error body and concurrent token issuance behaviour: not documented (searched: Self-CMS 2.1 §3 and FAQ, REST 1.7 OAuth section). FAQ names Access Denied and Unauthorized. Deadline: JWT expires after 3,600 seconds. [src: https://academy.snapppay.ir/self-cms/] [src: https://github.com/backendprogramer/laravel-snapp-pay/blob/main/resources/documents/SnappPay%20Rest%20API%20document-%20Installment%20service%20_Fa.pdf]

### 6.2 Eligibility

`GET /api/online/offer/v1/eligible` · query parameters, no request body · JSON response. Eligibility is a read operation. Recheck on every price change. Cache validity and a provider-side deadline are not documented (searched: Self-CMS 2.1 §4 and FAQ, REST 1.7 eligibility). [src: https://academy.snapppay.ir/self-cms/] [src: https://github.com/backendprogramer/laravel-snapp-pay/blob/main/resources/documents/SnappPay%20Rest%20API%20document-%20Installment%20service%20_Fa.pdf] [secondary: https://raw.githubusercontent.com/shetabit/multipay/master/src/Drivers/SnappPay/SnappPay.php]

| Request field | Type | Required | Constraints and meaning |
| --- | --- | --- | --- |
| `amount` | numeric query parameter | Yes | Proposed payable in IRR. [src: https://academy.snapppay.ir/self-cms/] |
| `paymentMethodTypes` | enum array query parameter | No | `POSTPAID`, `INSTALLMENT`, `FINANCING`. Omit or send an empty array for all active and available methods. Query-array encoding: not documented (searched: Self-CMS 2.1 §4 accessible prose, REST 1.7 eligibility). [src: https://academy.snapppay.ir/self-cms/] |

| Response field | Type | Meaning |
| --- | --- | --- |
| `response.eligible` | boolean | Whether to show SnappPay as a payment option. `false` is a normal successful response. [src: https://academy.snapppay.ir/self-cms/] [src: https://github.com/backendprogramer/laravel-snapp-pay/blob/main/resources/documents/SnappPay%20Rest%20API%20document-%20Installment%20service%20_Fa.pdf] |
| `response.titleMessage` | string | Display title in REST 1.7 example. Current FAQ refers to the title as `title` without an accessible response sample. A third-party SDK accepts `titleMessage` and `title_message`. Confirm the current wire key. [src: https://academy.snapppay.ir/self-cms/] [src: https://github.com/backendprogramer/laravel-snapp-pay/blob/main/resources/documents/SnappPay%20Rest%20API%20document-%20Installment%20service%20_Fa.pdf] [secondary: https://raw.githubusercontent.com/eamirgh/snapp-pay-laravel/master/src/DTOs/EligibilityResult.php] |
| `response.description` | string | Display as returned, beneath the title. [src: https://academy.snapppay.ir/self-cms/] [src: https://github.com/backendprogramer/laravel-snapp-pay/blob/main/resources/documents/SnappPay%20Rest%20API%20document-%20Installment%20service%20_Fa.pdf] |

Example adapted from REST 1.7, with amount within the current Stage FAQ's range. Error shape is the shared envelope. [src: https://academy.snapppay.ir/self-cms/] [src: https://github.com/backendprogramer/laravel-snapp-pay/blob/main/resources/documents/SnappPay%20Rest%20API%20document-%20Installment%20service%20_Fa.pdf]

```http
GET /api/online/offer/v1/eligible?amount=1000000
```

```json
{"successful":true,"response":{"eligible":true,"titleMessage":"TITLE","description":"DESCRIPTION"}}
```

### 6.3 Create payment token

`POST /api/online/payment/v1/token` · JSON. Create one token per purchase. Store it with the merchant `transactionId` for callback correlation and future API actions. [src: https://academy.snapppay.ir/self-cms/] [src: https://github.com/backendprogramer/laravel-snapp-pay/blob/main/resources/documents/SnappPay%20Rest%20API%20document-%20Installment%20service%20_Fa.pdf] [secondary: https://raw.githubusercontent.com/shetabit/multipay/master/src/Drivers/SnappPay/SnappPay.php]

| Request field | Type | Required | Constraints and meaning |
| --- | --- | --- | --- |
| `amount` | integer IRR | Yes | Sum of all cart totals less `discountAmount` and `externalSourceAmount`. [src: https://academy.snapppay.ir/self-cms/] [src: https://github.com/backendprogramer/laravel-snapp-pay/blob/main/resources/documents/SnappPay%20Rest%20API%20document-%20Installment%20service%20_Fa.pdf] |
| `discountAmount` | integer IRR | Yes | Total discount. Self-CMS 2.1 marks it required. REST 1.7 and Shetabit allow omission. Use 2.1 because it is the current provider guide. [src: https://academy.snapppay.ir/self-cms/] [src: https://github.com/backendprogramer/laravel-snapp-pay/blob/main/resources/documents/SnappPay%20Rest%20API%20document-%20Installment%20service%20_Fa.pdf] [secondary: https://raw.githubusercontent.com/shetabit/multipay/master/src/Drivers/SnappPay/SnappPay.php] |
| `externalSourceAmount` | integer IRR | Yes | Amount paid from an external source. Self-CMS 2.1 marks it required. REST 1.7 and Shetabit allow omission. Use 2.1. [src: https://academy.snapppay.ir/self-cms/] [src: https://github.com/backendprogramer/laravel-snapp-pay/blob/main/resources/documents/SnappPay%20Rest%20API%20document-%20Installment%20service%20_Fa.pdf] [secondary: https://raw.githubusercontent.com/shetabit/multipay/master/src/Drivers/SnappPay/SnappPay.php] |
| `mobile` | string | Yes | Customer mobile. Required in 2.1, optional in REST 1.7. Shetabit changes a leading `0` to `+98`. Accepted forms are not documented (searched: Self-CMS 2.1 §6, REST 1.7 token table). [src: https://academy.snapppay.ir/self-cms/] [src: https://github.com/backendprogramer/laravel-snapp-pay/blob/main/resources/documents/SnappPay%20Rest%20API%20document-%20Installment%20service%20_Fa.pdf] [secondary: https://raw.githubusercontent.com/shetabit/multipay/master/src/Drivers/SnappPay/SnappPay.php] |
| `returnURL` | string URL | Yes | Merchant HTTPS POST callback matching the allowlisted base address. [src: https://academy.snapppay.ir/self-cms/] [src: https://academy.snapppay.ir/2026/04/21/activation/] [src: https://github.com/backendprogramer/laravel-snapp-pay/blob/main/resources/documents/SnappPay%20Rest%20API%20document-%20Installment%20service%20_Fa.pdf] |
| `transactionId` | string | Yes | Unique in merchant system and per open checkout tab. The guide specifies 5–10 digits and at least one letter for IDs longer than 10. Maximum length and full character set: not documented (searched: Self-CMS 2.1 §5, REST 1.7 token table). [src: https://academy.snapppay.ir/self-cms/] [src: https://github.com/backendprogramer/laravel-snapp-pay/blob/main/resources/documents/SnappPay%20Rest%20API%20document-%20Installment%20service%20_Fa.pdf] |
| `cartList` | array of objects | Yes | See cart and item tables below. [src: https://academy.snapppay.ir/self-cms/] [src: https://github.com/backendprogramer/laravel-snapp-pay/blob/main/resources/documents/SnappPay%20Rest%20API%20document-%20Installment%20service%20_Fa.pdf] |
| `forcedPaymentMethodTypes` | enum array | Conditional | `POSTPAID`, `INSTALLMENT`, `FINANCING`. Requires provider activation. Mandatory when implementing month-end payment. The current guide uses this field. REST 1.7 and Shetabit use `paymentMethodTypeDto: "INSTALLMENT"`. Follow 2.1 for new token requests. [src: https://academy.snapppay.ir/self-cms/] [src: https://github.com/backendprogramer/laravel-snapp-pay/blob/main/resources/documents/SnappPay%20Rest%20API%20document-%20Installment%20service%20_Fa.pdf] [secondary: https://raw.githubusercontent.com/shetabit/multipay/master/src/Drivers/SnappPay/SnappPay.php] |

| Cart field | Type | Required | Constraints and meaning |
| --- | --- | --- | --- |
| `cartId` | integer in example | Yes in REST 1.7 | Cart identifier. The legacy table says `cardId`. Its JSON example uses `cartId`, corroborated by the newer Laravel DTO. Identifier limits: not documented (searched: Self-CMS 2.1 §6 and history, REST 1.7 token table). [src: https://github.com/backendprogramer/laravel-snapp-pay/blob/main/resources/documents/SnappPay%20Rest%20API%20document-%20Installment%20service%20_Fa.pdf] [secondary: https://raw.githubusercontent.com/eamirgh/snapp-pay-laravel/master/src/DTOs/Cart.php] |
| `cartItems` | array of objects | Yes | Line items for this cart. [src: https://academy.snapppay.ir/self-cms/] [src: https://github.com/backendprogramer/laravel-snapp-pay/blob/main/resources/documents/SnappPay%20Rest%20API%20document-%20Installment%20service%20_Fa.pdf] |
| `isShipmentIncluded` | boolean | No in REST 1.7 | Whether shipping is already included in the item amounts. [src: https://academy.snapppay.ir/self-cms/] [src: https://github.com/backendprogramer/laravel-snapp-pay/blob/main/resources/documents/SnappPay%20Rest%20API%20document-%20Installment%20service%20_Fa.pdf] |
| `isTaxIncluded` | boolean | No in REST 1.7 | Whether tax is already included in the item amounts. [src: https://academy.snapppay.ir/self-cms/] [src: https://github.com/backendprogramer/laravel-snapp-pay/blob/main/resources/documents/SnappPay%20Rest%20API%20document-%20Installment%20service%20_Fa.pdf] |
| `shippingAmount` | integer IRR | No in REST 1.7 | Add to the cart total only when shipping is excluded from item prices. [src: https://academy.snapppay.ir/self-cms/] [src: https://github.com/backendprogramer/laravel-snapp-pay/blob/main/resources/documents/SnappPay%20Rest%20API%20document-%20Installment%20service%20_Fa.pdf] |
| `taxAmount` | integer IRR | No in REST 1.7 | Add to the cart total only when tax is excluded from item prices. [src: https://academy.snapppay.ir/self-cms/] [src: https://github.com/backendprogramer/laravel-snapp-pay/blob/main/resources/documents/SnappPay%20Rest%20API%20document-%20Installment%20service%20_Fa.pdf] |
| `totalAmount` | integer IRR | Yes | Sum of quantity × unit amount, plus shipping and tax where excluded. [src: https://academy.snapppay.ir/self-cms/] [src: https://github.com/backendprogramer/laravel-snapp-pay/blob/main/resources/documents/SnappPay%20Rest%20API%20document-%20Installment%20service%20_Fa.pdf] |

| Item field | Type | Required | Constraints and meaning |
| --- | --- | --- | --- |
| `id` | integer in example | Yes in REST 1.7 | Merchant item identifier. [src: https://github.com/backendprogramer/laravel-snapp-pay/blob/main/resources/documents/SnappPay%20Rest%20API%20document-%20Installment%20service%20_Fa.pdf] |
| `name` | string | Yes in REST 1.7 | Product name. [src: https://github.com/backendprogramer/laravel-snapp-pay/blob/main/resources/documents/SnappPay%20Rest%20API%20document-%20Installment%20service%20_Fa.pdf] |
| `category` | string | Yes in REST 1.7 | Product category. Allowed vocabulary: not documented (searched: Self-CMS 2.1 §6, REST 1.7 token table). [src: https://github.com/backendprogramer/laravel-snapp-pay/blob/main/resources/documents/SnappPay%20Rest%20API%20document-%20Installment%20service%20_Fa.pdf] |
| `count` | positive integer | Yes in REST 1.7 | Quantity (1, 2, 3, …). [src: https://github.com/backendprogramer/laravel-snapp-pay/blob/main/resources/documents/SnappPay%20Rest%20API%20document-%20Installment%20service%20_Fa.pdf] |
| `amount` | integer IRR | Yes in REST 1.7 | Unit price under the current cart formula. [src: https://academy.snapppay.ir/self-cms/] [src: https://github.com/backendprogramer/laravel-snapp-pay/blob/main/resources/documents/SnappPay%20Rest%20API%20document-%20Installment%20service%20_Fa.pdf] |
| `commissionType` | positive integer | No in REST 1.7 | Category commission code. The current guide suggests `100` for stores with little category variation. Follow the merchant's contracted category codes where applicable. [src: https://academy.snapppay.ir/self-cms/] [src: https://github.com/backendprogramer/laravel-snapp-pay/blob/main/resources/documents/SnappPay%20Rest%20API%20document-%20Installment%20service%20_Fa.pdf] [src: https://academy.snapppay.ir/2026/03/03/%D8%A7%D9%81%D8%B2%D9%88%D9%86%D9%87-%D9%81%D8%B9%D8%A7%D9%84%D8%B3%D8%A7%D8%B2%DB%8C-%D8%AF%D8%B1%DA%AF%D8%A7%D9%87-%D8%A7%D9%82%D8%B3%D8%B7%DB%8C-%D8%A7%D8%B3%D9%86%D9%BE%D9%BE/] |

| Response field | Type | Meaning |
| --- | --- | --- |
| `response.paymentToken` | string | SnappPay's token for later calls and the adapter's `authority`. [src: https://academy.snapppay.ir/self-cms/] [src: https://github.com/backendprogramer/laravel-snapp-pay/blob/main/resources/documents/SnappPay%20Rest%20API%20document-%20Installment%20service%20_Fa.pdf] [secondary: https://raw.githubusercontent.com/shetabit/multipay/master/src/Drivers/SnappPay/SnappPay.php] |
| `response.paymentPageUrl` | string URL | Browser destination. [src: https://academy.snapppay.ir/self-cms/] [src: https://github.com/backendprogramer/laravel-snapp-pay/blob/main/resources/documents/SnappPay%20Rest%20API%20document-%20Installment%20service%20_Fa.pdf] [secondary: https://raw.githubusercontent.com/shetabit/multipay/master/src/Drivers/SnappPay/SnappPay.php] |

Illustrative request adapted to 2.1 required fields and legacy nested schema. Response follows the REST 1.7 example. Error shape is the shared envelope. [src: https://academy.snapppay.ir/self-cms/] [src: https://github.com/backendprogramer/laravel-snapp-pay/blob/main/resources/documents/SnappPay%20Rest%20API%20document-%20Installment%20service%20_Fa.pdf]

```json
{
  "amount": 1000000,
  "discountAmount": 0,
  "externalSourceAmount": 0,
  "mobile": "+989000000000",
  "returnURL": "https://merchant.example/payment/callback",
  "transactionId": "12345",
  "cartList": [
    {
      "cartId": 1,
      "totalAmount": 1000000,
      "cartItems": [
        {"id": 1, "name": "Item", "category": "Goods", "count": 1, "amount": 1000000, "commissionType": 100}
      ]
    }
  ]
}
```

```json
{"successful":true,"response":{"paymentToken":"PAYMENT_TOKEN","paymentPageUrl":"https://checkout.example/path"}}
```

A duplicate `transactionId` is documented as HTTP 409 / `1008` in REST 1.7. Token recovery by merchant transaction ID, token TTL, and safe replay following a lost token response are not documented (searched: Self-CMS 2.1 §§5–6 and §10, REST 1.7 Token, Status and error table). [src: https://academy.snapppay.ir/self-cms/] [src: https://github.com/backendprogramer/laravel-snapp-pay/blob/main/resources/documents/SnappPay%20Rest%20API%20document-%20Installment%20service%20_Fa.pdf]

### 6.4 Redirect to checkout

Navigate the browser to the returned `paymentPageUrl`. Shetabit uses GET and preserves the returned query parameters when present. There is no separate merchant API body in this step. [src: https://academy.snapppay.ir/self-cms/] [src: https://github.com/backendprogramer/laravel-snapp-pay/blob/main/resources/documents/SnappPay%20Rest%20API%20document-%20Installment%20service%20_Fa.pdf] [secondary: https://raw.githubusercontent.com/shetabit/multipay/master/src/Drivers/SnappPay/SnappPay.php]

| Direction | Field | Type | Required and meaning |
| --- | --- | --- | --- |
| Request | `paymentPageUrl` | URL | Yes. Use the provider-supplied destination. [src: https://academy.snapppay.ir/self-cms/] [src: https://github.com/backendprogramer/laravel-snapp-pay/blob/main/resources/documents/SnappPay%20Rest%20API%20document-%20Installment%20service%20_Fa.pdf] |
| Response | Checkout page | Browser document | User completes the hosted payment and returns via §6.5. Hosted response codes, content type, and browser error shape: not documented (searched: Self-CMS 2.1 §§5–7, REST 1.7 payment flow). [src: https://academy.snapppay.ir/self-cms/] [src: https://github.com/backendprogramer/laravel-snapp-pay/blob/main/resources/documents/SnappPay%20Rest%20API%20document-%20Installment%20service%20_Fa.pdf] |

Example browser request `GET https://checkout.example/path`. The next documented wire message is the callback in §6.5. Reopening the URL, duplicate behaviour, and checkout expiry are not documented (searched: Self-CMS 2.1 §§5–7, REST 1.7 payment flow). [src: https://academy.snapppay.ir/self-cms/] [secondary: https://raw.githubusercontent.com/shetabit/multipay/master/src/Drivers/SnappPay/SnappPay.php]

### 6.5 Receive the callback

`POST <returnURL>` · browser form. Exact form media type: not documented (searched: Self-CMS 2.1 §§5–7, REST 1.7 callback description). The three documented fields are in §7. Response fields, status, body example and error format expected by SnappPay: not documented (searched: same callback sections). [src: https://academy.snapppay.ir/self-cms/] [src: https://github.com/backendprogramer/laravel-snapp-pay/blob/main/resources/documents/SnappPay%20Rest%20API%20document-%20Installment%20service%20_Fa.pdf]

Illustrative form values are `transactionId=12345&state=OK&amount=1000000`. The payment engine responds according to its own callback route contract. Repeated callback delivery must lead to a single initial Verify. Callback delivery schedule and retry deadline are not documented (searched: Self-CMS 2.1 §§5–7, REST 1.7 payment flow). [src: https://academy.snapppay.ir/self-cms/] [src: https://github.com/backendprogramer/laravel-snapp-pay/blob/main/resources/documents/SnappPay%20Rest%20API%20document-%20Installment%20service%20_Fa.pdf]

### 6.6 Verify

`POST /api/online/payment/v1/verify` · JSON. On a successful customer return and a fulfillable order, verify once per attempt, even if the callback repeats. [src: https://academy.snapppay.ir/self-cms/] [src: https://github.com/backendprogramer/laravel-snapp-pay/blob/main/resources/documents/SnappPay%20Rest%20API%20document-%20Installment%20service%20_Fa.pdf] [secondary: https://raw.githubusercontent.com/shetabit/multipay/master/src/Drivers/SnappPay/SnappPay.php]

| Request field | Type | Required | Meaning |
| --- | --- | --- | --- |
| `paymentToken` | string | Yes | Stored payment token issued by SnappPay. [src: https://academy.snapppay.ir/self-cms/] [src: https://github.com/backendprogramer/laravel-snapp-pay/blob/main/resources/documents/SnappPay%20Rest%20API%20document-%20Installment%20service%20_Fa.pdf] [secondary: https://raw.githubusercontent.com/shetabit/multipay/master/src/Drivers/SnappPay/SnappPay.php] |

| Response field | Type | Meaning |
| --- | --- | --- |
| `response.transactionId` | string | Merchant transaction ID in REST 1.7 sample. An authoritative amount in Verify's response is not documented (searched: Self-CMS 2.1 §7 accessible prose, REST 1.7 Verify sample, Shetabit Verify). [src: https://github.com/backendprogramer/laravel-snapp-pay/blob/main/resources/documents/SnappPay%20Rest%20API%20document-%20Installment%20service%20_Fa.pdf] [secondary: https://raw.githubusercontent.com/shetabit/multipay/master/src/Drivers/SnappPay/SnappPay.php] |

REST 1.7 examples with placeholder values. Error shape is the shared envelope. [src: https://github.com/backendprogramer/laravel-snapp-pay/blob/main/resources/documents/SnappPay%20Rest%20API%20document-%20Installment%20service%20_Fa.pdf]

```json
{"paymentToken":"PAYMENT_TOKEN"}
```

```json
{"successful":true,"response":{"transactionId":"12345"}}
```

Use a 30-second response timeout from Self-CMS 2.1 §11. Shetabit uses 60 seconds. Prefer the current provider guide over the legacy driver and the engine's generic timeout. After timeout, query Status. On `VERIFY`, call Settle. On `PENDING`, retry Verify. The guide says to treat other statuses as unsuccessful at this step. An unexpected `SETTLE` after Verify timeout requires reconciliation against §12 before recording an outcome. [src: https://academy.snapppay.ir/self-cms/] [secondary: https://raw.githubusercontent.com/shetabit/multipay/master/src/Drivers/SnappPay/SnappPay.php]

Missed Verify returns the customer's debited amount and produces `REVERT`. Exact Verify deadline and the result of an unconditional second successful Verify are not documented (searched: Self-CMS 2.1 §§5, 7 and 11, REST 1.7 Verify and error table). The 30 seconds measure the client response timeout. [src: https://academy.snapppay.ir/self-cms/] [src: https://github.com/backendprogramer/laravel-snapp-pay/blob/main/resources/documents/SnappPay%20Rest%20API%20document-%20Installment%20service%20_Fa.pdf]

### 6.7 Settle (confirm)

`POST /api/online/payment/v1/settle` · JSON. Mandatory after successful Verify to finalize purchase. [src: https://academy.snapppay.ir/self-cms/] [src: https://github.com/backendprogramer/laravel-snapp-pay/blob/main/resources/documents/SnappPay%20Rest%20API%20document-%20Installment%20service%20_Fa.pdf] [secondary: https://raw.githubusercontent.com/shetabit/multipay/master/src/Drivers/SnappPay/SnappPay.php]

| Request field | Type | Required | Meaning |
| --- | --- | --- | --- |
| `paymentToken` | string | Yes | Stored payment token for the verified transaction. [src: https://github.com/backendprogramer/laravel-snapp-pay/blob/main/resources/documents/SnappPay%20Rest%20API%20document-%20Installment%20service%20_Fa.pdf] [secondary: https://raw.githubusercontent.com/shetabit/multipay/master/src/Drivers/SnappPay/SnappPay.php] |

| Response field | Type | Meaning |
| --- | --- | --- |
| `response.transactionId` | string | Merchant transaction ID in REST 1.7 sample. Settle amount field: not documented (searched: Self-CMS 2.1 §8 accessible prose, REST 1.7 Settle sample, Shetabit Settle). [src: https://github.com/backendprogramer/laravel-snapp-pay/blob/main/resources/documents/SnappPay%20Rest%20API%20document-%20Installment%20service%20_Fa.pdf] [secondary: https://raw.githubusercontent.com/shetabit/multipay/master/src/Drivers/SnappPay/SnappPay.php] |

REST 1.7 examples with placeholder values. Error shape is the shared envelope. [src: https://github.com/backendprogramer/laravel-snapp-pay/blob/main/resources/documents/SnappPay%20Rest%20API%20document-%20Installment%20service%20_Fa.pdf]

```json
{"paymentToken":"PAYMENT_TOKEN"}
```

```json
{"successful":true,"response":{"transactionId":"12345"}}
```

If Settle returns false or no response, query Status. Retry Settle only if Status says `VERIFY`. `SETTLE` establishes final success. Current retry cap, exact Settle deadline, and raw duplicate response are not documented (searched: Self-CMS 2.1 §§8 and 12, REST 1.7 Settle and error table). [src: https://academy.snapppay.ir/self-cms/] [src: https://github.com/backendprogramer/laravel-snapp-pay/blob/main/resources/documents/SnappPay%20Rest%20API%20document-%20Installment%20service%20_Fa.pdf]

### 6.8 Revert (reverse before settlement)

`POST /api/online/payment/v1/revert` · JSON. Revert returns funds taken from the customer before settlement. Self-CMS §9 gives an unfulfillable successful order as its example and says to integrate Revert only when SnappPay support requests it. Section 7 separately directs Revert on `FAILED`. Confirm enablement and the failure branch with support. [src: https://academy.snapppay.ir/self-cms/] [src: https://github.com/backendprogramer/laravel-snapp-pay/blob/main/resources/documents/SnappPay%20Rest%20API%20document-%20Installment%20service%20_Fa.pdf] [secondary: https://raw.githubusercontent.com/shetabit/multipay/master/src/Drivers/SnappPay/SnappPay.php]

| Request field | Type | Required | Meaning |
| --- | --- | --- | --- |
| `paymentToken` | string | Yes | Token of the pre-settlement payment. [src: https://github.com/backendprogramer/laravel-snapp-pay/blob/main/resources/documents/SnappPay%20Rest%20API%20document-%20Installment%20service%20_Fa.pdf] [secondary: https://raw.githubusercontent.com/shetabit/multipay/master/src/Drivers/SnappPay/SnappPay.php] |

| Response field | Type | Meaning |
| --- | --- | --- |
| `response.transactionId` | string | Merchant transaction ID in REST 1.7 sample. [src: https://github.com/backendprogramer/laravel-snapp-pay/blob/main/resources/documents/SnappPay%20Rest%20API%20document-%20Installment%20service%20_Fa.pdf] |

REST 1.7 examples with placeholder values. Error shape is the shared envelope. [src: https://github.com/backendprogramer/laravel-snapp-pay/blob/main/resources/documents/SnappPay%20Rest%20API%20document-%20Installment%20service%20_Fa.pdf]

```json
{"paymentToken":"PAYMENT_TOKEN"}
```

```json
{"successful":true,"response":{"transactionId":"12345"}}
```

Settle ends eligibility for Revert. A shorter reversal deadline and duplicate-call behaviour are not documented (searched: Self-CMS 2.1 §§7–9, REST 1.7 Revert and error table). [src: https://academy.snapppay.ir/self-cms/] [src: https://github.com/backendprogramer/laravel-snapp-pay/blob/main/resources/documents/SnappPay%20Rest%20API%20document-%20Installment%20service%20_Fa.pdf]

### 6.9 Status (inquiry)

`GET /api/online/payment/v1/status` · query parameter, no request body · JSON response. Use this read operation to reconcile ambiguous results. Poll interval, retry limit and status retention are not documented (searched: Self-CMS 2.1 §§10–12, REST 1.7 Status). [src: https://academy.snapppay.ir/self-cms/] [src: https://github.com/backendprogramer/laravel-snapp-pay/blob/main/resources/documents/SnappPay%20Rest%20API%20document-%20Installment%20service%20_Fa.pdf] [secondary: https://raw.githubusercontent.com/shetabit/multipay/master/src/Drivers/SnappPay/SnappPay.php]

| Request field | Type | Required | Meaning |
| --- | --- | --- | --- |
| `paymentToken` | string query parameter | Yes | URL-encoded stored payment token. [src: https://github.com/backendprogramer/laravel-snapp-pay/blob/main/resources/documents/SnappPay%20Rest%20API%20document-%20Installment%20service%20_Fa.pdf] [secondary: https://raw.githubusercontent.com/shetabit/multipay/master/src/Drivers/SnappPay/SnappPay.php] |

| Response field | Type | Meaning |
| --- | --- | --- |
| `response.transactionId` | string | Merchant transaction ID. [src: https://github.com/backendprogramer/laravel-snapp-pay/blob/main/resources/documents/SnappPay%20Rest%20API%20document-%20Installment%20service%20_Fa.pdf] [secondary: https://raw.githubusercontent.com/shetabit/multipay/master/src/Drivers/SnappPay/SnappPay.php] |
| `response.status` | enum string | `SETTLE`, `CANCEL`, `VERIFY`, `PENDING`, `REVERT`. [src: https://academy.snapppay.ir/self-cms/] |
| `response.amount` | numeric, IRR | Amount added in revision 1.8. The 1.7 sample predates it. Presence in every state is not documented (searched: Self-CMS 2.1 §10 and revision history, REST 1.7 Status). [src: https://academy.snapppay.ir/self-cms/] [src: https://github.com/backendprogramer/laravel-snapp-pay/blob/main/resources/documents/SnappPay%20Rest%20API%20document-%20Installment%20service%20_Fa.pdf] |

Example combines the REST 1.7 shape and later Status fields. Error shape is the shared envelope. [src: https://academy.snapppay.ir/self-cms/] [src: https://github.com/backendprogramer/laravel-snapp-pay/blob/main/resources/documents/SnappPay%20Rest%20API%20document-%20Installment%20service%20_Fa.pdf]

```http
GET /api/online/payment/v1/status?paymentToken=PAYMENT_TOKEN
```

```json
{"successful":true,"response":{"transactionId":"12345","status":"SETTLE","amount":1000000}}
```

### 6.10 Cancel (full post-settlement refund)

`POST /api/online/payment/v1/cancel` · JSON. For a settled purchase, Cancel voids the entire order. Implementation is mandatory. The operation is irreversible and requires admin approval before submission. [src: https://academy.snapppay.ir/self-cms/] [src: https://github.com/backendprogramer/laravel-snapp-pay/blob/main/resources/documents/SnappPay%20Rest%20API%20document-%20Installment%20service%20_Fa.pdf] [secondary: https://raw.githubusercontent.com/shetabit/multipay/master/src/Drivers/SnappPay/SnappPay.php]

| Request field | Type | Required | Meaning |
| --- | --- | --- | --- |
| `paymentToken` | string | Yes | Settled payment token. The documented request has no amount argument. [src: https://github.com/backendprogramer/laravel-snapp-pay/blob/main/resources/documents/SnappPay%20Rest%20API%20document-%20Installment%20service%20_Fa.pdf] [secondary: https://raw.githubusercontent.com/shetabit/multipay/master/src/Drivers/SnappPay/SnappPay.php] |

| Response field | Type | Meaning |
| --- | --- | --- |
| `response.transactionId` | string | Merchant transaction ID in REST 1.7 sample. [src: https://github.com/backendprogramer/laravel-snapp-pay/blob/main/resources/documents/SnappPay%20Rest%20API%20document-%20Installment%20service%20_Fa.pdf] |

REST 1.7 examples with placeholder values. Error shape is the shared envelope. [src: https://github.com/backendprogramer/laravel-snapp-pay/blob/main/resources/documents/SnappPay%20Rest%20API%20document-%20Installment%20service%20_Fa.pdf]

```json
{"paymentToken":"PAYMENT_TOKEN"}
```

```json
{"successful":true,"response":{"transactionId":"12345"}}
```

Duplicate-call semantics, time limit and timing of credit returning to the customer are not documented (searched: Self-CMS 2.1 §13, REST 1.7 Cancel). For an ambiguous response, Status can report `CANCEL`. Reconcile before resubmission as an adapter safety choice. [src: https://academy.snapppay.ir/self-cms/] [src: https://github.com/backendprogramer/laravel-snapp-pay/blob/main/resources/documents/SnappPay%20Rest%20API%20document-%20Installment%20service%20_Fa.pdf]

### 6.11 Update (partial post-settlement refund)

`POST /api/online/payment/v1/update` · JSON. Modify a settled order by sending a lower total and the revised cart. Remove fully removed products from `cartItems`. Multi-item stores must implement Update. The operation is irreversible and requires admin approval. [src: https://academy.snapppay.ir/self-cms/] [src: https://github.com/backendprogramer/laravel-snapp-pay/blob/main/resources/documents/SnappPay%20Rest%20API%20document-%20Installment%20service%20_Fa.pdf] [secondary: https://raw.githubusercontent.com/shetabit/multipay/master/src/Drivers/SnappPay/SnappPay.php]

| Request field | Type | Required | Constraints and meaning |
| --- | --- | --- | --- |
| `paymentToken` | string | Yes in REST 1.7 | Settled payment token. [src: https://github.com/backendprogramer/laravel-snapp-pay/blob/main/resources/documents/SnappPay%20Rest%20API%20document-%20Installment%20service%20_Fa.pdf] [secondary: https://raw.githubusercontent.com/shetabit/multipay/master/src/Drivers/SnappPay/SnappPay.php] [secondary: https://raw.githubusercontent.com/eamirgh/snapp-pay-laravel/master/src/DTOs/UpdateOrderRequest.php] |
| `amount` | integer IRR | Yes | Revised payable total, strictly less than the order total. [src: https://academy.snapppay.ir/self-cms/] [src: https://github.com/backendprogramer/laravel-snapp-pay/blob/main/resources/documents/SnappPay%20Rest%20API%20document-%20Installment%20service%20_Fa.pdf] |
| `cartList` | array of objects | Yes in REST 1.7 | Full remaining cart data using §6.3 fields. Omit fully removed products. [src: https://academy.snapppay.ir/self-cms/] [src: https://github.com/backendprogramer/laravel-snapp-pay/blob/main/resources/documents/SnappPay%20Rest%20API%20document-%20Installment%20service%20_Fa.pdf] [secondary: https://raw.githubusercontent.com/eamirgh/snapp-pay-laravel/master/src/DTOs/UpdateOrderRequest.php] |
| `discountAmount` | integer IRR | No in REST 1.7 | Revised discount. Current requiredness: not documented (searched: Self-CMS 2.1 §14 accessible prose). The newer third-party SDK always serializes it. [src: https://github.com/backendprogramer/laravel-snapp-pay/blob/main/resources/documents/SnappPay%20Rest%20API%20document-%20Installment%20service%20_Fa.pdf] [secondary: https://raw.githubusercontent.com/shetabit/multipay/master/src/Drivers/SnappPay/SnappPay.php] [secondary: https://raw.githubusercontent.com/eamirgh/snapp-pay-laravel/master/src/DTOs/UpdateOrderRequest.php] |
| `externalSourceAmount` | integer IRR | No in REST 1.7 | Revised external contribution. Current requiredness: not documented (searched: Self-CMS 2.1 §14 accessible prose). The newer third-party SDK always serializes it. [src: https://github.com/backendprogramer/laravel-snapp-pay/blob/main/resources/documents/SnappPay%20Rest%20API%20document-%20Installment%20service%20_Fa.pdf] [secondary: https://raw.githubusercontent.com/shetabit/multipay/master/src/Drivers/SnappPay/SnappPay.php] [secondary: https://raw.githubusercontent.com/eamirgh/snapp-pay-laravel/master/src/DTOs/UpdateOrderRequest.php] |
| `paymentMethodTypeDto` | enum string | Yes in REST 1.7 | Legacy value `INSTALLMENT`, also sent by Shetabit. The newer third-party SDK omits it. Current requiredness or replacement is not documented (searched: Self-CMS 2.1 §14 accessible prose). Retain as a legacy example field and confirm the current Stage contract before use. [src: https://github.com/backendprogramer/laravel-snapp-pay/blob/main/resources/documents/SnappPay%20Rest%20API%20document-%20Installment%20service%20_Fa.pdf] [secondary: https://raw.githubusercontent.com/shetabit/multipay/master/src/Drivers/SnappPay/SnappPay.php] [secondary: https://raw.githubusercontent.com/eamirgh/snapp-pay-laravel/master/src/DTOs/UpdateOrderRequest.php] |

| Response field | Type | Meaning |
| --- | --- | --- |
| `response.transactionId` | string | Merchant transaction ID in REST 1.7 sample. Update's resulting amount and refund reference in this response are not documented (searched: Self-CMS 2.1 §14 accessible prose, REST 1.7 Update sample). [src: https://github.com/backendprogramer/laravel-snapp-pay/blob/main/resources/documents/SnappPay%20Rest%20API%20document-%20Installment%20service%20_Fa.pdf] |

Legacy REST 1.7 request and response, adapted to a 700,000 IRR remaining cart. Error shape is the shared envelope. [src: https://github.com/backendprogramer/laravel-snapp-pay/blob/main/resources/documents/SnappPay%20Rest%20API%20document-%20Installment%20service%20_Fa.pdf]

```json
{
  "paymentToken": "PAYMENT_TOKEN",
  "paymentMethodTypeDto": "INSTALLMENT",
  "amount": 700000,
  "discountAmount": 0,
  "externalSourceAmount": 0,
  "cartList": [
    {
      "cartId": 1,
      "totalAmount": 700000,
      "cartItems": [
        {"id": 1, "name": "Item", "category": "Goods", "count": 1, "amount": 700000, "commissionType": 100}
      ]
    }
  ]
}
```

```json
{"successful":true,"response":{"transactionId":"12345"}}
```

Repeat Update, whether reductions compare to original or current total after earlier updates, and deadlines: not documented (searched: Self-CMS 2.1 §14, REST 1.7 Update). [src: https://academy.snapppay.ir/self-cms/] [src: https://github.com/backendprogramer/laravel-snapp-pay/blob/main/resources/documents/SnappPay%20Rest%20API%20document-%20Installment%20service%20_Fa.pdf]

### 6.12 Standalone refund

Standalone Refund endpoint, method, content type, request and response schemas, examples, repeat-call behaviour and deadlines: not documented (searched: full Self-CMS 2.1 operation list, REST 1.7 operation list, Shetabit driver). The documented paths for returning value are Revert, Cancel and Update. [src: https://academy.snapppay.ir/self-cms/] [src: https://github.com/backendprogramer/laravel-snapp-pay/blob/main/resources/documents/SnappPay%20Rest%20API%20document-%20Installment%20service%20_Fa.pdf] [secondary: https://raw.githubusercontent.com/shetabit/multipay/master/src/Drivers/SnappPay/SnappPay.php]

## 7. Callback

SnappPay returns the customer's browser to the allowlisted `returnURL` with an HTTP POST form. The provider documents these three parameters. [src: https://academy.snapppay.ir/self-cms/] [src: https://github.com/backendprogramer/laravel-snapp-pay/blob/main/resources/documents/SnappPay%20Rest%20API%20document-%20Installment%20service%20_Fa.pdf]

| Field | Type | Required | Meaning |
| --- | --- | --- | --- |
| `transactionId` | string | Documented field | Merchant-generated ID sent to Token. Resolve it against the stored attempt and use the stored payment token for subsequent calls. [src: https://academy.snapppay.ir/self-cms/] [src: https://github.com/backendprogramer/laravel-snapp-pay/blob/main/resources/documents/SnappPay%20Rest%20API%20document-%20Installment%20service%20_Fa.pdf] |
| `state` | enum string | Documented field | `OK` signals successful checkout and triggers Verify for a fulfillable order. `FAILED` signals failed checkout. Self-CMS §7 points to Revert, subject to the §9 support requirement. [src: https://academy.snapppay.ir/self-cms/] [src: https://github.com/backendprogramer/laravel-snapp-pay/blob/main/resources/documents/SnappPay%20Rest%20API%20document-%20Installment%20service%20_Fa.pdf] |
| `amount` | numeric form value | Documented field | Transaction amount in IRR. Treat it as a hint and obtain the authoritative amount from server-side Status before recording payment. [src: https://academy.snapppay.ir/self-cms/] [src: https://github.com/backendprogramer/laravel-snapp-pay/blob/main/resources/documents/SnappPay%20Rest%20API%20document-%20Installment%20service%20_Fa.pdf] |

Adapter interpretation: correlate the callback to the attempt, deduplicate it, and treat `OK` as pending until Verify and Settle succeed or Status establishes settlement. Use a matching Status `transactionId` and `amount` for the engine's verified amount check. The callback has no documented payment token field. Signature, exact form media type, field omission rules, and a distinct customer-cancel signal are not documented (searched: Self-CMS 2.1 §§5–7, REST 1.7 callback description and table). [src: https://academy.snapppay.ir/self-cms/] [src: https://github.com/backendprogramer/laravel-snapp-pay/blob/main/resources/documents/SnappPay%20Rest%20API%20document-%20Installment%20service%20_Fa.pdf]

## 8. Status and error codes

The table covers the current guide's callback and Status values and the entire REST 1.7 numeric error table. The mappings are adapter decisions. A current numeric catalog is not documented (searched: accessible Self-CMS 2.1 response, recovery, and FAQ sections, Shetabit driver). Persian wire messages for these codes are not documented (searched: Self-CMS 2.1, REST 1.7 error table). The legacy error envelope carries runtime `errorData.message`. [src: https://academy.snapppay.ir/self-cms/] [src: https://github.com/backendprogramer/laravel-snapp-pay/blob/main/resources/documents/SnappPay%20Rest%20API%20document-%20Installment%20service%20_Fa.pdf] [secondary: https://raw.githubusercontent.com/shetabit/multipay/master/src/Drivers/SnappPay/SnappPay.php]

| Signal | Code | English meaning | Persian message | Adapter outcome |
| --- | --- | --- | --- | --- |
| Callback | `OK` | Customer finished checkout. Server confirmation required. [src: https://academy.snapppay.ir/self-cms/] | not documented (searched: Self-CMS §7) | `pending` |
| Callback | `FAILED` | Checkout failed. §7 directs Revert. [src: https://academy.snapppay.ir/self-cms/] | not documented (searched: Self-CMS §7) | `failed` |
| Status | `SETTLE` | Purchase finalized. [src: https://academy.snapppay.ir/self-cms/] | not documented (searched: Self-CMS §§10, 12) | `paid` after ID and amount match |
| Status | `CANCEL` | Settled purchase cancelled. [src: https://academy.snapppay.ir/self-cms/] | not documented (searched: Self-CMS §§10, 13) | `cancelled` |
| Status | `VERIFY` | Verified and awaiting Settle. [src: https://academy.snapppay.ir/self-cms/] | not documented (searched: Self-CMS §§10–12) | `pending`, proceed to Settle |
| Status | `PENDING` | Verification still pending. [src: https://academy.snapppay.ir/self-cms/] | not documented (searched: Self-CMS §§10–11) | `pending`, retry Verify only in the documented recovery branch |
| Status | `REVERT` | Reversed before settlement. [src: https://academy.snapppay.ir/self-cms/] | not documented (searched: Self-CMS §§7, 9–10) | `cancelled` for payment state |
| HTTP 2xx | `successful: true` | Merchant API call succeeded. Business state still depends on the operation. [src: https://academy.snapppay.ir/self-cms/] [src: https://github.com/backendprogramer/laravel-snapp-pay/blob/main/resources/documents/SnappPay%20Rest%20API%20document-%20Installment%20service%20_Fa.pdf] | not documented (searched: response format) | `paid` after Settle and amount match, `cancelled` after Cancel/Revert, otherwise follow operation state |
| HTTP 4xx | `successful: false` | Request failed. Inspect the specific error. [src: https://academy.snapppay.ir/self-cms/] [src: https://github.com/backendprogramer/laravel-snapp-pay/blob/main/resources/documents/SnappPay%20Rest%20API%20document-%20Installment%20service%20_Fa.pdf] | not documented (searched: response format) | `failed` by default, apply explicit code mapping below |
| HTTP 5xx | `successful: false` | Provider error. A write can have an ambiguous outcome. [src: https://academy.snapppay.ir/self-cms/] [src: https://github.com/backendprogramer/laravel-snapp-pay/blob/main/resources/documents/SnappPay%20Rest%20API%20document-%20Installment%20service%20_Fa.pdf] | not documented (searched: response format) | `retryable` after reconciliation for writes |
| HTTP 400 example | `400` | Generic error envelope example. Specific meaning not documented (searched: REST 1.7 response-format section). [src: https://github.com/backendprogramer/laravel-snapp-pay/blob/main/resources/documents/SnappPay%20Rest%20API%20document-%20Installment%20service%20_Fa.pdf] | not documented (searched: REST 1.7 response example) | `failed` |
| HTTP 500 | `1000` | Internal server error, all services. [src: https://github.com/backendprogramer/laravel-snapp-pay/blob/main/resources/documents/SnappPay%20Rest%20API%20document-%20Installment%20service%20_Fa.pdf] | not documented (searched: REST 1.7 error table) | `retryable` after reconciliation for writes |
| HTTP 401 | `1003` | Invalid token, all services. [src: https://github.com/backendprogramer/laravel-snapp-pay/blob/main/resources/documents/SnappPay%20Rest%20API%20document-%20Installment%20service%20_Fa.pdf] | not documented (searched: REST 1.7 error table) | `retryable` with fresh JWT when expiry is plausible |
| HTTP 409 | `1008` | Duplicate transaction ID, Token. [src: https://github.com/backendprogramer/laravel-snapp-pay/blob/main/resources/documents/SnappPay%20Rest%20API%20document-%20Installment%20service%20_Fa.pdf] | not documented (searched: REST 1.7 error table) | `failed` for a new attempt, `pending` if reconciling an uncertain original request |
| HTTP 400 | `1011` | Invalid transaction status, Verify/Settle/Revert. [src: https://github.com/backendprogramer/laravel-snapp-pay/blob/main/resources/documents/SnappPay%20Rest%20API%20document-%20Installment%20service%20_Fa.pdf] | not documented (searched: REST 1.7 error table) | Query Status. `already-verified` describes the Verify step only if trusted Status shows `VERIFY`, then Settle. Apply the Status mapping for other known states. |
| HTTP 401 | `1013` | Merchant venture blocked, all services. [src: https://github.com/backendprogramer/laravel-snapp-pay/blob/main/resources/documents/SnappPay%20Rest%20API%20document-%20Installment%20service%20_Fa.pdf] | not documented (searched: REST 1.7 error table) | `failed` |
| FAQ | Access Denied | Usually indicates missing IP allowlisting. HTTP and body codes are not documented (searched: Self-CMS 2.1 FAQ). [src: https://academy.snapppay.ir/self-cms/] | not documented (searched: Self-CMS 2.1 FAQ) | `failed` |
| FAQ | Unauthorized | Check Basic encoding, API credentials, method and endpoint. HTTP and body codes are not documented (searched: Self-CMS 2.1 FAQ). [src: https://academy.snapppay.ir/self-cms/] | not documented (searched: Self-CMS 2.1 FAQ) | `failed` for credential/configuration errors |

## 9. BNPL specifics

- Eligibility takes the order amount and optionally the method list. The request table contains no customer identifiers. Display the returned title and description unchanged when eligible, and rerun eligibility after each price change. [src: https://academy.snapppay.ir/self-cms/] [src: https://github.com/backendprogramer/laravel-snapp-pay/blob/main/resources/documents/SnappPay%20Rest%20API%20document-%20Installment%20service%20_Fa.pdf]
- Token requires a mobile number and an itemized cart. Multiply unit price by quantity, add excluded tax and shipping, then subtract discount and external contribution from the combined cart total. Section 6.3 lists the fields. National code and accepted mobile format are not documented (searched: Self-CMS 2.1 §§4 and 6, REST 1.7 eligibility and token tables). [src: https://academy.snapppay.ir/self-cms/] [src: https://github.com/backendprogramer/laravel-snapp-pay/blob/main/resources/documents/SnappPay%20Rest%20API%20document-%20Installment%20service%20_Fa.pdf] [secondary: https://raw.githubusercontent.com/shetabit/multipay/master/src/Drivers/SnappPay/SnappPay.php]
- The merchant FAQ requires installment item prices to stay at or below cash prices and permits installment-only discounts. The cart schema represents discount and external contribution directly. Commission type identifies the contracted category code. A distinct wire field for customer surcharge is not documented (searched: Self-CMS 2.1 §6, REST 1.7 Token and Update). [src: https://academy.snapppay.ir/2026/04/20/faq/] [src: https://academy.snapppay.ir/self-cms/] [src: https://github.com/backendprogramer/laravel-snapp-pay/blob/main/resources/documents/SnappPay%20Rest%20API%20document-%20Installment%20service%20_Fa.pdf] [src: https://academy.snapppay.ir/2026/03/03/%D8%A7%D9%81%D8%B2%D9%88%D9%86%D9%87-%D9%81%D8%B9%D8%A7%D9%84%D8%B3%D8%A7%D8%B2%DB%8C-%D8%AF%D8%B1%DA%AF%D8%A7%D9%87-%D8%A7%D9%82%D8%B3%D8%B7%DB%8C-%D8%A7%D8%B3%D9%86%D9%BE%D9%BE/]
- Settle immediately after successful Verify to finalize the purchase. Exact Settle and automatic Revert windows are not documented (searched: Self-CMS 2.1 §§7–12, REST 1.7 Verify and Settle). [src: https://academy.snapppay.ir/self-cms/] [src: https://github.com/backendprogramer/laravel-snapp-pay/blob/main/resources/documents/SnappPay%20Rest%20API%20document-%20Installment%20service%20_Fa.pdf]
- Use Cancel for the full settled order and Update for a partial reduction with the remaining items. Revert covers a pre-settlement reversal where enabled by SnappPay. [src: https://academy.snapppay.ir/self-cms/] [src: https://github.com/backendprogramer/laravel-snapp-pay/blob/main/resources/documents/SnappPay%20Rest%20API%20document-%20Installment%20service%20_Fa.pdf]

## 10. Gotchas

- Persist both IDs before redirect. The merchant generates `transactionId`, while SnappPay issues the payment token used by Verify, Settle, Status, Cancel, Update and Revert. Duplicate IDs can produce `1008`. [src: https://academy.snapppay.ir/self-cms/] [src: https://github.com/backendprogramer/laravel-snapp-pay/blob/main/resources/documents/SnappPay%20Rest%20API%20document-%20Installment%20service%20_Fa.pdf] [secondary: https://raw.githubusercontent.com/shetabit/multipay/master/src/Drivers/SnappPay/SnappPay.php]
- Server-side Verify is single-shot for ordinary callback processing. The documented Status-based timeout procedure can permit a second Verify when the first outcome remains `PENDING`. Shetabit uses a legacy 60-second timeout and returns from Verify without settling. Follow Self-CMS 2.1's 30-second timeout, recovery procedure, and mandatory Settle. [src: https://academy.snapppay.ir/self-cms/] [secondary: https://raw.githubusercontent.com/shetabit/multipay/master/src/Drivers/SnappPay/SnappPay.php]
- The callback allowlist covers a registered base address, and the activation guide asks for an exact HTTPS callback URL. The engine's per-attempt URL suffix needs Stage validation. [src: https://academy.snapppay.ir/self-cms/] [src: https://academy.snapppay.ir/2026/04/21/activation/] [src: https://github.com/backendprogramer/laravel-snapp-pay/blob/main/resources/documents/SnappPay%20Rest%20API%20document-%20Installment%20service%20_Fa.pdf]
- For an engine amount check, use SnappPay's server-side Status amount. The legacy Verify and Settle examples only show `transactionId`. Provider behaviour when Status omits amount is not documented (searched: Self-CMS 2.1 Status and history, REST 1.7 Status). [src: https://academy.snapppay.ir/self-cms/] [src: https://github.com/backendprogramer/laravel-snapp-pay/blob/main/resources/documents/SnappPay%20Rest%20API%20document-%20Installment%20service%20_Fa.pdf]
- Access JWT and payment token are separate. Treat both as sensitive in adapter logging, along with Basic authorization, credentials, the customer's mobile, and checkout URLs containing tokens. The access JWT expires after 3,600 seconds. Follow the current provider instruction to avoid caching. [src: https://academy.snapppay.ir/self-cms/] [src: https://github.com/backendprogramer/laravel-snapp-pay/blob/main/resources/documents/SnappPay%20Rest%20API%20document-%20Installment%20service%20_Fa.pdf] [src: https://academy.snapppay.ir/2026/06/06/snapppay-gateway-tech-guide/] [secondary: https://raw.githubusercontent.com/shetabit/multipay/master/src/Drivers/SnappPay/SnappPay.php]
- The official WooCommerce setup guide corroborates IP matching and category-specific commission configuration. Plugin wire behaviour is not documented (searched: WooCommerce 1.4.2 download page and ZIP, which could not be inspected). [secondary: https://academy.snapppay.ir/2026/03/03/%D8%A7%D9%81%D8%B2%D9%88%D9%86%D9%87-%D9%81%D8%B9%D8%A7%D9%84%D8%B3%D8%A7%D8%B2%DB%8C-%D8%AF%D8%B1%DA%AF%D8%A7%D9%87-%D8%A7%D9%82%D8%B3%D8%B7%DB%8C-%D8%A7%D8%B3%D9%86%D9%BE%D9%BE/] [secondary: https://academy.snapppay.ir/wp-content/uploads/2026/03/snapppay-woocommerce-gateway-v1.4.2.zip]

## 11. Open questions

1. What are the exact Verify and Settle deadlines, and when does each timer start? How soon does a missed deadline become visible via Status? Not documented (searched: Self-CMS 2.1 §§7–12, REST 1.7 Verify and Settle). [src: https://academy.snapppay.ir/self-cms/] [src: https://github.com/backendprogramer/laravel-snapp-pay/blob/main/resources/documents/SnappPay%20Rest%20API%20document-%20Installment%20service%20_Fa.pdf]
2. Obtain the current Postman collection referenced in the FAQ. Confirm current error codes, OAuth error shape, and exact Eligibility title and payment-method array shapes. These are not documented (searched: accessible Self-CMS 2.1 response, eligibility and FAQ sections, REST 1.7 eligibility and errors). [src: https://academy.snapppay.ir/self-cms/] [src: https://github.com/backendprogramer/laravel-snapp-pay/blob/main/resources/documents/SnappPay%20Rest%20API%20document-%20Installment%20service%20_Fa.pdf] [secondary: https://raw.githubusercontent.com/eamirgh/snapp-pay-laravel/master/src/DTOs/EligibilityResult.php]
3. Does Status always supply the payable amount after Verify, Settle and Update? Can it confirm an update or locate a lost Token response by merchant ID? These guarantees are not documented (searched: Self-CMS 2.1 §§6, 10 and 14, REST 1.7 Token, Status and Update). [src: https://academy.snapppay.ir/self-cms/] [src: https://github.com/backendprogramer/laravel-snapp-pay/blob/main/resources/documents/SnappPay%20Rest%20API%20document-%20Installment%20service%20_Fa.pdf]
4. Confirm callback content type, path and query allowlisting, cancellation signal and whether `FAILED` requires Revert for merchants with Revert disabled. These details are not documented (searched: Self-CMS 2.1 §§5, 7 and 9, activation guide, REST 1.7 callback). [src: https://academy.snapppay.ir/self-cms/] [src: https://academy.snapppay.ir/2026/04/21/activation/] [src: https://github.com/backendprogramer/laravel-snapp-pay/blob/main/resources/documents/SnappPay%20Rest%20API%20document-%20Installment%20service%20_Fa.pdf]
5. Confirm current Update schema, how repeated reductions compare to previous totals, and duplicate or timeout outcomes for Cancel, Update and Revert. Current details are not documented (searched: Self-CMS 2.1 §§9–14, REST 1.7 mutation examples, Shetabit driver, newer Laravel Update DTO). [src: https://academy.snapppay.ir/self-cms/] [src: https://github.com/backendprogramer/laravel-snapp-pay/blob/main/resources/documents/SnappPay%20Rest%20API%20document-%20Installment%20service%20_Fa.pdf] [secondary: https://raw.githubusercontent.com/shetabit/multipay/master/src/Drivers/SnappPay/SnappPay.php] [secondary: https://raw.githubusercontent.com/eamirgh/snapp-pay-laravel/master/src/DTOs/UpdateOrderRequest.php]
6. Confirm the provisioned Stage base URL and fixtures, production eligibility thresholds, mobile format and current identifier limits. These are not documented (searched: Self-CMS 2.1 §§4–6 and FAQ, activation and technical-access guides, REST 1.7 eligibility and token tables). [src: https://academy.snapppay.ir/self-cms/] [src: https://academy.snapppay.ir/2026/04/21/activation/] [src: https://academy.snapppay.ir/2026/06/06/snapppay-gateway-tech-guide/] [src: https://github.com/backendprogramer/laravel-snapp-pay/blob/main/resources/documents/SnappPay%20Rest%20API%20document-%20Installment%20service%20_Fa.pdf]

## 12. Sources

| Role | Source | Access date |
| --- | --- | --- |
| Primary | SnappPay Academy Self-CMS revision 2.1, https://academy.snapppay.ir/self-cms/ | 2026-12-12 |
| Primary | SnappPay REST API installment guide revision 1.7, dated 2022-09-20, provider-authored PDF on a third-party repository, https://github.com/backendprogramer/laravel-snapp-pay/blob/main/resources/documents/SnappPay%20Rest%20API%20document-%20Installment%20service%20_Fa.pdf | 2026-12-12 |
| Primary | SnappPay Academy gateway activation, https://academy.snapppay.ir/2026/04/21/activation/ | 2026-12-12 |
| Primary | SnappPay Academy Technical Access, https://academy.snapppay.ir/2026/06/06/snapppay-gateway-tech-guide/ | 2026-12-12 |
| Primary | SnappPay Academy merchant FAQ, https://academy.snapppay.ir/2026/04/20/faq/ | 2026-12-12 |
| Primary and plugin corroboration | SnappPay Academy WooCommerce installation and commission guide, https://academy.snapppay.ir/2026/03/03/%D8%A7%D9%81%D8%B2%D9%88%D9%86%D9%87-%D9%81%D8%B9%D8%A7%D9%84%D8%B3%D8%A7%D8%B2%DB%8C-%D8%AF%D8%B1%DA%AF%D8%A7%D9%87-%D8%A7%D9%82%D8%B3%D8%B7%DB%8C-%D8%A7%D8%B3%D9%86%D9%BE%D9%BE/ | 2026-12-12 |
| Secondary corroboration attempt | Provider WooCommerce 1.4.2 ZIP, https://academy.snapppay.ir/wp-content/uploads/2026/03/snapppay-woocommerce-gateway-v1.4.2.zip (download link confirmed, source archive inaccessible) | 2026-12-12 |
| Secondary | Shetabit Multipay SnappPay driver, labelled 1.8 in source, https://raw.githubusercontent.com/shetabit/multipay/master/src/Drivers/SnappPay/SnappPay.php | 2026-12-12 |
| Secondary | Shetabit Multipay default configuration, https://github.com/shetabit/multipay/blob/master/config/payment.php | 2026-12-12 |
| Secondary | Third-party Laravel SDK Cart DTO, https://raw.githubusercontent.com/eamirgh/snapp-pay-laravel/master/src/DTOs/Cart.php | 2026-12-12 |
| Secondary | Third-party Laravel SDK EligibilityResult DTO, https://raw.githubusercontent.com/eamirgh/snapp-pay-laravel/master/src/DTOs/EligibilityResult.php | 2026-12-12 |
| Secondary | Third-party Laravel SDK UpdateOrderRequest DTO, https://raw.githubusercontent.com/eamirgh/snapp-pay-laravel/master/src/DTOs/UpdateOrderRequest.php | 2026-12-12 |
