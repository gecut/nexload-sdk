# Behpardakht Mellat gateway reference

- Slug: `behpardakht` · Kind: direct bank PSP [src: https://www.scribd.com/document/1001735011/Mellat-PGW-Tech-Doc-Ver-1-39-Fa]
- Researched: 2026-12-12 · Primary docs: https://www.scribd.com/document/1001735011/Mellat-PGW-Tech-Doc-Ver-1-39-Fa (provider-authored guide, public mirror), https://manuals.plus/m/3872a83d748b07ed1f5d17e5ba4cbcae72d862bbf7cc6801e2596d5a0c6e9d09.pdf#page=8 (older provider-authored guide, public mirror) · API version: SOAP IPG, guide revision `1.39` (Azar 1404). Separate wire API version: not documented (searched: both developer guides). [src: https://www.scribd.com/document/1001735011/Mellat-PGW-Tech-Doc-Ver-1-39-Fa] [src: https://manuals.plus/m/3872a83d748b07ed1f5d17e5ba4cbcae72d862bbf7cc6801e2596d5a0c6e9d09.pdf#page=8]

## 1. Summary

Call `bpPayRequest`, POST the returned `RefId` to the hosted payment page, and bind the browser callback to the original order and token. [src: https://www.scribd.com/document/1001735011/Mellat-PGW-Tech-Doc-Ver-1-39-Fa]
Verify server-side within 20 minutes of a successful sale, then settle explicitly. `bpVerifySettleRequest` can combine the two calls. [src: https://www.scribd.com/document/1001735011/Mellat-PGW-Tech-Doc-Ver-1-39-Fa]
Send integer Iranian rials (IRR). The multipay driver converts its configured input currency to rials before issuing SOAP. [src: https://www.scribd.com/document/1001735011/Mellat-PGW-Tech-Doc-Ver-1-39-Fa] §2.3 [secondary: https://github.com/shetabit/multipay/blob/68b9fe0f208ec6e525d13c98ed9dba278c3596f6/src/Drivers/Behpardakht/Behpardakht.php]
A callback `ResCode=0` is a payment-page result. Verification and settlement determine whether the adapter can report `paid`. [src: https://www.scribd.com/document/1001735011/Mellat-PGW-Tech-Doc-Ver-1-39-Fa]

## 2. Environments

| Environment | Service | Hosted payment |
| --- | --- | --- |
| Production | Base `https://bpm.shaparak.ir`; WSDL discovery `GET https://bpm.shaparak.ir/pgwchannel/services/pgw?wsdl`; SOAP `POST https://bpm.shaparak.ir/pgwchannel/services/pgw` using the WSDL binding. [src: https://manuals.plus/m/3872a83d748b07ed1f5d17e5ba4cbcae72d862bbf7cc6801e2596d5a0c6e9d09.pdf#page=8] [src: https://manuals.plus/m/6f6926fef4887841f1d5adfdc82ea137f20055eb3f7798af4e229c1df9943477] [src: https://bpm.shaparak.ir/pgwchannel/services/pgw?wsdl] | Persian checkout `https://bpm.shaparak.ir/pgwchannel/startpay.mellat`. The current guide also lists English and Iranian-goods pages. Their full URLs are not documented (searched: accessible v1.39 mirror, where these hyperlinks render as `[Link]`; v1.1 guide). [src: https://www.scribd.com/document/1001735011/Mellat-PGW-Tech-Doc-Ver-1-39-Fa] [src: https://manuals.plus/m/3872a83d748b07ed1f5d17e5ba4cbcae72d862bbf7cc6801e2596d5a0c6e9d09.pdf#page=8] [src: https://manuals.plus/m/6f6926fef4887841f1d5adfdc82ea137f20055eb3f7798af4e229c1df9943477] [secondary: https://github.com/shetabit/multipay/blob/68b9fe0f208ec6e525d13c98ed9dba278c3596f6/config/payment.php] |
| Test | The provider lists a distinct test service and records a test-address change in revision 1.34. Current base and WSDL URLs: not documented (searched: accessible v1.39 mirror, where the link targets are missing; v1.1 guide; provider website and merchant portal). [src: https://www.scribd.com/document/1001735011/Mellat-PGW-Tech-Doc-Ver-1-39-Fa] [src: https://manuals.plus/m/3872a83d748b07ed1f5d17e5ba4cbcae72d862bbf7cc6801e2596d5a0c6e9d09.pdf#page=8] | Persian and English test pages are listed. Their URLs are not documented (searched: accessible v1.39 mirror, where the links are masked; v1.1 guide). Test `payerId` must be `"0"`. [src: https://www.scribd.com/document/1001735011/Mellat-PGW-Tech-Doc-Ver-1-39-Fa] |

Sandbox activation steps, shared merchant credentials, test cards and public access: not documented (searched: v1.39 §§2.1–2.3 and v1.1 integration guide). The general onboarding prerequisite is registration of the merchant server's source IP with Behpardakht. [src: https://www.scribd.com/document/1001735011/Mellat-PGW-Tech-Doc-Ver-1-39-Fa] [src: https://manuals.plus/m/3872a83d748b07ed1f5d17e5ba4cbcae72d862bbf7cc6801e2596d5a0c6e9d09.pdf#page=8]

## 3. Credentials

| Adapter key | Type and validation | Secret | Issuer and role |
| --- | --- | --- | --- |
| `terminalId` | `long`. Adapter schema can accept a decimal string and serialize it as a SOAP `long`. | No | Behpardakht issues the merchant terminal identifier. [src: https://www.scribd.com/document/1001735011/Mellat-PGW-Tech-Doc-Ver-1-39-Fa] |
| `userName` | Nonempty string. Length and character set: not documented (searched: v1.39 §§2.1–2.3). | No, merchant configuration | Behpardakht issues the terminal username. [src: https://www.scribd.com/document/1001735011/Mellat-PGW-Tech-Doc-Ver-1-39-Fa] |
| `userPassword` | Nonempty string. Length and character set: not documented (searched: v1.39 §§2.1–2.3). | Yes | Behpardakht issues the terminal password. [src: https://www.scribd.com/document/1001735011/Mellat-PGW-Tech-Doc-Ver-1-39-Fa] |

Source IP and registered callback domain are onboarding configuration. Merchants subject to MANA customer identity checks also need a secret encryption key agreed with Shaparak for the optional identity integration, mandatory for brokers. Key provisioning details: not documented (searched: v1.39 §2.3). [src: https://www.scribd.com/document/1001735011/Mellat-PGW-Tech-Doc-Ver-1-39-Fa]

## 4. Authentication

SOAP calls carry the terminal credentials as arguments inside the XML body. `bpRefundToPANRequest` lists `User` and `Password` for the same credentials. Source IP must be registered. HTTP authorization headers, OAuth, token issuance and refresh: not documented (searched: v1.39 §§2.1–2.3 and v1.1 guide). Browser handoff uses the payment `RefId` and the registered-site `Referer`. [src: https://www.scribd.com/document/1001735011/Mellat-PGW-Tech-Doc-Ver-1-39-Fa] [src: https://manuals.plus/m/3872a83d748b07ed1f5d17e5ba4cbcae72d862bbf7cc6801e2596d5a0c6e9d09.pdf#page=8]

## 5. Money

| Field | Contract |
| --- | --- |
| Wire unit | IRR. Multipay converts host-configured currency into rials for SOAP. Its default Toman setting describes host input. [secondary: https://github.com/shetabit/multipay/blob/68b9fe0f208ec6e525d13c98ed9dba278c3596f6/src/Drivers/Behpardakht/Behpardakht.php] [secondary: https://github.com/shetabit/multipay/blob/68b9fe0f208ec6e525d13c98ed9dba278c3596f6/config/payment.php] |
| Integer representation | The payment amount and refund amounts use SOAP `long`. Use integer rials and preserve 64-bit identifiers across JavaScript and XML. [src: https://www.scribd.com/document/1001735011/Mellat-PGW-Tech-Doc-Ver-1-39-Fa] |
| Minimum and maximum | not documented (searched: v1.39 request tables and response table, v1.1 payment table, multipay driver). Code `25` signals an invalid amount. The sample amount `1` is an example, with terminal acceptance unconfirmed. [src: https://www.scribd.com/document/1001735011/Mellat-PGW-Tech-Doc-Ver-1-39-Fa] [src: https://manuals.plus/m/3872a83d748b07ed1f5d17e5ba4cbcae72d862bbf7cc6801e2596d5a0c6e9d09.pdf#page=8] [secondary: https://github.com/shetabit/multipay/blob/68b9fe0f208ec6e525d13c98ed9dba278c3596f6/src/Drivers/Behpardakht/Behpardakht.php] |
| Fees | Merchant surcharge permission, fee limits and provider rounding: not documented (searched: v1.39 request tables and v1.1 payment table). The standard request sends one `amount` field. [src: https://www.scribd.com/document/1001735011/Mellat-PGW-Tech-Doc-Ver-1-39-Fa] [src: https://manuals.plus/m/3872a83d748b07ed1f5d17e5ba4cbcae72d862bbf7cc6801e2596d5a0c6e9d09.pdf#page=8] |
| Amount confirmation | Verify, settle and sale inquiry return a status string only. Callback `FinalAmount` is the net debit for online discounts. The frozen request amount can serve as the expected amount for a token-bound ordinary sale, subject to provider confirmation of the terminal's amount rules. An independently verified net debit is not documented (searched: v1.39 §§2.3–2.4 and v1.1 verification and inquiry). [src: https://www.scribd.com/document/1001735011/Mellat-PGW-Tech-Doc-Ver-1-39-Fa] [src: https://manuals.plus/m/3872a83d748b07ed1f5d17e5ba4cbcae72d862bbf7cc6801e2596d5a0c6e9d09.pdf#page=8] |

## 6. Operations

**Shared SOAP transport.** Each `bp*` call below is a SOAP/XML POST to `https://bpm.shaparak.ir/pgwchannel/services/pgw`. Build the envelope from the production WSDL at `https://bpm.shaparak.ir/pgwchannel/services/pgw?wsdl`. The live WSDL could not be retrieved during research. The third-party WooCommerce plugin uses namespace `http://interfaces.core.sw.bps.com/`. [secondary: https://github.com/common-repository/mellat-woocommerce/blob/main/class-wc-gateway-bankmellat.php] Exact binding, SOAPAction and MIME header: not documented (searched: live WSDL and both manuals). Multipay uses a WSDL-backed SOAP client and reads the returned scalar through the client's `return` property. The examples below show named SOAP arguments and the returned scalar. [src: https://manuals.plus/m/3872a83d748b07ed1f5d17e5ba4cbcae72d862bbf7cc6801e2596d5a0c6e9d09.pdf#page=8] [src: https://bpm.shaparak.ir/pgwchannel/services/pgw?wsdl] [secondary: https://github.com/shetabit/multipay/blob/68b9fe0f208ec6e525d13c98ed9dba278c3596f6/src/Drivers/Behpardakht/Behpardakht.php]

**Shared sale-confirmation input.** Use this request table for verify, settle, combined verify/settle, inquiry and reversal. [src: https://www.scribd.com/document/1001735011/Mellat-PGW-Tech-Doc-Ver-1-39-Fa] §§2.3, tables 2–5 and 12

| Field | Type | Required | Constraints and meaning |
| --- | --- | --- | --- |
| `terminalId`, `userName`, `userPassword` | long, string, string | Yes | Terminal credentials from §3. [src: https://www.scribd.com/document/1001735011/Mellat-PGW-Tech-Doc-Ver-1-39-Fa] |
| `orderId` | long | Yes | ID for the operation. Can equal `saleOrderId` on these five calls. [src: https://www.scribd.com/document/1001735011/Mellat-PGW-Tech-Doc-Ver-1-39-Fa] |
| `saleOrderId` | long | Yes | Original pay `orderId` matched against callback `SaleOrderId`. [src: https://www.scribd.com/document/1001735011/Mellat-PGW-Tech-Doc-Ver-1-39-Fa] |
| `saleReferenceId` | long | Yes | Bank sale reference received as callback `SaleReferenceId`. [src: https://www.scribd.com/document/1001735011/Mellat-PGW-Tech-Doc-Ver-1-39-Fa] |

**Shared response formats.** Each operation lists the applicable format and an example. The exact SOAP fault and HTTP error contract is not documented (searched: v1.39 §§2.2–2.5, v1.1 §§2.2–2.6 and live WSDL). [src: https://www.scribd.com/document/1001735011/Mellat-PGW-Tech-Doc-Ver-1-39-Fa] [src: https://manuals.plus/m/3872a83d748b07ed1f5d17e5ba4cbcae72d862bbf7cc6801e2596d5a0c6e9d09.pdf#page=8] [src: https://bpm.shaparak.ir/pgwchannel/services/pgw?wsdl]

| Format | Field | Type | Success and error |
| --- | --- | --- | --- |
| Payment request | `ResCode`, `RefId` | Two comma-separated parts of one SOAP string | Code `0` with a case-sensitive token. Nonzero first part means request error. Require a nonempty token on success. [src: https://www.scribd.com/document/1001735011/Mellat-PGW-Tech-Doc-Ver-1-39-Fa] [secondary: https://github.com/shetabit/multipay/blob/68b9fe0f208ec6e525d13c98ed9dba278c3596f6/src/Drivers/Behpardakht/Behpardakht.php] |
| Sale confirmation | Response code | SOAP string | `"0"` is operation success; other codes in §8 include prior success, pending and failure. [src: https://www.scribd.com/document/1001735011/Mellat-PGW-Tech-Doc-Ver-1-39-Fa] |
| Refund | `ResCode`, tracking number | Two comma-separated parts of one SOAP string | Code `0` with a tracking number means accepted. For nonzero codes the tracking number is unspecified. Confirm final state independently. [src: https://www.scribd.com/document/1001735011/Mellat-PGW-Tech-Doc-Ver-1-39-Fa] |

### bpPayRequest

SOAP POST and payment-request response above. Use the merchant's persisted attempt to generate the unique `orderId`. Reusing a purchase ID results in a duplicate request error; the documented error is `41`. On an ambiguous response, token lookup using only the purchase ID is not documented (searched: v1.39 §§2.3–2.5 and v1.1 inquiry). Request deadline and `RefId` lifetime: not documented (searched: v1.39 pay and redirect, v1.1 §2.4). [src: https://www.scribd.com/document/1001735011/Mellat-PGW-Tech-Doc-Ver-1-39-Fa] [src: https://manuals.plus/m/3872a83d748b07ed1f5d17e5ba4cbcae72d862bbf7cc6801e2596d5a0c6e9d09.pdf#page=8]

| Field | Type | Required | Constraints and meaning |
| --- | --- | --- | --- |
| `terminalId`, `userName`, `userPassword` | long, string, string | Yes | §3 credentials. [src: https://www.scribd.com/document/1001735011/Mellat-PGW-Tech-Doc-Ver-1-39-Fa] |
| `orderId` | long | Yes | Unique purchase ID. [src: https://www.scribd.com/document/1001735011/Mellat-PGW-Tech-Doc-Ver-1-39-Fa] |
| `amount` | long | Yes | Purchase amount in integer rials. [src: https://www.scribd.com/document/1001735011/Mellat-PGW-Tech-Doc-Ver-1-39-Fa] [secondary: https://github.com/shetabit/multipay/blob/68b9fe0f208ec6e525d13c98ed9dba278c3596f6/src/Drivers/Behpardakht/Behpardakht.php] |
| `localDate` | string | Yes | `YYYYMMDD`; example `20091008`. Required timezone: not documented (searched: v1.39 and v1.1 input tables). [src: https://www.scribd.com/document/1001735011/Mellat-PGW-Tech-Doc-Ver-1-39-Fa] [src: https://manuals.plus/m/3872a83d748b07ed1f5d17e5ba4cbcae72d862bbf7cc6801e2596d5a0c6e9d09.pdf#page=8] |
| `localTime` | string | Yes | `HHMMSS`; example `102003`. [src: https://www.scribd.com/document/1001735011/Mellat-PGW-Tech-Doc-Ver-1-39-Fa] |
| `additionalData` | string | Listed without optional marker | Merchant text up to 1,000 characters for ordinary pay. Special purchase formats use this slot. Whether omission differs from an empty string is not documented (searched: v1.39 pay input and v1.1 payment input). [src: https://www.scribd.com/document/1001735011/Mellat-PGW-Tech-Doc-Ver-1-39-Fa] [src: https://manuals.plus/m/3872a83d748b07ed1f5d17e5ba4cbcae72d862bbf7cc6801e2596d5a0c6e9d09.pdf#page=8] |
| `callBackUrl` | string | Yes | Browser callback URL under the registered merchant domain. [src: https://www.scribd.com/document/1001735011/Mellat-PGW-Tech-Doc-Ver-1-39-Fa] |
| `payerId` | string | Listed without optional marker | Payer identifier. Use `"0"` in test. Production payer-ID validation on enabled accounts follows the account's algorithm, which is not documented (searched: v1.39 pay notes). Multipay defaults the value to zero. [src: https://www.scribd.com/document/1001735011/Mellat-PGW-Tech-Doc-Ver-1-39-Fa] [secondary: https://github.com/shetabit/multipay/blob/68b9fe0f208ec6e525d13c98ed9dba278c3596f6/src/Drivers/Behpardakht/Behpardakht.php] |
| `mobileNo` | string | No | Cardholder mobile; example format `98912…`. [src: https://www.scribd.com/document/1001735011/Mellat-PGW-Tech-Doc-Ver-1-39-Fa] |
| `encPan` | string | No | Encrypted PAN input. Prose also uses `encPAN` and says one or more encrypted PANs can be supplied. Which casing and list delimiter the live SOAP binding accepts is not documented (searched: v1.39 table 1 and notes, live WSDL). [src: https://www.scribd.com/document/1001735011/Mellat-PGW-Tech-Doc-Ver-1-39-Fa] [src: https://bpm.shaparak.ir/pgwchannel/services/pgw?wsdl] |
| `panHiddenMode` | string | No | `0` shows the full fixed PAN read-only and `1` shows the last four digits read-only, as described in the display notes. [src: https://www.scribd.com/document/1001735011/Mellat-PGW-Tech-Doc-Ver-1-39-Fa] |
| `cartItem` | string | No | Text shown on the hosted payment page. [src: https://www.scribd.com/document/1001735011/Mellat-PGW-Tech-Doc-Ver-1-39-Fa] |
| `enc` | string | Conditional | Encrypted national ID for identity matching. Required for brokers under MANA (otherwise `20`). Optional strong identity checks require a mobile number belonging to the cardholder. [src: https://www.scribd.com/document/1001735011/Mellat-PGW-Tech-Doc-Ver-1-39-Fa] |

For the specialized Iranian-goods credit path, the guide describes the `Additional_Data` payload as prefix `999000050`, a four-digit zero-padded total quantity, literal `0000000`, then up to 13 distinct product records. Each record concatenates zero-padded two-digit quantity, 13-digit product code and ten-digit line amount. Quantity and amount totals must match the declared quantity and SOAP `amount`. The SOAP argument table names the slot `additionalData`. The raw SOAP binding for this mode is not documented (searched: v1.39 special purchase notes and live WSDL). [src: https://www.scribd.com/document/1001735011/Mellat-PGW-Tech-Doc-Ver-1-39-Fa] [src: https://bpm.shaparak.ir/pgwchannel/services/pgw?wsdl]

Example `bpPayRequest(terminalId=1234, userName="example", userPassword="example", orderId=10, amount=150000, localDate="20091008", localTime="102003", additionalData="", callBackUrl="https://merchant.example/payment/callback/attempt", payerId="0")` → `"0, AF82041a2Bf6989c7fF9"`; example denial `"25"`. Credentials and URL are placeholders. Keep the token's case when parsing the comma-separated response. [src: https://www.scribd.com/document/1001735011/Mellat-PGW-Tech-Doc-Ver-1-39-Fa] [secondary: https://github.com/shetabit/multipay/blob/68b9fe0f208ec6e525d13c98ed9dba278c3596f6/src/Drivers/Behpardakht/Behpardakht.php]

### bpChargePayRequest

Same SOAP POST, pay input table, response format and unique purchase ID rule as `bpPayRequest`. For mobile recharge sent to Shaparak as bill payment, `additionalData` carries a comma-separated type and charge data. Type `1` takes the mobile number for direct top-up. Type `2` takes operator code and voucher serial. Operator codes are `1` Irancell, `2` Hamrah Aval, `6` Rightel and `7` Shatel. Example using the above pay arguments with a fresh `orderId` and `additionalData="1,989120000000"` → `"0, AF82041a2Bf6989c7fF9"`; e.g. `"25"` for invalid amount. Separate recharge token lifetime or creation deadline: not documented (searched: v1.39 pay/recharge and redirect notes). [src: https://www.scribd.com/document/1001735011/Mellat-PGW-Tech-Doc-Ver-1-39-Fa]

### bpDynamicPayRequest

Same SOAP transport, purchase table and payment-request response as `bpPayRequest`, plus `subServiceId` (`long`, required, provider-defined deposit account identifier). A successful token goes through the same browser and sale-confirmation flow. A repeated purchase ID errors. Example using pay arguments with a fresh `orderId` and `subServiceId=5588` → `"0, AF82041a2Bf6989c7fF9"`; e.g. `"41"` for reuse. Separate deadline or token lifetime: not documented (searched: v1.39 dynamic payment §2.3). [src: https://www.scribd.com/document/1001735011/Mellat-PGW-Tech-Doc-Ver-1-39-Fa]

### bpCumulativeDynamicPayRequest

Same SOAP transport and payment-request response as `bpPayRequest`. Input is the pay table with `payerId` omitted at the top level and `additionalData` replaced by a required string of up to 10 semicolon-separated `subServiceId,amount,payerId` triples. Set `amount` to their total. A repeated purchase ID errors. Example pay arguments with a fresh `orderId`, `amount=152000` and `additionalData="88,140000,108;74,12000,"` → `"0, AF82041a2Bf6989c7fF9"`; e.g. `"41"` for reuse. In this example the final tuple has an empty payer ID, as in the provider's table. Separate deadline or token lifetime: not documented (searched: v1.39 cumulative payment §2.3). [src: https://www.scribd.com/document/1001735011/Mellat-PGW-Tech-Doc-Ver-1-39-Fa]

### Hosted payment redirect

Browser `POST https://bpm.shaparak.ir/pgwchannel/startpay.mellat` as `application/x-www-form-urlencoded` from the registered merchant site. The manuals and multipay use an HTML POST form. The required `Referer` must match the merchant's pre-registered domain or subdomain. [src: https://www.scribd.com/document/1001735011/Mellat-PGW-Tech-Doc-Ver-1-39-Fa] [src: https://manuals.plus/m/3872a83d748b07ed1f5d17e5ba4cbcae72d862bbf7cc6801e2596d5a0c6e9d09.pdf#page=8] [secondary: https://github.com/shetabit/multipay/blob/68b9fe0f208ec6e525d13c98ed9dba278c3596f6/src/Drivers/Behpardakht/Behpardakht.php] [secondary: https://github.com/shetabit/multipay/blob/68b9fe0f208ec6e525d13c98ed9dba278c3596f6/config/payment.php]

| Request field | Type | Required | Constraints and meaning |
| --- | --- | --- | --- |
| `RefId` | string | Yes | Exact case-sensitive value from successful pay. [src: https://www.scribd.com/document/1001735011/Mellat-PGW-Tech-Doc-Ver-1-39-Fa] |
| `Referer` | HTTP header | Yes | Merchant's registered host. Ensure the browser's referrer policy sends the origin. [src: https://www.scribd.com/document/1001735011/Mellat-PGW-Tech-Doc-Ver-1-39-Fa] |
| `MobileNo` | string | No | Documented as a 12-digit unique customer profile identifier, e.g. mobile, used for saved cards. The form example uses capital `M` and `N`. [src: https://www.scribd.com/document/1001735011/Mellat-PGW-Tech-Doc-Ver-1-39-Fa] [secondary: https://github.com/shetabit/multipay/blob/68b9fe0f208ec6e525d13c98ed9dba278c3596f6/src/Drivers/Behpardakht/Behpardakht.php] |
| `EncPan`, `HiddenMode` | string, string | No | Encrypted card data and read-only display mode. Form uses these spellings. [src: https://www.scribd.com/document/1001735011/Mellat-PGW-Tech-Doc-Ver-1-39-Fa] |
| `merchantName`, `merchantAddress`, `CartItem` | string | No | Merchant and purchase text displayed at checkout. [src: https://www.scribd.com/document/1001735011/Mellat-PGW-Tech-Doc-Ver-1-39-Fa] |
| `GamBonds` | string | Conditional | Set to `"1"` for GAM bond purchase. [src: https://www.scribd.com/document/1001735011/Mellat-PGW-Tech-Doc-Ver-1-39-Fa] |
| `SettleTime` | string | No | Any populated string selects the six-hour automatic settlement timing. The default is three hours for eligible successful sales lacking settle/reverse requests. [src: https://www.scribd.com/document/1001735011/Mellat-PGW-Tech-Doc-Ver-1-39-Fa] |

| Response | Shape | Meaning |
| --- | --- | --- |
| Checkout | Hosted page | The customer enters payment details. The gateway later POSTs the result to the merchant callback. [src: https://www.scribd.com/document/1001735011/Mellat-PGW-Tech-Doc-Ver-1-39-Fa] [src: https://manuals.plus/m/3872a83d748b07ed1f5d17e5ba4cbcae72d862bbf7cc6801e2596d5a0c6e9d09.pdf#page=8] |
| Handoff rejected | Browser-visible error | The provider checks the registered `Referer`. Exact HTTP status and body are not documented (searched: v1.39 redirect subsection and v1.1 pay). [src: https://www.scribd.com/document/1001735011/Mellat-PGW-Tech-Doc-Ver-1-39-Fa] [src: https://manuals.plus/m/3872a83d748b07ed1f5d17e5ba4cbcae72d862bbf7cc6801e2596d5a0c6e9d09.pdf#page=8] |

Example form body `RefId=AF82041a2Bf6989c7fF9` → hosted checkout. Duplicate form submissions and token expiry: not documented (searched: v1.39 redirect subsection and v1.1 pay). [src: https://www.scribd.com/document/1001735011/Mellat-PGW-Tech-Doc-Ver-1-39-Fa] [src: https://manuals.plus/m/3872a83d748b07ed1f5d17e5ba4cbcae72d862bbf7cc6801e2596d5a0c6e9d09.pdf#page=8]

### Merchant callback

Browser `POST` to the exact merchant `callBackUrl`, e.g. `https://merchant.example/payment/callback/attempt`, with browser form fields. See §7 for the input field table. The precise content-type header and gateway expectations for the merchant response are not documented (searched: v1.39 §§2.3–2.4, v1.1 §2.5). [src: https://www.scribd.com/document/1001735011/Mellat-PGW-Tech-Doc-Ver-1-39-Fa] [src: https://manuals.plus/m/3872a83d748b07ed1f5d17e5ba4cbcae72d862bbf7cc6801e2596d5a0c6e9d09.pdf#page=8]

| Merchant result | Example | Contract |
| --- | --- | --- |
| Accept callback for processing | HTTP `303` to a merchant result URL after adapter processing | Payment engine design choice. Gateway callback status `0` indicates success at the payment page. The adapter verifies independently. [src: https://www.scribd.com/document/1001735011/Mellat-PGW-Tech-Doc-Ver-1-39-Fa] |
| Reject callback | Reject mismatched `RefId` or `SaleOrderId` | Provider instructs merchants to treat the callback as invalid and skip verification when identifiers do not match. [src: https://www.scribd.com/document/1001735011/Mellat-PGW-Tech-Doc-Ver-1-39-Fa] |

Example form body `RefId=AF82041a2Bf6989c7fF9&ResCode=0&SaleOrderId=10&SaleReferenceId=127926981246`. Provider retry schedule and callback delivery guarantees: not documented (searched: both callback sections). The merchant can handle duplicate POSTs idempotently per attempt. Verification still has a 20-minute successful-sale window. [src: https://www.scribd.com/document/1001735011/Mellat-PGW-Tech-Doc-Ver-1-39-Fa] [src: https://manuals.plus/m/3872a83d748b07ed1f5d17e5ba4cbcae72d862bbf7cc6801e2596d5a0c6e9d09.pdf#page=8]

### bpVerifyRequest

SOAP POST with shared sale-confirmation input and response. Example `bpVerifyRequest(terminalId=1234, userName="example", userPassword="example", orderId=11, saleOrderId=10, saleReferenceId=127926981246)` → `"0"`; repeat after successful verification can give `"43"`; `"48"` means reversed. Treat `0` and `43` as confirmed verification, then settle. Send within 20 minutes of a successful sale or the gateway sends an automatic reversal. English v1.1 states 15 minutes. Follow v1.39 because its revision history records the increase to 20 minutes in revision 1.00. [src: https://www.scribd.com/document/1001735011/Mellat-PGW-Tech-Doc-Ver-1-39-Fa] [src: https://manuals.plus/m/3872a83d748b07ed1f5d17e5ba4cbcae72d862bbf7cc6801e2596d5a0c6e9d09.pdf#page=8]

### bpSettleRequest

SOAP POST with shared sale-confirmation input and response. Example using the verification arguments with `orderId=12` → `"0"`; `"45"` means settlement already succeeded, `"61"` is a settlement error. Settlement triggers merchant credit on the contractual schedule. The redirect notes also describe automatic settlement after 180 minutes, or 360 minutes with `SettleTime`. Explicit settle rejection deadline: not documented (searched: v1.39 settle and redirect, v1.1 settle). Explicit settlement is the adapter's success gate. [src: https://www.scribd.com/document/1001735011/Mellat-PGW-Tech-Doc-Ver-1-39-Fa] [src: https://manuals.plus/m/3872a83d748b07ed1f5d17e5ba4cbcae72d862bbf7cc6801e2596d5a0c6e9d09.pdf#page=8]

### bpVerifySettleRequest

SOAP POST with shared sale-confirmation input and response. Example using the verification arguments with `orderId=10` → `"0"`; `"45"` means already settled, `"43"` means previously verified and requires confirmation of settlement, and `"48"` means reversed. Submit within the same 20-minute successful-sale window. The guide describes repeat calls leading to success or prior verification, settlement or reversal results. [src: https://www.scribd.com/document/1001735011/Mellat-PGW-Tech-Doc-Ver-1-39-Fa]

### bpInquiryRequest

SOAP POST with shared sale-confirmation input and response. This queries the status of a verification after an uncertain result and can be called at any time according to the guide. It is read-only and repeats can observe a changed transaction status. Example using the verification arguments with `orderId=13` → `"0"` or e.g. `"44"` when verification was not found. Use an inquiry success to reconcile verification, then establish settlement. The required `saleReferenceId` comes from the callback. Token-only lookup and status retention length: not documented (searched: v1.39 inquiry and v1.1 inquiry). [src: https://www.scribd.com/document/1001735011/Mellat-PGW-Tech-Doc-Ver-1-39-Fa] [src: https://manuals.plus/m/3872a83d748b07ed1f5d17e5ba4cbcae72d862bbf7cc6801e2596d5a0c6e9d09.pdf#page=8]

### bpReversalRequest

SOAP POST with shared sale-confirmation input and response. Use after attempting verification if inquiry cannot resolve the payment and the merchant will withhold fulfillment. The guide states a maximum of three hours after verify to request reversal and says funds may be returned by end of day if settlement was not requested. Example using verification arguments with `orderId=14` → `"0"`; `"48"` means already reversed. Prefer v1.39 for the window. English v1.1 instead states two hours from payment, for unsettled transactions. When `SettleTime` is provided, extension of the reversal window is not documented (searched: v1.39 redirect and reversal). [src: https://www.scribd.com/document/1001735011/Mellat-PGW-Tech-Doc-Ver-1-39-Fa] [src: https://manuals.plus/m/3872a83d748b07ed1f5d17e5ba4cbcae72d862bbf7cc6801e2596d5a0c6e9d09.pdf#page=8]

### bpRefundRequest

SOAP POST and refund response above. A settled IPG or POS sale is eligible; for IPG the guide specifies that settlement was requested. Refunds can be full or partial. Multiple distinct refunds may share the sale reference if their total stays within the purchase amount. [src: https://www.scribd.com/document/1001735011/Mellat-PGW-Tech-Doc-Ver-1-39-Fa]

| Field | Type | Required | Constraints and meaning |
| --- | --- | --- | --- |
| `terminalId`, `userName`, `userPassword` | long, string, string | Yes | §3 credentials. [src: https://www.scribd.com/document/1001735011/Mellat-PGW-Tech-Doc-Ver-1-39-Fa] |
| `orderId` | long | Yes | Unique refund request ID. [src: https://www.scribd.com/document/1001735011/Mellat-PGW-Tech-Doc-Ver-1-39-Fa] |
| `saleOrderId`, `saleReferenceId` | long, long | Yes | Original purchase order and bank sale reference. [src: https://www.scribd.com/document/1001735011/Mellat-PGW-Tech-Doc-Ver-1-39-Fa] |
| `refundAmount` | long | Yes | Amount to return; aggregate at most the original purchase amount. [src: https://www.scribd.com/document/1001735011/Mellat-PGW-Tech-Doc-Ver-1-39-Fa] |

Example `bpRefundRequest(terminalId=1234, userName="example", userPassword="example", orderId=16, saleOrderId=10, saleReferenceId=127926981246, refundAmount=500)` → `"0, 183800538958"`; `"19"` is the aggregate cap error. Code `0` accepts the request and tracking number for inquiry. After timeout or nonzero, inquire and reissue only after confirming failure. While outcome is unknown or pending, the provider forbids duplicate submission. Refund age limit, time to card credit and duplicate-specific reply: not documented (searched: v1.39 refund subsections and code table). [src: https://www.scribd.com/document/1001735011/Mellat-PGW-Tech-Doc-Ver-1-39-Fa]

### bpRefundRequestV2

SOAP POST, base refund request and response above. Adds optional string `destinationPAN` (destination card number) and optional string `mobileNo` (owner's mobile). Supply both to change destination. The provider checks that the original PAN, alternate PAN and mobile belong to one person. Omitting both returns to the original card. The table uses `destinationPAN`/`mobileNo`; surrounding prose uses `DestinationPAN`/`MobileNo`. Confirm casing against the terminal's WSDL. Example using base refund inputs with a unique `orderId`, `destinationPAN="<alternate PAN>"` and `mobileNo="<owner mobile>"` → `"0, 183800538958"`; e.g. `"19"` over the cap. Same inquiry-first retry and pending rule. Refund deadline: not documented (searched: v1.39 V2 subsection). [src: https://www.scribd.com/document/1001735011/Mellat-PGW-Tech-Doc-Ver-1-39-Fa] [src: https://bpm.shaparak.ir/pgwchannel/services/pgw?wsdl]

### bpRefundToPANRequest

SOAP POST and refund response above. Funds a specified amount from merchant credit, using an explicit PAN or the card linked to a sale reference. [src: https://www.scribd.com/document/1001735011/Mellat-PGW-Tech-Doc-Ver-1-39-Fa]

| Field | Type | Required | Constraints and meaning |
| --- | --- | --- | --- |
| `terminalId`, `User`, `Password` | long, string, string | Yes | Same terminal credentials with the operation's documented casing. [src: https://www.scribd.com/document/1001735011/Mellat-PGW-Tech-Doc-Ver-1-39-Fa] |
| `PAN` | long | Exactly one of these two | Destination PAN. [src: https://www.scribd.com/document/1001735011/Mellat-PGW-Tech-Doc-Ver-1-39-Fa] |
| `SaleReferenceId` | long | Exactly one of these two | Resolve the destination PAN from a sale. [src: https://www.scribd.com/document/1001735011/Mellat-PGW-Tech-Doc-Ver-1-39-Fa] |
| `Amount` | long | Yes | Refund amount from merchant credit. [src: https://www.scribd.com/document/1001735011/Mellat-PGW-Tech-Doc-Ver-1-39-Fa] |
| `orderId` | long | Yes | Unique refund request ID. [src: https://www.scribd.com/document/1001735011/Mellat-PGW-Tech-Doc-Ver-1-39-Fa] |
| `mobileNo` | string | No | Cardholder mobile for matching ownership. [src: https://www.scribd.com/document/1001735011/Mellat-PGW-Tech-Doc-Ver-1-39-Fa] |

Example `bpRefundToPANRequest(terminalId=1234, User="example", Password="example", SaleReferenceId=127926981246, Amount=50000, orderId=17)` → `"0, 183800538958"`; `"12"` can indicate insufficient merchant credit on refund. The provider requires a unique operation ID. The guide's revision history describes this method as having no original-transaction amount cap. The guide puts refund final-status inquiry in a companion contract. Duplicate outcome and refund deadline: not documented (searched: v1.39 refund-to-PAN subsection and code table). [src: https://www.scribd.com/document/1001735011/Mellat-PGW-Tech-Doc-Ver-1-39-Fa]

### Refund status inquiry

The guide instructs the merchant to use companion refund-inquiry web services for final status, after ambiguous submission and when awaiting completion. Method, full URL, content type, request fields, response schema, examples, repeat semantics and polling deadlines: not documented (searched: v1.39 refund sections, live WSDL, provider website and public searches for the companion refund-inquiry document). The formats above provide a refund tracking number. Treat provider-described `pending` as an instruction to wait without submitting another refund. [src: https://www.scribd.com/document/1001735011/Mellat-PGW-Tech-Doc-Ver-1-39-Fa] [src: https://bpm.shaparak.ir/pgwchannel/services/pgw?wsdl]

Separate sale cancel and update operations: not documented (searched: v1.39 §§1.2 and 2.2–2.5). The guide describes unsettled-payment reversal and post-settlement refunds. Its revision history records removal of standalone `bpPOSRefundRequest` in 1.24. `bpGetSuccessfulSales` appears in the historical changelog, with no operative contract in the v1.39 contents or methods section. [src: https://www.scribd.com/document/1001735011/Mellat-PGW-Tech-Doc-Ver-1-39-Fa]

## 7. Callback

The hosted page sends a browser POST to the merchant's `callBackUrl`. The table lists every field in current §2.4 plus a legacy field. The failure-case presence and nullability matrix is not documented (searched: v1.39 §2.4 and v1.1 §2.5). [src: https://www.scribd.com/document/1001735011/Mellat-PGW-Tech-Doc-Ver-1-39-Fa] [src: https://manuals.plus/m/3872a83d748b07ed1f5d17e5ba4cbcae72d862bbf7cc6801e2596d5a0c6e9d09.pdf#page=8]

| Form field | Type | Meaning and trust |
| --- | --- | --- |
| `RefId` | string | Case-sensitive initiation token. Must match the stored pay response for this attempt. [src: https://www.scribd.com/document/1001735011/Mellat-PGW-Tech-Doc-Ver-1-39-Fa] |
| `ResCode` | string | Browser result hint. `0` means the hosted payment succeeded, `17` means user cancellation, and other values refer to §8. Require server-side confirmation before recording a successful payment. [src: https://www.scribd.com/document/1001735011/Mellat-PGW-Tech-Doc-Ver-1-39-Fa] |
| `SaleOrderId` | long as form text | Original merchant pay `orderId`. Match it against the attempt before verification. [src: https://www.scribd.com/document/1001735011/Mellat-PGW-Tech-Doc-Ver-1-39-Fa] |
| `SaleReferenceId` | long as form text | Bank's sale reference. Supply it to SOAP under `saleReferenceId`. Accept it as a confirmed reference only after matching the attempt and obtaining successful server confirmation. [src: https://www.scribd.com/document/1001735011/Mellat-PGW-Tech-Doc-Ver-1-39-Fa] |
| `CardHolderPan` | string | Masked PAN showing the first six and last four digits. [src: https://www.scribd.com/document/1001735011/Mellat-PGW-Tech-Doc-Ver-1-39-Fa] |
| `CreditCardSaleResponseDetail` | string | Iranian-goods credit transaction detail: 25-character issuer text, then the remaining item-result length and one result per item. The guide says the length is two zero-padded digits but shows both `0002` and `02`. Treat exact parsing as not documented (searched: v1.39 §2.4, table and example). [src: https://www.scribd.com/document/1001735011/Mellat-PGW-Tech-Doc-Ver-1-39-Fa] |
| `FinalAmount` | long as form text | Net amount debited when online discounts apply. This arrives through the browser and the SOAP status responses do not attest it. [src: https://www.scribd.com/document/1001735011/Mellat-PGW-Tech-Doc-Ver-1-39-Fa] |
| `CardHolderInfo` | string | v1.1 describes a one-way transformed PAN, multipay reads it and the older dedicated cumulative guide shows a masked PAN under this field name. v1.39 §2.4 lists `CardHolderPan`; use that for current parsing and treat `CardHolderInfo` as legacy, optional opaque data. [src: https://manuals.plus/m/3872a83d748b07ed1f5d17e5ba4cbcae72d862bbf7cc6801e2596d5a0c6e9d09.pdf#page=8] [src: https://www.scribd.com/document/926986082/Mellat-PGW-Cumulative-Dynamic-Pay-User-Manual-Ver-1-4docx] [secondary: https://github.com/shetabit/multipay/blob/68b9fe0f208ec6e525d13c98ed9dba278c3596f6/src/Drivers/Behpardakht/Behpardakht.php] [src: https://www.scribd.com/document/1001735011/Mellat-PGW-Tech-Doc-Ver-1-39-Fa] |

The v1.39 security check requires matching both `RefId` and `SaleOrderId` before verify. V1.39 recommends replaying SOAP verify on ambiguous SOAP results until they resolve, and describes inquiry when the result is unknown. Its verification notes also call for retrying after nonzero `ResCode` without clearly identifying whether this means the callback result or SOAP verification result. Multipay throws at any nonzero callback code. For the adapter, assign `17` a cancellation hint, retain other nonzero results as hints, and reconcile uncertain cases with matched identifiers. A dedicated callback signature is not documented (searched: v1.39 §2.4 and v1.1 §2.5). [src: https://www.scribd.com/document/1001735011/Mellat-PGW-Tech-Doc-Ver-1-39-Fa] [src: https://manuals.plus/m/3872a83d748b07ed1f5d17e5ba4cbcae72d862bbf7cc6801e2596d5a0c6e9d09.pdf#page=8] [secondary: https://github.com/shetabit/multipay/blob/68b9fe0f208ec6e525d13c98ed9dba278c3596f6/src/Drivers/Behpardakht/Behpardakht.php]

## 8. Status and error codes

V1.39 §2.5 table 11 is the current code list. The Persian column gives concise renderings of the provider messages. Outcomes are adapter mappings inferred from the operation and provider meaning. `retryable` means reconcile ambiguous state before retrying a mutation. `paid` requires confirmed settlement for the same purchase. [src: https://www.scribd.com/document/1001735011/Mellat-PGW-Tech-Doc-Ver-1-39-Fa]

| Code | Meaning in English | Persian message | Adapter outcome | Source |
| --- | --- | --- | --- | --- |
| `0` | Operation succeeded | عملیات با موفقیت انجام شد | `paid` on settle or combined success; `pending` for pay token, callback, verify, inquiry or refund acceptance; `cancelled` on successful reversal | [src: https://www.scribd.com/document/1001735011/Mellat-PGW-Tech-Doc-Ver-1-39-Fa] |
| `11` | Invalid card number | شماره کارت واردشده معتبر نیست | `failed` | [src: https://www.scribd.com/document/1001735011/Mellat-PGW-Tech-Doc-Ver-1-39-Fa] |
| `12` | Insufficient balance, or insufficient merchant credit on a refund | موجودی کارت یا اعتبار پذیرنده برای استرداد کافی نیست | `failed` | [src: https://www.scribd.com/document/1001735011/Mellat-PGW-Tech-Doc-Ver-1-39-Fa] |
| `13` | Incorrect PIN | رمز واردشده اشتباه است | `failed` | [src: https://www.scribd.com/document/1001735011/Mellat-PGW-Tech-Doc-Ver-1-39-Fa] |
| `14` | PIN retry limit exceeded | تعداد تلاش‌های ورود رمز از سقف مجاز گذشته است | `failed` | [src: https://www.scribd.com/document/1001735011/Mellat-PGW-Tech-Doc-Ver-1-39-Fa] |
| `15` | Invalid card | این کارت معتبر نیست | `failed` | [src: https://www.scribd.com/document/1001735011/Mellat-PGW-Tech-Doc-Ver-1-39-Fa] |
| `16` | Withdrawal count limit exceeded | تعداد برداشت‌ها از سقف مجاز گذشته است | `failed` | [src: https://www.scribd.com/document/1001735011/Mellat-PGW-Tech-Doc-Ver-1-39-Fa] |
| `17` | Customer cancelled | کاربر از ادامه پرداخت انصراف داد | `cancelled` | [src: https://www.scribd.com/document/1001735011/Mellat-PGW-Tech-Doc-Ver-1-39-Fa] |
| `18` | Expired card | اعتبار زمانی کارت به پایان رسیده است | `failed` | [src: https://www.scribd.com/document/1001735011/Mellat-PGW-Tech-Doc-Ver-1-39-Fa] |
| `19` | Withdrawal amount over limit, or total refund requests exceed the purchase amount | مبلغ برداشت یا مجموع استردادها بیشتر از حد مجاز است | `failed` | [src: https://www.scribd.com/document/1001735011/Mellat-PGW-Tech-Doc-Ver-1-39-Fa] |
| `20` | Merchant omitted customer authentication parameters | پذیرنده اطلاعات لازم برای احراز هویت مشتری را نفرستاده است | `failed` | [src: https://www.scribd.com/document/1001735011/Mellat-PGW-Tech-Doc-Ver-1-39-Fa] |
| `21` | Invalid merchant or service disabled for merchant | پذیرنده برای این خدمت فعال نیست | `failed` | [src: https://www.scribd.com/document/1001735011/Mellat-PGW-Tech-Doc-Ver-1-39-Fa] |
| `23` | Security violation | در بررسی امنیتی خطا رخ داد | `failed` | [src: https://www.scribd.com/document/1001735011/Mellat-PGW-Tech-Doc-Ver-1-39-Fa] |
| `24` | Invalid merchant credentials | نام کاربری یا رمز پذیرنده معتبر نیست | `failed` | [src: https://www.scribd.com/document/1001735011/Mellat-PGW-Tech-Doc-Ver-1-39-Fa] |
| `25` | Invalid amount | مبلغ واردشده اعتبار ندارد | `failed` | [src: https://www.scribd.com/document/1001735011/Mellat-PGW-Tech-Doc-Ver-1-39-Fa] |
| `26` | Sending institution unable to forward request | مؤسسه نمی‌تواند درخواست را ارسال کند | `retryable` | [src: https://www.scribd.com/document/1001735011/Mellat-PGW-Tech-Doc-Ver-1-39-Fa] |
| `27` | Device cannot perform transaction | انجام این تراکنش با این دستگاه ممکن نیست | `failed` | [src: https://www.scribd.com/document/1001735011/Mellat-PGW-Tech-Doc-Ver-1-39-Fa] |
| `28` | Device temporarily unable to respond | دستگاه موقتاً پاسخگو نیست | `retryable` | [src: https://www.scribd.com/document/1001735011/Mellat-PGW-Tech-Doc-Ver-1-39-Fa] |
| `29` | Merchant cannot perform transaction | فروشگاه امکان انجام این تراکنش را ندارد | `failed` | [src: https://www.scribd.com/document/1001735011/Mellat-PGW-Tech-Doc-Ver-1-39-Fa] |
| `30` | Previous request in progress | درخواست پیشین هنوز در حال پردازش است | `pending` | [src: https://www.scribd.com/document/1001735011/Mellat-PGW-Tech-Doc-Ver-1-39-Fa] |
| `31` | Invalid response | پاسخ دریافتی معتبر نیست | `retryable` | [src: https://www.scribd.com/document/1001735011/Mellat-PGW-Tech-Doc-Ver-1-39-Fa] |
| `32` | Invalid input format | قالب داده‌های واردشده درست نیست | `failed` | [src: https://www.scribd.com/document/1001735011/Mellat-PGW-Tech-Doc-Ver-1-39-Fa] |
| `33` | Invalid account | حساب واردشده معتبر نیست | `failed` | [src: https://www.scribd.com/document/1001735011/Mellat-PGW-Tech-Doc-Ver-1-39-Fa] |
| `34` | System error | سامانه با خطا روبه‌رو شد | `retryable` | [src: https://www.scribd.com/document/1001735011/Mellat-PGW-Tech-Doc-Ver-1-39-Fa] |
| `35` | Invalid date | تاریخ واردشده معتبر نیست | `failed` | [src: https://www.scribd.com/document/1001735011/Mellat-PGW-Tech-Doc-Ver-1-39-Fa] |
| `36` | Originator, Shaparak or destination signed off | مبدأ، شاپرک یا مقصد از سرویس خارج است | `retryable` | [src: https://www.scribd.com/document/1001735011/Mellat-PGW-Tech-Doc-Ver-1-39-Fa] |
| `37` | PSP or Shaparak signed off | شرکت پرداخت یا شاپرک از سرویس خارج شده است | `retryable` | [src: https://www.scribd.com/document/1001735011/Mellat-PGW-Tech-Doc-Ver-1-39-Fa] |
| `38` | Issuer or acquirer key rotation in progress | کلید صادرکننده یا پذیرنده در حال تغییر است | `retryable` | [src: https://www.scribd.com/document/1001735011/Mellat-PGW-Tech-Doc-Ver-1-39-Fa] |
| `39` | Shaparak did not respond | از شاپرک پاسخی دریافت نشد | `retryable` | [src: https://www.scribd.com/document/1001735011/Mellat-PGW-Tech-Doc-Ver-1-39-Fa] |
| `41` | Duplicate request ID | شناسه درخواست قبلاً استفاده شده است | `failed` | [src: https://www.scribd.com/document/1001735011/Mellat-PGW-Tech-Doc-Ver-1-39-Fa] |
| `42` | Sale missing, or original sale missing or failed on refund | تراکنش خرید اصلی پیدا نشد یا ناموفق بود | `failed` | [src: https://www.scribd.com/document/1001735011/Mellat-PGW-Tech-Doc-Ver-1-39-Fa] |
| `43` | Sale already verified | تأیید خرید قبلاً انجام شده است | `already-verified`; proceed to settlement | [src: https://www.scribd.com/document/1001735011/Mellat-PGW-Tech-Doc-Ver-1-39-Fa] |
| `44` | Verification request missing | درخواست تأیید خرید پیدا نشد | `pending`; verify again if eligible | [src: https://www.scribd.com/document/1001735011/Mellat-PGW-Tech-Doc-Ver-1-39-Fa] |
| `45` | Sale already settled | تسویه خرید پیش‌تر انجام شده است | `paid` | [src: https://www.scribd.com/document/1001735011/Mellat-PGW-Tech-Doc-Ver-1-39-Fa] |
| `46` | Sale not settled | خرید هنوز تسویه نشده است | `pending` | [src: https://www.scribd.com/document/1001735011/Mellat-PGW-Tech-Doc-Ver-1-39-Fa] |
| `47` | Settlement request missing | درخواست تسویه پیدا نشد | `pending` | [src: https://www.scribd.com/document/1001735011/Mellat-PGW-Tech-Doc-Ver-1-39-Fa] |
| `48` | Sale already reversed, automatically or on request | وجه این خرید قبلاً برگشت داده شده است | `cancelled` | [src: https://www.scribd.com/document/1001735011/Mellat-PGW-Tech-Doc-Ver-1-39-Fa] |
| `49` | Refund transaction not found (legacy English v1.1 and cumulative guide) | تراکنش استرداد پیدا نشد | `pending`; reconcile before retry | [src: https://manuals.plus/m/3872a83d748b07ed1f5d17e5ba4cbcae72d862bbf7cc6801e2596d5a0c6e9d09.pdf#page=8] [src: https://www.scribd.com/document/926986082/Mellat-PGW-Cumulative-Dynamic-Pay-User-Manual-Ver-1-4docx] |
| `51` | Duplicate transaction | این تراکنش تکراری است | `pending`; reconcile existing transaction | [src: https://www.scribd.com/document/1001735011/Mellat-PGW-Tech-Doc-Ver-1-39-Fa] |
| `54` | Reference transaction missing | تراکنش مرجع یافت نشد | `failed` | [src: https://www.scribd.com/document/1001735011/Mellat-PGW-Tech-Doc-Ver-1-39-Fa] |
| `55` | Invalid transaction | تراکنش معتبر نیست | `failed` | [src: https://www.scribd.com/document/1001735011/Mellat-PGW-Tech-Doc-Ver-1-39-Fa] |
| `56` | MANA card ownership verification error | در تأیید مالک کارت با مانا خطا رخ داد | `failed` | [src: https://www.scribd.com/document/1001735011/Mellat-PGW-Tech-Doc-Ver-1-39-Fa] |
| `57` | Strong authentication identity lookup error | استعلام هویت دارنده کارت در احراز هویت قوی خطا داشت | `failed` | [src: https://www.scribd.com/document/1001735011/Mellat-PGW-Tech-Doc-Ver-1-39-Fa] |
| `61` | Settlement error | واریز وجه با خطا مواجه شد | `retryable` | [src: https://www.scribd.com/document/1001735011/Mellat-PGW-Tech-Doc-Ver-1-39-Fa] |
| `62` | Callback outside registered merchant domain | نشانی بازگشت خارج از دامنه ثبت‌شده پذیرنده است | `failed` | [src: https://www.scribd.com/document/1001735011/Mellat-PGW-Tech-Doc-Ver-1-39-Fa] |
| `98` | Static password usage limit reached | حد مجاز استفاده از رمز ثابت تمام شده است | `failed` | [src: https://www.scribd.com/document/1001735011/Mellat-PGW-Tech-Doc-Ver-1-39-Fa] |
| `111` | Invalid card issuer | صادرکننده کارت معتبر نیست | `failed` | [src: https://www.scribd.com/document/1001735011/Mellat-PGW-Tech-Doc-Ver-1-39-Fa] |
| `112` | Card issuer switch error | سوئیچ صادرکننده کارت با خطا مواجه شد | `retryable` | [src: https://www.scribd.com/document/1001735011/Mellat-PGW-Tech-Doc-Ver-1-39-Fa] |
| `113` | Destination system did not respond | سامانه مقصد پاسخی نداد | `retryable` | [src: https://www.scribd.com/document/1001735011/Mellat-PGW-Tech-Doc-Ver-1-39-Fa] |
| `114` | Cardholder not authorized for this transaction | دارنده کارت اجازه انجام این تراکنش را ندارد | `failed` | [src: https://www.scribd.com/document/1001735011/Mellat-PGW-Tech-Doc-Ver-1-39-Fa] |
| `115` | Transaction not permitted | انجام این تراکنش برای شما مجاز نیست | `failed` | [src: https://www.scribd.com/document/1001735011/Mellat-PGW-Tech-Doc-Ver-1-39-Fa] |
| `116` | Card issuer unable to respond | صادرکننده کارت نمی‌تواند پاسخ دهد | `retryable` | [src: https://www.scribd.com/document/1001735011/Mellat-PGW-Tech-Doc-Ver-1-39-Fa] |
| `117` | Card issuer temporarily unable to respond | صادرکننده کارت موقتاً پاسخگو نیست | `retryable` | [src: https://www.scribd.com/document/1001735011/Mellat-PGW-Tech-Doc-Ver-1-39-Fa] |
| `211` | Device temporarily unable to perform this transaction | دستگاه فعلاً امکان انجام این تراکنش را ندارد | `retryable` | [src: https://www.scribd.com/document/1001735011/Mellat-PGW-Tech-Doc-Ver-1-39-Fa] |
| `412` | Invalid bill ID | شناسه واردشده قبض اشتباه است | `failed` | [src: https://www.scribd.com/document/1001735011/Mellat-PGW-Tech-Doc-Ver-1-39-Fa] |
| `413` | Invalid payment ID | شناسه واردشده پرداخت اشتباه است | `failed` | [src: https://www.scribd.com/document/1001735011/Mellat-PGW-Tech-Doc-Ver-1-39-Fa] |
| `414` | Invalid bill issuer | سازمان صادرکننده این قبض معتبر نیست | `failed` | [src: https://www.scribd.com/document/1001735011/Mellat-PGW-Tech-Doc-Ver-1-39-Fa] |
| `415` | Session expired | مهلت نشست به پایان رسید | `failed` | [src: https://www.scribd.com/document/1001735011/Mellat-PGW-Tech-Doc-Ver-1-39-Fa] |
| `416` | Error saving data | ثبت داده‌ها با خطا مواجه شد | `retryable` | [src: https://www.scribd.com/document/1001735011/Mellat-PGW-Tech-Doc-Ver-1-39-Fa] |
| `417` | Invalid payer ID | شناسه پرداخت‌کننده معتبر نیست | `failed` | [src: https://www.scribd.com/document/1001735011/Mellat-PGW-Tech-Doc-Ver-1-39-Fa] |
| `418` | Incorrect customer data setup | در تعریف اطلاعات مشتری اشکال وجود دارد | `failed` | [src: https://www.scribd.com/document/1001735011/Mellat-PGW-Tech-Doc-Ver-1-39-Fa] |
| `419` | Data-entry attempt limit exceeded | تعداد تلاش‌های ورود اطلاعات از حد مجاز بیشتر است | `failed` | [src: https://www.scribd.com/document/1001735011/Mellat-PGW-Tech-Doc-Ver-1-39-Fa] |
| `421` | Invalid or unregistered merchant source IP | نشانی آی‌پی سرور پذیرنده ثبت نشده یا نامعتبر است | `failed` | [src: https://www.scribd.com/document/1001735011/Mellat-PGW-Tech-Doc-Ver-1-39-Fa] |
| `995` | Customer ownership of card unverified | مالکیت کارت برای این مشتری تأیید نشد | `failed` | [src: https://www.scribd.com/document/1001735011/Mellat-PGW-Tech-Doc-Ver-1-39-Fa] |
| `997` | Destination system inactive | سامانه مقصد در وضعیت غیرفعال است | `retryable` | [src: https://www.scribd.com/document/1001735011/Mellat-PGW-Tech-Doc-Ver-1-39-Fa] |

The Iranian-goods callback's item codes apply to `CreditCardSaleResponseDetail`. A failing item can fail the entire purchase. Item code `0` is a valid line and supplies no independent payment confirmation. [src: https://www.scribd.com/document/1001735011/Mellat-PGW-Tech-Doc-Ver-1-39-Fa]

| Item code | Meaning in English | Persian message | Adapter outcome | Source |
| --- | --- | --- | --- | --- |
| `0` | Product-line data valid | اطلاعات قلم کالا معتبر است | `pending` until the sale is confirmed | [src: https://www.scribd.com/document/1001735011/Mellat-PGW-Tech-Doc-Ver-1-39-Fa] |
| `1` | Invalid product type code | کد نوع کالا معتبر نیست | `failed` | [src: https://www.scribd.com/document/1001735011/Mellat-PGW-Tech-Doc-Ver-1-39-Fa] |
| `2` | Invalid item amount | مبلغ قلم کالا اشتباه است | `failed` | [src: https://www.scribd.com/document/1001735011/Mellat-PGW-Tech-Doc-Ver-1-39-Fa] |
| `3` | Returned item missing from original purchase | کالای برگشتی در خرید اولیه وجود ندارد | `failed` | [src: https://www.scribd.com/document/1001735011/Mellat-PGW-Tech-Doc-Ver-1-39-Fa] |
| `4` | Return amount differs from original item amount | مبلغ کالای برگشتی با مبلغ خرید آن فرق دارد | `failed` | [src: https://www.scribd.com/document/1001735011/Mellat-PGW-Tech-Doc-Ver-1-39-Fa] |
| `5` | Return quantity exceeds original purchase | تعداد کالای برگشتی بیشتر از تعداد خریداری‌شده است | `failed` | [src: https://www.scribd.com/document/1001735011/Mellat-PGW-Tech-Doc-Ver-1-39-Fa] |

## 9. BNPL specifics

not applicable. The covered interface is the Behpardakht card-payment SOAP IPG. Its Iranian-goods credit purchase path is a specialized card-payment mode with a distinct hosted page. [src: https://www.scribd.com/document/1001735011/Mellat-PGW-Tech-Doc-Ver-1-39-Fa]

## 10. Gotchas

- **POST handoff.** The payment-engine contract returns `{ authority, redirectUrl }`, but this provider requires a form POST, preserving the merchant's registered referrer. Use a merchant-origin handoff page or a POST-capable redirect response. A browser GET to the bare provider URL loses `RefId`. [src: https://www.scribd.com/document/1001735011/Mellat-PGW-Tech-Doc-Ver-1-39-Fa] [src: https://manuals.plus/m/3872a83d748b07ed1f5d17e5ba4cbcae72d862bbf7cc6801e2596d5a0c6e9d09.pdf#page=8] [secondary: https://github.com/shetabit/multipay/blob/68b9fe0f208ec6e525d13c98ed9dba278c3596f6/src/Drivers/Behpardakht/Behpardakht.php] [secondary: https://github.com/common-repository/mellat-woocommerce/blob/main/class-wc-gateway-bankmellat.php]
- **Three identifiers.** Persist initiation `RefId` as authority and pay `orderId` as local correlation. The later SOAP sale calls use the bank's numeric `SaleReferenceId` plus the original purchase ID. The English v1.1 follow-up tables describe the sale reference as returned in pay and give a `long` callback `RefId`. Follow v1.39, whose pay response identifies an opaque token and whose callback table supplies the numeric sale reference. [src: https://www.scribd.com/document/1001735011/Mellat-PGW-Tech-Doc-Ver-1-39-Fa] [src: https://manuals.plus/m/3872a83d748b07ed1f5d17e5ba4cbcae72d862bbf7cc6801e2596d5a0c6e9d09.pdf#page=8]
- **Settle after verify.** Multipay throws for `43` and `45`, skips reversal for those specific codes and does not continue to settlement on `43`. Use the newer provider guide: `43` confirms prior verification and `45` confirms prior settlement. If the combined call returns `43`, finish or confirm settlement. The guide's settle section says to request settlement, and its redirect section describes automatic settlement as a timed fallback. Issue explicit settlement unless combined verification already settled. [src: https://www.scribd.com/document/1001735011/Mellat-PGW-Tech-Doc-Ver-1-39-Fa] [secondary: https://github.com/shetabit/multipay/blob/68b9fe0f208ec6e525d13c98ed9dba278c3596f6/src/Drivers/Behpardakht/Behpardakht.php]
- **Uncertain payments.** Multipay may reverse immediately on nonzero verification or settlement. Follow v1.39's inquiry-before-reversal guidance when the verify outcome is unknown. If the callback never carries a matched sale reference, the documented SOAP inquiry has no token-only path. Keep that reconciliation case explicit. [src: https://www.scribd.com/document/1001735011/Mellat-PGW-Tech-Doc-Ver-1-39-Fa] [secondary: https://github.com/shetabit/multipay/blob/68b9fe0f208ec6e525d13c98ed9dba278c3596f6/src/Drivers/Behpardakht/Behpardakht.php]
- **Wire type and clock.** Persist IDs as exact integers or decimal strings. Follow v1.39's `string` for `payerId` and zero-padded `HHMMSS`. English v1.1 and multipay examples still use numeric payer IDs, and multipay uses an unpadded-hour formatter. [src: https://www.scribd.com/document/1001735011/Mellat-PGW-Tech-Doc-Ver-1-39-Fa] [src: https://manuals.plus/m/3872a83d748b07ed1f5d17e5ba4cbcae72d862bbf7cc6801e2596d5a0c6e9d09.pdf#page=8] [secondary: https://github.com/shetabit/multipay/blob/68b9fe0f208ec6e525d13c98ed9dba278c3596f6/src/Drivers/Behpardakht/Behpardakht.php]
- **Response code 113.** Multipay describes a missing response from the card issuer. v1.39 explicitly broadened the meaning to an unanswered destination system in its change log and Table 11. Use v1.39. [src: https://www.scribd.com/document/1001735011/Mellat-PGW-Tech-Doc-Ver-1-39-Fa] [secondary: https://github.com/shetabit/multipay/blob/68b9fe0f208ec6e525d13c98ed9dba278c3596f6/src/Drivers/Behpardakht/Behpardakht.php]
- **Amount comparison.** `verify` and `inquiry` expose no amount. Report the frozen amount as the bound requested amount only if the PSP confirms that the terminal cannot change the debit. For discount-enabled terminals, obtain a server-side amount contract before using the engine's exact amount check. [src: https://www.scribd.com/document/1001735011/Mellat-PGW-Tech-Doc-Ver-1-39-Fa]
- **Refund eligibility and acceptance.** Reversal is a pre-settlement purchase rollback. Refunds have distinct IDs, separate limits, and an asynchronous final result. Refund accepted is `pending`. A task worker should inquire before retrying an ambiguous mutation and serialize requests against the same sale. [src: https://www.scribd.com/document/1001735011/Mellat-PGW-Tech-Doc-Ver-1-39-Fa]
- **Special identity inputs.** `enc` remains a SOAP pay input; v1.39 removed it from the redirect form. Redact merchant credentials, encrypted national ID/PAN, mobile, card identifiers and routing data before exporting provider payloads. Treat alternate-card refunds and merchant-funded payouts as separately permissioned capabilities in the adapter until the terminal contract is confirmed. [src: https://www.scribd.com/document/1001735011/Mellat-PGW-Tech-Doc-Ver-1-39-Fa]

## 11. Open questions

- Refund completion and replay. Obtain the companion refund-inquiry WSDL and status table so the worker can identify a refund by merchant request ID after a timeout and distinguish pending, credited and safe-to-retry states. The lookup keys and replay rules are not documented (searched: v1.39 refund subsections, live WSDL and public provider searches). [src: https://www.scribd.com/document/1001735011/Mellat-PGW-Tech-Doc-Ver-1-39-Fa] [src: https://bpm.shaparak.ir/pgwchannel/services/pgw?wsdl]
- Amount integrity. Confirm server-side amount evidence and behavior for regular versus discount-enabled terminals, including accepted minimum and maximum, currency on refund variants, surcharge rules and whether the issued token always fixes the debit. These constraints are not documented (searched: both developer manuals' amount, callback, verify and inquiry sections; multipay). [src: https://www.scribd.com/document/1001735011/Mellat-PGW-Tech-Doc-Ver-1-39-Fa] [src: https://manuals.plus/m/3872a83d748b07ed1f5d17e5ba4cbcae72d862bbf7cc6801e2596d5a0c6e9d09.pdf#page=8] [secondary: https://github.com/shetabit/multipay/blob/68b9fe0f208ec6e525d13c98ed9dba278c3596f6/src/Drivers/Behpardakht/Behpardakht.php]
- Sandbox and wire binding. Obtain provisioned test URLs, credentials and cards, exact SOAPAction/XML namespace and MIME type, live operation availability, and exact argument casing for optional identity and alternate-card fields. These are not documented (searched: live WSDL, both developer manuals and publicly accessible provider pages). [src: https://bpm.shaparak.ir/pgwchannel/services/pgw?wsdl] [src: https://www.scribd.com/document/1001735011/Mellat-PGW-Tech-Doc-Ver-1-39-Fa] [src: https://manuals.plus/m/3872a83d748b07ed1f5d17e5ba4cbcae72d862bbf7cc6801e2596d5a0c6e9d09.pdf#page=8]
- Recovery without callback. Confirm a method for resolving a lost callback or an ambiguous create by merchant order ID or `RefId`, plus useful inquiry retention and hosted-session lifetime. These details are not documented (searched: v1.39 pay, redirect and inquiry; v1.1 pay and inquiry). [src: https://www.scribd.com/document/1001735011/Mellat-PGW-Tech-Doc-Ver-1-39-Fa] [src: https://manuals.plus/m/3872a83d748b07ed1f5d17e5ba4cbcae72d862bbf7cc6801e2596d5a0c6e9d09.pdf#page=8]
- Reversal and combined settlement. Confirm whether delayed auto-settlement extends reversal eligibility and which combined-call replies require a separate settle. These details are not documented (searched: v1.39 redirect, reversal and combined methods). [src: https://www.scribd.com/document/1001735011/Mellat-PGW-Tech-Doc-Ver-1-39-Fa]

## 12. Sources

Primary sources

- https://www.scribd.com/document/1001735011/Mellat-PGW-Tech-Doc-Ver-1-39-Fa — Behpardakht Mellat Persian technical guide, rev. 1.39. Provider-authored document hosted by Scribd. Accessed 2026-12-12.
- https://manuals.plus/m/3872a83d748b07ed1f5d17e5ba4cbcae72d862bbf7cc6801e2596d5a0c6e9d09.pdf#page=8 — Behpardakht Mellat English user guide, rev. 1.1, May 2013. Provider-authored document hosted by Manuals+. Accessed 2026-12-12.
- https://manuals.plus/m/6f6926fef4887841f1d5adfdc82ea137f20055eb3f7798af4e229c1df9943477 — Behpardakht Mellat Persian guide, rev. 1.2. Provider-authored document hosted by Manuals+. Accessed 2026-12-12.
- https://www.scribd.com/document/926986082/Mellat-PGW-Cumulative-Dynamic-Pay-User-Manual-Ver-1-4docx — Behpardakht Mellat cumulative dynamic payment guide, rev. 1.4. Provider-authored document hosted by Scribd. Accessed 2026-12-12.
- https://bpm.shaparak.ir/pgwchannel/services/pgw?wsdl — Production WSDL named by the provider manuals. Retrieval attempted 2026-12-12. WSDL content unavailable.
- https://www.behpardakht.com/ and https://my.behpardakht.com/ — Provider site and merchant portal. Retrieval attempted 2026-12-12. Page content unavailable.

Corroboration

- https://github.com/shetabit/multipay/blob/68b9fe0f208ec6e525d13c98ed9dba278c3596f6/src/Drivers/Behpardakht/Behpardakht.php — Shetabit Multipay Behpardakht driver at v3.6.0 commit. Accessed 2026-12-12.
- https://github.com/shetabit/multipay/blob/68b9fe0f208ec6e525d13c98ed9dba278c3596f6/config/payment.php — Shetabit Multipay endpoint and input-currency configuration. Accessed 2026-12-12.
- https://github.com/common-repository/mellat-woocommerce/blob/main/class-wc-gateway-bankmellat.php — Third-party Mellat WooCommerce plugin source, used to corroborate the form POST; provider-published plugin not documented (searched: provider site and merchant portal, WordPress plugin directory and public GitHub). Accessed 2026-12-12.
