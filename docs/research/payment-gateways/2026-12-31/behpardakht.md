# Behpardakht Mellat integration report

Provider: Behpardakht Mellat (به‌پرداخت ملت). All sources accessed 2026-12-31. No Behpardakht API was called and no credential was used to produce this report.

**Scope and reading choices**

- Covered: `bpPayRequest`, the redirect, the callback, `bpVerifyRequest`, `bpSettleRequest`, `bpVerifySettleRequest`, `bpInquiryRequest`, `bpReversalRequest`, `bpRefundRequest`.
- Left out: dynamic and cumulative (split) payment, charge and bill payment, credit gateway, refund to another card, refund verify.
- Newest guide read: revision 1.39 (آذر 1404), a copy on a third-party host, read as page images. `p.N` means Scribd page N for S1 and printed page N for S2 and S3.
- Source ids: `S` = graded A or C. Section 14 lists them.
- A fact is CONFIRMED when a Behpardakht guide agrees with independent code. Revisions of the same manual (S1–S4) do not confirm each other. The WSDL copies (S5, S6, S7, S13) all derive from the bank's WSDL and count as one source.
- `already-verified` means: the money is confirmed and an earlier call did it. If the attempt is not yet recorded as paid, record it as paid once.
- For a reversal or refund call, the six results describe that request: `paid` = money sent back, `pending` = accepted but not final, `failed` = rejected, nothing moved, `retryable` = unknown.

---

## 1. Verdict

**READY WITH LIMITS** (ready to build; not to go live before the two tests below)

- Buildable: create, POST redirect, POST callback, verify, settle, reversal, refund request.
- **Required change in the consumer:** store `SaleReferenceId` from the callback before the first verify. Every documented status, verify and settle call needs it. If the consumer cannot do this, treat the verdict as BLOCKED.
- **Go-live test A:** verify with another order's `SaleReferenceId` must fail. **Test B:** one small real payment must show that the unit is rial.
- No call returns the amount. The only proof is the amount your server sent at create.
- Not documented: recovery without a callback, the inquiry code for each state, amount limits.
- Conflicts: verify window (20 or 15 minutes), automatic settlement, reversal window.

## 2. Flow

| # | Step | Deadline |
|---|---|---|
| 1 | Server converts the price to rial, allocates a numeric `orderId`, stores the attempt. | none |
| 2 | Server calls `bpPayRequest`, receives `0,<RefId>`, stores `RefId`. | none |
| 3 | Browser auto-submits a POST form (`RefId`) to `startpay.mellat` from a page on the registered domain. | page lifetime NOT DOCUMENTED |
| 4 | Customer pays or cancels. | same |
| 5 | Bank POSTs the result to `callBackUrl`. | none stated |
| 6 | Server matches `RefId` and `SaleOrderId` with the stored values. For `ResCode=0` it stores `SaleReferenceId`. | before step 7 |
| 7 | `bpVerifyRequest`. | 20 minutes from the successful sale [S1+S2] or 15 [S3]: CONFLICT. Call at once; plan for 15. |
| 8 | `bpSettleRequest`. | at once. S1 also describes automatic settlement after 180 minutes: CONFLICT, section 13 |
| 9 | Record `paid` only after settle returns `0` (or `already-verified` for `45`). | — |
| 10 | Background job: with a stored `SaleReferenceId`, repeat 7 and 8. Without it, make no call; give up after 60 minutes. | section 10 |
| 11 | Optional: `bpReversalRequest` before settle, or `bpRefundRequest` after settle. | section 9 |

## 3. Environments and credentials

| Use | URL | Status |
|---|---|---|
| Production SOAP endpoint (WSDL at `?wsdl`) | `https://bpm.shaparak.ir/pgwchannel/services/pgw` | [S1+S13, CONFIRMED] |
| Production payment page (Persian) | `https://bpm.shaparak.ir/pgwchannel/startpay.mellat` | [S1+S8, CONFIRMED] |
| Production payment page (English) | `https://bpm.shaparak.ir/pgwchannel/enstartpay.mellat` | [S1, SINGLE-SOURCE] |
| Test SOAP endpoint | `https://pgw.dev.bpmellat.ir/pgwchannel/services/pgw` | [S1, SINGLE-SOURCE] |
| Test payment page | `https://pgw.dev.bpmellat.ir/pgwchannel/startpay.mellat` | [S1, SINGLE-SOURCE] |

- The web service has no version number; only the guide is versioned (1.39).
- Superseded, do not use: `pgwstest.bpm.bankmellat.ir` (replaced in guide 1.34, still a default in S6), `pgw.bpm.bankmellat.ir` (2010, S3), `pgws.bpm.bankmellat.ir` (2016, S5).
- Changed in the guide: `payerId` became a string (1.27); `enc` was removed from the redirect (1.39).

| Credential | Format | Secret | Test value |
|---|---|---|---|
| `terminalId` | integer (`long`) | no, keep server-side | none published |
| `userName` | string | yes | none published |
| `userPassword` | string | yes | none published |

Names and types [S1+S6, CONFIRMED].

**Merchant setup**

- Register the server IP by written request before use [S1, SINGLE-SOURCE]. Code `421` means a wrong IP.
- `callBackUrl` must be on the registered domain (code `62`) [S1+S8, CONFIRMED]. Use the domain name, not an IP [S1, SINGLE-SOURCE].
- The redirect request must carry a `Referer` with the site's domain [S1, SINGLE-SOURCE]. So the page that submits the form must not use `Referrer-Policy: no-referrer` or `same-origin` (my inference: both drop the header on a cross-origin POST).
- Outbound ports 443 and 80 [S1, SINGLE-SOURCE].
- Keep the merchant session alive for at least 15 minutes [S1, SINGLE-SOURCE].
- Access only from Iran: NOT DOCUMENTED. The WSDL and `behpardakht.com` did not load from the places I tried; that does not prove a block.
- How to get test access: NOT DOCUMENTED (section 13).

## 4. Operations

### Common transport

- `POST` to the endpoint without `?wsdl`, SOAP 1.1, document/literal.
- Headers: `Content-Type: text/xml; charset=utf-8` and `SOAPAction: ""` [S5+S12, UNVERIFIED]. One library sends the operation name instead [S9].
- The operation element is in namespace `http://interfaces.core.sw.bps.com/`; its children have no namespace [S5+S10+S12, UNVERIFIED].
- Element order is fixed; it is the order of the guide's parameter tables and of the schema [S1+S7, CONFIRMED]. Names are case-sensitive [S1, SINGLE-SOURCE].
- Every operation answers one string in `<return>`; it starts with the result code [S1+S5, CONFIRMED]. The XML wrapper around it is taken from test fixtures [S10, UNVERIFIED].
- Business errors are codes in `<return>` (HTTP 200 assumed). A malformed request should give a SOAP Fault with HTTP 500 (SOAP 1.1 rule). The bank documents neither.
- No timeout is documented. Use 30 seconds [S12].

**Every XML example below is CONSTRUCTED.** Assumed: the envelope, prefixes and namespace, the `SOAPAction`, and all values. Field names and order are from S1 and S5–S7. Values in the examples are reused from the guide where it has them.

### 4.1 `bpPayRequest` (create)

`POST https://bpm.shaparak.ir/pgwchannel/services/pgw`

| Request field (in order) | Type | Required | Rule |
|---|---|---|---|
| `terminalId` | long | yes | |
| `userName` | string | yes | |
| `userPassword` | string | yes | |
| `orderId` | long | yes | unique for every pay request [S1+S10, CONFIRMED] |
| `amount` | long | yes | rial [UNVERIFIED, section 7] |
| `localDate` | string | yes | `YYYYMMDD` |
| `localTime` | string | yes | `HHMMSS` (send Tehran time; zone not documented) |
| `additionalData` | string | no | up to 1000 characters |
| `callBackUrl` | string | yes | registered domain |
| `payerId` | string | yes | `0` if unused; must be `0` in the test environment [S1, SINGLE-SOURCE] |
| `mobileNo` | string | no | |
| `encPan` | string | no | |
| `panHiddenMode` | string | no | |
| `cartItem` | string | no | |
| `enc` | string | no | national id data; mandatory only for brokerages (code `20`) [S1, SINGLE-SOURCE] |

| Response | Type | Rule |
|---|---|---|
| `return` | string | `ResCode,RefId` on success, e.g. `0, AF82041a2Bf6989c7fF9` [S1+S9, CONFIRMED]. Split on the comma and trim. `RefId` is case-sensitive. |

Request (CONSTRUCTED):

```http
POST /pgwchannel/services/pgw HTTP/1.1
Host: bpm.shaparak.ir
Content-Type: text/xml; charset=utf-8
SOAPAction: ""

<?xml version="1.0" encoding="utf-8"?>
<soapenv:Envelope xmlns:soapenv="http://schemas.xmlsoap.org/soap/envelope/"
                  xmlns:int="http://interfaces.core.sw.bps.com/">
  <soapenv:Header/>
  <soapenv:Body>
    <int:bpPayRequest>
      <terminalId>1234</terminalId>
      <userName>USER</userName>
      <userPassword>PASS</userPassword>
      <orderId>10</orderId>
      <amount>15000</amount>
      <localDate>20261231</localDate>
      <localTime>101500</localTime>
      <additionalData></additionalData>
      <callBackUrl>https://merchant.example/payment/callback/ATTEMPT</callBackUrl>
      <payerId>0</payerId>
    </int:bpPayRequest>
  </soapenv:Body>
</soapenv:Envelope>
```

Success response (CONSTRUCTED):

```xml
<soap:Envelope xmlns:soap="http://schemas.xmlsoap.org/soap/envelope/">
  <soap:Body>
    <ns2:bpPayRequestResponse xmlns:ns2="http://interfaces.core.sw.bps.com/">
      <return>0, AF82041a2Bf6989c7fF9</return>
    </ns2:bpPayRequestResponse>
  </soap:Body>
</soap:Envelope>
```

Error response (CONSTRUCTED), duplicate `orderId`:

```xml
<soap:Envelope xmlns:soap="http://schemas.xmlsoap.org/soap/envelope/">
  <soap:Body>
    <ns2:bpPayRequestResponse xmlns:ns2="http://interfaces.core.sw.bps.com/">
      <return>41</return>
    </ns2:bpPayRequestResponse>
  </soap:Body>
</soap:Envelope>
```

Malformed request (CONSTRUCTED, generic SOAP 1.1, HTTP 500):

```xml
<soap:Envelope xmlns:soap="http://schemas.xmlsoap.org/soap/envelope/">
  <soap:Body>
    <soap:Fault>
      <faultcode>soap:Client</faultcode>
      <faultstring>Unmarshalling Error</faultstring>
    </soap:Fault>
  </soap:Body>
</soap:Envelope>
```

- Repeated call: the same `orderId` gives `41` [S1+S10, CONFIRMED]. A successful new call gives a new `RefId`.
- Deadline: none.

### 4.2 Redirect

```html
<form method="post" action="https://bpm.shaparak.ir/pgwchannel/startpay.mellat">
  <input type="hidden" name="RefId" value="AF82041a2Bf6989c7fF9">
</form>
```

`RefId` by POST [S1+S8, CONFIRMED]. Optional fields: `MobileNo`, `cartItem`. Page lifetime: NOT DOCUMENTED.

### 4.3 `bpVerifyRequest`

Request fields, in order [S1+S7, CONFIRMED]: `terminalId` long, `userName` string, `userPassword` string, `orderId` long, `saleOrderId` long, `saleReferenceId` long. `orderId` may equal `saleOrderId` [S1, SINGLE-SOURCE]. Response: `return` = code.

Request (CONSTRUCTED):

```http
POST /pgwchannel/services/pgw HTTP/1.1
Host: bpm.shaparak.ir
Content-Type: text/xml; charset=utf-8
SOAPAction: ""

<?xml version="1.0" encoding="utf-8"?>
<soapenv:Envelope xmlns:soapenv="http://schemas.xmlsoap.org/soap/envelope/"
                  xmlns:int="http://interfaces.core.sw.bps.com/">
  <soapenv:Header/>
  <soapenv:Body>
    <int:bpVerifyRequest>
      <terminalId>1234</terminalId>
      <userName>USER</userName>
      <userPassword>PASS</userPassword>
      <orderId>10</orderId>
      <saleOrderId>10</saleOrderId>
      <saleReferenceId>127926981246</saleReferenceId>
    </int:bpVerifyRequest>
  </soapenv:Body>
</soapenv:Envelope>
```

Success response (CONSTRUCTED):

```xml
<soap:Envelope xmlns:soap="http://schemas.xmlsoap.org/soap/envelope/">
  <soap:Body>
    <ns2:bpVerifyRequestResponse xmlns:ns2="http://interfaces.core.sw.bps.com/">
      <return>0</return>
    </ns2:bpVerifyRequestResponse>
  </soap:Body>
</soap:Envelope>
```

Error response (CONSTRUCTED), sale already reversed:

```xml
<soap:Envelope xmlns:soap="http://schemas.xmlsoap.org/soap/envelope/">
  <soap:Body>
    <ns2:bpVerifyRequestResponse xmlns:ns2="http://interfaces.core.sw.bps.com/">
      <return>48</return>
    </ns2:bpVerifyRequestResponse>
  </soap:Body>
</soap:Envelope>
```

- Repeated call: `43`, already verified; treat as success [S1+S10, CONFIRMED]. The guide says to repeat the call until the answer is `0`, `43` or "reversed" [S1, SINGLE-SOURCE].
- Deadline: 20 minutes [S1+S2] or 15 [S3] from the sale, CONFLICT. After it the sale is reversed to the card [S1, SINGLE-SOURCE].
- The answer has no amount, reference or card number [S1+S5, CONFIRMED].

### 4.4 `bpSettleRequest`

Same six fields as verify [S1+S7, CONFIRMED].

Request (CONSTRUCTED):

```http
POST /pgwchannel/services/pgw HTTP/1.1
Host: bpm.shaparak.ir
Content-Type: text/xml; charset=utf-8
SOAPAction: ""

<?xml version="1.0" encoding="utf-8"?>
<soapenv:Envelope xmlns:soapenv="http://schemas.xmlsoap.org/soap/envelope/"
                  xmlns:int="http://interfaces.core.sw.bps.com/">
  <soapenv:Header/>
  <soapenv:Body>
    <int:bpSettleRequest>
      <terminalId>1234</terminalId>
      <userName>USER</userName>
      <userPassword>PASS</userPassword>
      <orderId>10</orderId>
      <saleOrderId>10</saleOrderId>
      <saleReferenceId>127926981246</saleReferenceId>
    </int:bpSettleRequest>
  </soapenv:Body>
</soapenv:Envelope>
```

Success response (CONSTRUCTED):

```xml
<soap:Envelope xmlns:soap="http://schemas.xmlsoap.org/soap/envelope/">
  <soap:Body>
    <ns2:bpSettleRequestResponse xmlns:ns2="http://interfaces.core.sw.bps.com/">
      <return>0</return>
    </ns2:bpSettleRequestResponse>
  </soap:Body>
</soap:Envelope>
```

Error response (CONSTRUCTED), already settled:

```xml
<soap:Envelope xmlns:soap="http://schemas.xmlsoap.org/soap/envelope/">
  <soap:Body>
    <ns2:bpSettleRequestResponse xmlns:ns2="http://interfaces.core.sw.bps.com/">
      <return>45</return>
    </ns2:bpSettleRequestResponse>
  </soap:Body>
</soap:Envelope>
```

- Repeated call: `45`, already settled; treat as success [S1+S10, CONFIRMED].
- Deadline: see "automatic settlement" in section 13 (CONFLICT).

### 4.5 `bpVerifySettleRequest` (optional)

Verify and settle in one call, added in guide 1.33. Same six fields [S1+S7, CONFIRMED for the contract]. If the answer is not `0`, repeat until success, `43`, `45` or `48` [S1, SINGLE-SOURCE]. The verify deadline applies. None of the libraries I used as evidence calls it, so the two-step flow is the better tested path.

Request (CONSTRUCTED):

```http
POST /pgwchannel/services/pgw HTTP/1.1
Host: bpm.shaparak.ir
Content-Type: text/xml; charset=utf-8
SOAPAction: ""

<?xml version="1.0" encoding="utf-8"?>
<soapenv:Envelope xmlns:soapenv="http://schemas.xmlsoap.org/soap/envelope/"
                  xmlns:int="http://interfaces.core.sw.bps.com/">
  <soapenv:Header/>
  <soapenv:Body>
    <int:bpVerifySettleRequest>
      <terminalId>1234</terminalId>
      <userName>USER</userName>
      <userPassword>PASS</userPassword>
      <orderId>10</orderId>
      <saleOrderId>10</saleOrderId>
      <saleReferenceId>127926981246</saleReferenceId>
    </int:bpVerifySettleRequest>
  </soapenv:Body>
</soapenv:Envelope>
```

Success response (CONSTRUCTED):

```xml
<soap:Envelope xmlns:soap="http://schemas.xmlsoap.org/soap/envelope/">
  <soap:Body>
    <ns2:bpVerifySettleRequestResponse xmlns:ns2="http://interfaces.core.sw.bps.com/">
      <return>0</return>
    </ns2:bpVerifySettleRequestResponse>
  </soap:Body>
</soap:Envelope>
```

Error response (CONSTRUCTED), sale already reversed:

```xml
<soap:Envelope xmlns:soap="http://schemas.xmlsoap.org/soap/envelope/">
  <soap:Body>
    <ns2:bpVerifySettleRequestResponse xmlns:ns2="http://interfaces.core.sw.bps.com/">
      <return>48</return>
    </ns2:bpVerifySettleRequestResponse>
  </soap:Body>
</soap:Envelope>
```

### 4.6 `bpInquiryRequest`

Same six fields [S1+S5, CONFIRMED]. It needs `saleReferenceId`. It can be called at any time [S1, SINGLE-SOURCE]; the guide offers it for when the verify answer was lost. Which code it returns for unpaid, paid, verified, settled or reversed is NOT DOCUMENTED. Retention: NOT DOCUMENTED. Calling it again has no side effect (inference: it is a query).

Request (CONSTRUCTED):

```http
POST /pgwchannel/services/pgw HTTP/1.1
Host: bpm.shaparak.ir
Content-Type: text/xml; charset=utf-8
SOAPAction: ""

<?xml version="1.0" encoding="utf-8"?>
<soapenv:Envelope xmlns:soapenv="http://schemas.xmlsoap.org/soap/envelope/"
                  xmlns:int="http://interfaces.core.sw.bps.com/">
  <soapenv:Header/>
  <soapenv:Body>
    <int:bpInquiryRequest>
      <terminalId>1234</terminalId>
      <userName>USER</userName>
      <userPassword>PASS</userPassword>
      <orderId>10</orderId>
      <saleOrderId>10</saleOrderId>
      <saleReferenceId>127926981246</saleReferenceId>
    </int:bpInquiryRequest>
  </soapenv:Body>
</soapenv:Envelope>
```

Success response (CONSTRUCTED):

```xml
<soap:Envelope xmlns:soap="http://schemas.xmlsoap.org/soap/envelope/">
  <soap:Body>
    <ns2:bpInquiryRequestResponse xmlns:ns2="http://interfaces.core.sw.bps.com/">
      <return>0</return>
    </ns2:bpInquiryRequestResponse>
  </soap:Body>
</soap:Envelope>
```

Error response (CONSTRUCTED), sale not found:

```xml
<soap:Envelope xmlns:soap="http://schemas.xmlsoap.org/soap/envelope/">
  <soap:Body>
    <ns2:bpInquiryRequestResponse xmlns:ns2="http://interfaces.core.sw.bps.com/">
      <return>42</return>
    </ns2:bpInquiryRequestResponse>
  </soap:Body>
</soap:Envelope>
```

### 4.7 `bpReversalRequest`

Same six fields, no amount, so the whole payment is reversed [S1+S5, CONFIRMED]. Repeated call: NOT DOCUMENTED; `48` means already reversed. Window: CONFLICT, section 9.

Request (CONSTRUCTED):

```http
POST /pgwchannel/services/pgw HTTP/1.1
Host: bpm.shaparak.ir
Content-Type: text/xml; charset=utf-8
SOAPAction: ""

<?xml version="1.0" encoding="utf-8"?>
<soapenv:Envelope xmlns:soapenv="http://schemas.xmlsoap.org/soap/envelope/"
                  xmlns:int="http://interfaces.core.sw.bps.com/">
  <soapenv:Header/>
  <soapenv:Body>
    <int:bpReversalRequest>
      <terminalId>1234</terminalId>
      <userName>USER</userName>
      <userPassword>PASS</userPassword>
      <orderId>10</orderId>
      <saleOrderId>10</saleOrderId>
      <saleReferenceId>127926981246</saleReferenceId>
    </int:bpReversalRequest>
  </soapenv:Body>
</soapenv:Envelope>
```

Success response (CONSTRUCTED):

```xml
<soap:Envelope xmlns:soap="http://schemas.xmlsoap.org/soap/envelope/">
  <soap:Body>
    <ns2:bpReversalRequestResponse xmlns:ns2="http://interfaces.core.sw.bps.com/">
      <return>0</return>
    </ns2:bpReversalRequestResponse>
  </soap:Body>
</soap:Envelope>
```

Error response (CONSTRUCTED), already reversed:

```xml
<soap:Envelope xmlns:soap="http://schemas.xmlsoap.org/soap/envelope/">
  <soap:Body>
    <ns2:bpReversalRequestResponse xmlns:ns2="http://interfaces.core.sw.bps.com/">
      <return>48</return>
    </ns2:bpReversalRequestResponse>
  </soap:Body>
</soap:Envelope>
```

### 4.8 `bpRefundRequest`

The six fields plus `refundAmount` long [S1+S5, CONFIRMED for the contract]. `orderId` must be new and unique for each refund; `saleOrderId` and `saleReferenceId` point to the sale [S1, SINGLE-SOURCE]. Response: `0,<refundReferenceId>`. `0` only means the request was accepted [S1, SINGLE-SOURCE].

Request (CONSTRUCTED):

```http
POST /pgwchannel/services/pgw HTTP/1.1
Host: bpm.shaparak.ir
Content-Type: text/xml; charset=utf-8
SOAPAction: ""

<?xml version="1.0" encoding="utf-8"?>
<soapenv:Envelope xmlns:soapenv="http://schemas.xmlsoap.org/soap/envelope/"
                  xmlns:int="http://interfaces.core.sw.bps.com/">
  <soapenv:Header/>
  <soapenv:Body>
    <int:bpRefundRequest>
      <terminalId>1234</terminalId>
      <userName>USER</userName>
      <userPassword>PASS</userPassword>
      <orderId>11</orderId>
      <saleOrderId>10</saleOrderId>
      <saleReferenceId>127926981246</saleReferenceId>
      <refundAmount>15000</refundAmount>
    </int:bpRefundRequest>
  </soapenv:Body>
</soapenv:Envelope>
```

Success response (CONSTRUCTED):

```xml
<soap:Envelope xmlns:soap="http://schemas.xmlsoap.org/soap/envelope/">
  <soap:Body>
    <ns2:bpRefundRequestResponse xmlns:ns2="http://interfaces.core.sw.bps.com/">
      <return>0, 183800538958</return>
    </ns2:bpRefundRequestResponse>
  </soap:Body>
</soap:Envelope>
```

Error response (CONSTRUCTED), refunds exceed the sale:

```xml
<soap:Envelope xmlns:soap="http://schemas.xmlsoap.org/soap/envelope/">
  <soap:Body>
    <ns2:bpRefundRequestResponse xmlns:ns2="http://interfaces.core.sw.bps.com/">
      <return>19</return>
    </ns2:bpRefundRequestResponse>
  </soap:Body>
</soap:Envelope>
```

- Repeated call: **not safe**. Partial refunds are allowed, so a second call can pay back a second time. Never repeat while one is pending [S1, SINGLE-SOURCE].
- Deadline: after settle; no upper limit documented.

## 5. Callback

HTTP `POST` form to `callBackUrl`. Content type not documented; parse as `application/x-www-form-urlencoded`. No signature is documented.

| Field | Type | Meaning |
|---|---|---|
| `RefId` | string | the value from `bpPayRequest` [S1+S10, CONFIRMED] |
| `ResCode` | string | `0` success, `17` cancelled, other = failure [S1+S6, CONFIRMED] |
| `SaleOrderId` | long | your pay `orderId` [S1+S8, CONFIRMED] |
| `SaleReferenceId` | long | bank reference; first appears here [S1+S8, CONFIRMED] |
| `CardHolderPan` | string | masked, `610433*****5689` [S1+S8, CONFIRMED] |
| `CreditCardSaleResponseDetail` | string | not needed [S1, SINGLE-SOURCE] |
| `FinalAmount` | long | amount debited after an online discount [S1, SINGLE-SOURCE] |

- Which fields are present on cancel or failure: NOT DOCUMENTED. Treat all as optional.
- Read names case-insensitively: some code reads `saleOrderId` or `refId` [S9+S11].
- The path gives the attempt. Then `RefId` **and** `SaleOrderId` must equal the stored values [S1+S6, CONFIRMED]; if not, change nothing and call nothing (S1 says not to verify).
- Trust no value before verify. `FinalAmount` may only be used to refuse.
- The callback is a cross-site POST: `SameSite=Lax` cookies are not sent. Do not depend on a session.

## 6. Code map

The guide has one code table for all operations and does not say which call returns which code.

- **Pay/callback** column: result when `bpPayRequest` returns the code, or the callback carries it **and no `SaleReferenceId` is stored**. If one is stored, ignore the callback code and run verify and settle.
- **Verify/settle/inquiry** column: a code is final only when it proves where the money is. Everything else stays `retryable`.
- Status: CONFIRMED = guide and a library table agree; SINGLE = guide only.

| Code | Original message | Meaning | Pay/callback | Verify/settle/inquiry | Status |
|---|---|---|---|---|---|
| 0 | تراکنش با موفقیت انجام شد | success | pay: redirect (`pending`); callback: verify | verify: settle next; settle: `paid`; inquiry: settle next | CONFIRMED |
| 11 | شماره کارت نامعتبر است | invalid card number | `failed` | `retryable` | CONFIRMED |
| 12 | موجودی کافی نیست | insufficient funds (refund: merchant credit) | `failed` | `retryable` | CONFIRMED |
| 13 | رمز نادرست است | wrong PIN | `failed` | `retryable` | CONFIRMED |
| 14 | تعداد دفعات وارد کردن رمز بیش از حد مجاز است | too many PIN tries | `failed` | `retryable` | CONFIRMED |
| 15 | کارت نامعتبر است | invalid card | `failed` | `retryable` | CONFIRMED |
| 16 | دفعات برداشت وجه بیش از حد مجاز است | too many withdrawals | `failed` | `retryable` | CONFIRMED |
| 17 | کاربر از انجام تراکنش منصرف شده است | customer cancelled | `cancelled` | `retryable` | CONFIRMED |
| 18 | تاریخ انقضای کارت گذشته است | card expired | `failed` | `retryable` | CONFIRMED |
| 19 | مبلغ برداشت وجه بیش از حد مجاز است | amount above limit | `failed` | `retryable` | CONFIRMED |
| 20 | عدم ارسال پارامترهای احراز هویت مشتری توسط پذیرنده | identity parameters missing | `failed` | `retryable` | SINGLE |
| 21 | پذیرنده نامعتبر است | invalid merchant or service off | `failed` | `retryable` | CONFIRMED |
| 23 | خطای امنیتی رخ داده است | security error | `failed` | `retryable` | CONFIRMED |
| 24 | اطلاعات کاربری پذیرنده نامعتبر است | wrong credentials | `failed` | `retryable` | CONFIRMED |
| 25 | مبلغ نامعتبر است | invalid amount | `failed` | `retryable` | CONFIRMED |
| 26 | این موسسه قادر به ارسال درخواست شما نیست | institution cannot send the request | `failed` | `retryable` | SINGLE |
| 27 | این دستگاه قادر به انجام تراکنش مورد نظر شما نیست | terminal cannot do this | `failed` | `retryable` | SINGLE |
| 28 | در حال حاضر این دستگاه قادر به پاسخگویی نیست | terminal not responding | `failed` | `retryable` | SINGLE |
| 29 | این فروشگاه قادر به انجام تراکنش مورد نظر شما نیست | shop cannot do this | `failed` | `retryable` | SINGLE |
| 30 | درخواست قبلی در حال انجام است | previous request in progress | `failed` | `retryable` | SINGLE |
| 31 | پاسخ نامعتبر است | invalid response | `failed` | `retryable` | CONFIRMED |
| 32 | فرمت اطلاعات وارد شده صحیح نمی باشد | bad input format | `failed` | `retryable` | CONFIRMED |
| 33 | حساب نامعتبر است | invalid account | `failed` | `retryable` | CONFIRMED |
| 34 | خطای سیستمی | system error | `failed` | `retryable` | CONFIRMED |
| 35 | تاریخ نامعتبر است | invalid date | `failed` | `retryable` | CONFIRMED |
| 36 | موسسه ارسال کننده، شاپرک یا مقصد تراکنش در حالت Sign Off است | network party signed off | `failed` | `retryable` | SINGLE |
| 37 | ارایه دهنده خدمات پرداخت یا سامانه شاپرک Sign Off نموده است | PSP or Shaparak signed off | `failed` | `retryable` | SINGLE |
| 38 | فرایند تغییر کلید برای صادر کننده یا پذیرنده در حال انجام است | key change in progress | `failed` | `retryable` | SINGLE |
| 39 | سامانه شاپرک پاسخگو نمی باشد | Shaparak not responding | `failed` | `retryable` | SINGLE |
| 41 | شماره درخواست تکراری است | duplicate order number | `failed`; new `orderId` | `retryable` | CONFIRMED |
| 42 | تراکنش Sale یافت نشد | sale not found | `failed` | `retryable` | CONFIRMED |
| 43 | قبلا درخواست Verify داده شده است | already verified | `failed` | settle next | CONFIRMED |
| 44 | درخواست Verfiy یافت نشد | verify not found | `failed` | `retryable` | CONFIRMED |
| 45 | تراکنش Settle شده است | already settled | `failed` | `already-verified` | CONFIRMED |
| 46 | تراکنش Settle نشده است | not settled | `failed` | `retryable`; settle | CONFIRMED |
| 47 | تراکنش Settle یافت نشد | settle not found | `failed` | `retryable` | CONFIRMED |
| 48 | تراکنش Reverse شده است | reversed, money returned | `failed` | `failed` | CONFIRMED |
| 49 | تراکنش Refund یافت نشد | refund not found (older guide only, S3) | `failed` | `retryable` | CONFIRMED |
| 51 | تراکنش تکراری است | duplicate transaction | `failed` | `retryable` | CONFIRMED |
| 54 | تراکنش مرجع موجود نیست | reference transaction missing | `failed` | `retryable` | CONFIRMED |
| 55 | تراکنش نامعتبر است | invalid transaction | `failed` | `retryable` | CONFIRMED |
| 56 | خطا در تاییدیه مالک کارت (مانا) | card owner check failed | `failed` | `retryable` | SINGLE |
| 57 | خطا در استعلام هویت دارنده کارت | identity inquiry failed | `failed` | `retryable` | SINGLE |
| 61 | خطا در واریز | deposit error | `failed` | `retryable` | CONFIRMED |
| 62 | مسیر بازگشت به سایت در دامنه ثبت شده برای پذیرنده قرار ندارد | callback outside registered domain | `failed` | `retryable` | CONFIRMED |
| 98 | سقف استفاده از رمز ایستا به پایان رسیده است | static PIN limit reached | `failed` | `retryable` | CONFIRMED |
| 111 | صادر کننده کارت نامعتبر است | invalid issuer | `failed` | `retryable` | CONFIRMED |
| 112 | خطای سوییچ صادر کننده کارت | issuer switch error | `failed` | `retryable` | CONFIRMED |
| 113 | پاسخی از سامانه مقصد دریافت نشد | no response from destination | `failed` | `retryable` | CONFIRMED |
| 114 | دارنده کارت مجاز به انجام این تراکنش نیست | cardholder not allowed | `failed` | `retryable` | CONFIRMED |
| 115 | شما امکان انجام این تراکنش را ندارید | not allowed | `failed` | `retryable` | SINGLE |
| 116 | صادر کننده کارت قادر به پاسخگویی نیست | issuer cannot respond | `failed` | `retryable` | SINGLE |
| 117 | در حال حاضر صادر کننده کارت قادر به پاسخگویی نیست | issuer cannot respond now | `failed` | `retryable` | SINGLE |
| 211 | در حال حاضر انجام این تراکنش توسط این دستگاه مقدور نیست | not possible on this terminal now | `failed` | `retryable` | SINGLE |
| 412 | شناسه قبض نادرست است | wrong bill id | `failed` | `retryable` | CONFIRMED |
| 413 | شناسه پرداخت نادرست است | wrong payment id | `failed` | `retryable` | CONFIRMED |
| 414 | سازمان صادر کننده قبض نامعتبر است | invalid bill issuer | `failed` | `retryable` | CONFIRMED |
| 415 | زمان جلسه کاری به پایان رسیده است | session expired | `failed` | `retryable` | CONFIRMED |
| 416 | خطا در ثبت اطلاعات | data write error | `failed` | `retryable` | CONFIRMED |
| 417 | شناسه پرداخت کننده نامعتبر است | invalid payer id | `failed` | `retryable` | CONFIRMED |
| 418 | اشکال در تعریف اطلاعات مشتری | customer data problem | `failed` | `retryable` | CONFIRMED |
| 419 | تعداد دفعات ورود اطلاعات از حد مجاز گذشته است | too many input attempts | `failed` | `retryable` | CONFIRMED |
| 421 | IPنامعتبر است | invalid IP | `failed` | `retryable` | CONFIRMED |
| 995 | تعلق کارت بانکی به مشتری احراز نشد | card ownership not verified | `failed` | `retryable` | SINGLE |
| 997 | سامانه مقصد غیرفعال می باشد | destination system inactive | `failed` | `retryable` | SINGLE |

| Case | Pay | Verify, settle, inquiry | Reversal, refund |
|---|---|---|---|
| Unknown code | `failed` | `retryable` | `retryable` |
| HTTP 5xx or SOAP Fault | `retryable` | `retryable` | `retryable` |
| Timeout | `retryable` | `retryable` | `retryable` (refund: do not repeat blindly) |
| Unreadable body | `retryable` | `retryable` | `retryable` |

A `retryable` create cannot move money (no `RefId` reached a browser); start a new attempt with a new `orderId`. A callback without a readable `ResCode` is `retryable`.

Codes `21`, `24` and `421` on verify or settle are configuration faults while the reversal clock runs: keep `retryable` and alert at once.

## 7. Money

| Operation | Amount field | Unit |
|---|---|---|
| `bpPayRequest` | `amount` | rial [S8+S9+S11+S12, UNVERIFIED]; the guide names no currency |
| `bpRefundRequest` | `refundAmount` | same as pay (assumed, NOT DOCUMENTED) |
| Callback | `FinalAmount` | same as pay (assumed, NOT DOCUMENTED) |
| Verify, settle, inquiry, reversal | none | — |

- Conversion: IRT × 10 → rial. Keep amounts and ids as strings or `bigint` in TypeScript (`long` exceeds 2^53).
- Minimum and maximum: NOT DOCUMENTED. Checked S1–S3, the libraries and three searches. Related codes: `19` (above the allowed amount), `25` (invalid amount).
- **Proof of the paid amount.** No call returns it [S1+S5, CONFIRMED]. Your server fixed the amount in `bpPayRequest`, tied to `orderId`; the browser only carries `RefId`. So verify plus settle success for the stored `orderId` is proof of the stored amount. This holds only if the bank rejects a `SaleReferenceId` that belongs to another order: NOT DOCUMENTED, test A.
- `FinalAmount` differs: refuse without verify, unless the merchant takes part in a bank discount scheme. Unverified money returns to the card.

## 8. Scenarios

| # | Case | Provider | Adapter |
|---|---|---|---|
| 1 | Success | `ResCode=0`, verify `0`, settle `0` | `paid` |
| 2 | Cancel | `ResCode=17` | `cancelled`; no SOAP call. Any debit returns, because no verify is sent. |
| 3 | Paid, no callback | nothing; the bank reverses the unverified sale | No call is possible without `SaleReferenceId`. `pending`, then `failed` after 60 minutes. If the consumer cannot store callback data: `retryable`, manual review. |
| 4 | Verify timed out after processing | repeat gives `43` | settle → `paid`. Still unknown: `retryable`; the job repeats with the stored reference. |
| 5 | Callback twice or parallel verify | second verify `43` (or `30`, in progress; inference), settle `45` | `already-verified`; record `paid` once. Lock per attempt. |
| 6 | Forged callback, other ids | — | `RefId`/`SaleOrderId` mismatch: no call. Forged `SaleReferenceId`: expected `42` or similar (inference) → `retryable`. A reference already used by another attempt: refuse. |
| 7 | Different or no amount | verify never returns one | Empty or `0` `FinalAmount`: continue. Different, and no reference stored yet: do not verify → `failed`. |
| 8 | Verify ok, settle fails or times out | — | `retryable`, repeat settle: `0` → `paid`, `45` → `already-verified`, `48` → `failed`. |
| 9 | Job runs while the customer is on the page | — | no stored reference: no call, `pending`. |
| 10 | Job runs after the deadline | verify of a never-verified sale: `48` | `48` → `failed`. `43`/`45` → finish the settle path. Without a reference: as case 3. |

## 9. Reversal and refund

**Reversal** (before settle, full amount)

| Source | Limit |
|---|---|
| S1 p.24, S2 | 3 hours after verify |
| S1 p.25, S2 | until the end of the same day, if settle was not requested |
| S3 (2010) | 2 hours after the pay transaction, and within the working day |

CONFLICT. Safe rule: reverse within 2 hours of the payment, on the same day, before settle. Results: `0` → `paid` (money sent back); `48` → `paid` (already back); `45` → `failed` (settled, use refund); timeout → `retryable`, repeat.

**Refund** (after settle) [S1 p.25–26, SINGLE-SOURCE]

- Partial and repeated refunds; their sum cannot exceed the sale.
- Each request needs a new unique `orderId`.
- On timeout or a non-zero code, find out the state with an inquiry before trying again.
- `0` = accepted only → `pending`. The final state comes from `bpRefundInquiryRequest`, described in a separate document that I did not find.
- Codes: `12` merchant credit too low, `19` above the sale, `42` sale not found.
- S3 (2010) limits refunds to Mellat cards; treat that as outdated.

**Recommendation:** refund by hand until the refund inquiry document is obtained.

## 10. Adapter recommendations

**Timing**

- In the callback request: verify; if the answer is unknown, repeat once at once; then settle.
- Background job, with a reference: every minute for 15 minutes, every 10 minutes up to 6 hours, hourly up to 24 hours, then manual review. Never turn such a payment into `failed` by time alone.
- Without a reference: `failed` 60 minutes after creation. After that, never verify for this attempt: a late callback is ignored and the money returns.

**Store at creation:** attempt id, environment, `terminalId`, `orderId`, amount in rial, `RefId`, callback URL, creation time.

**Store from the callback, before verify:** `SaleReferenceId`, `ResCode`, `SaleOrderId`, `CardHolderPan`, `FinalAmount`, arrival time. Put a unique index on (`terminalId`, `SaleReferenceId`). Change final states only with compare-and-set, and never call verify for a final attempt. If a later callback brings another reference, append it; do not erase the earlier one.

**`orderId` from a non-numeric id.** Hashing a UUID into 63 bits can collide, so do not derive it. Use a database sequence per terminal (best). Without one: `Date.now() * 1000 + random(0..999)`, below 2^53; on code `41` take a new value. Refund order ids come from the same source. Uniqueness period: NOT DOCUMENTED, so never reuse.

**Hide in logs:** `userPassword`, `userName`, the whole SOAP request, `RefId`, `CardHolderPan`, `CreditCardSaleResponseDetail`, `mobileNo`, `encPan`, `enc`, `additionalData`, `cartItem`.

**Do not copy these from public libraries** (read at the commits in section 14)

- S8, S11: send `bpReversalRequest` on almost any non-zero verify or settle code, including temporary ones; answer `43` ends in an error without settle.
- S8: takes the order id and reference from the callback without comparing them with stored values.
- S9: its inquiry maps every unlisted code to failed.
- S6: checks the verify answer where it means the settle answer.
- S11: builds `localTime` with the month in place of the minutes.

**Decision procedure.** Call it only for attempts without a final result. It repeats verify and does not use inquiry, whose codes per state are not documented. Compiled with `tsc --strict`; 30 mock checks passed. It was never run against the bank. `call` returns `null` for timeout, non-200, Fault or unreadable body (`parseReturn`).

```ts
export type Result = 'paid' | 'already-verified' | 'pending' | 'failed' | 'cancelled' | 'retryable';
export type Op = 'bpVerifyRequest' | 'bpSettleRequest';

export interface Attempt {
  orderId: string;          // decimal string, sent to the bank
  refId: string;            // from bpPayRequest
  amountRial: string;       // decimal string, as sent in bpPayRequest
  createdAtMs: number;
  saleReferenceId?: string; // from the callback; persist BEFORE the first verify
  verified?: boolean;       // set when bpVerifyRequest answered 0 or 43
}

export interface Deps {
  // Return code as a string; null = timeout, non-200, SOAP fault or unreadable body.
  call(op: Op, orderId: string, saleReferenceId: string): Promise<string | null>;
  // Atomic write. false = this SaleReferenceId already belongs to another attempt.
  claim(a: Attempt, saleReferenceId: string): Promise<boolean>;
  markVerified(a: Attempt): Promise<void>;
}

const field = (form: Record<string, string | undefined>, name: string): string =>
  (Object.entries(form).find(([k]) => k.toLowerCase() === name.toLowerCase())?.[1] ?? '').trim();

async function capture(a: Attempt, ref: string, d: Deps): Promise<Result> {
  if (!a.verified) {
    let v = await d.call('bpVerifyRequest', a.orderId, ref);
    if (v === null) v = await d.call('bpVerifyRequest', a.orderId, ref); // guide: call again
    if (v === '45') return 'already-verified';
    if (v === '48') return 'failed';       // reversed, money returned to the card
    if (v !== '0' && v !== '43') return 'retryable';
    a.verified = true;
    await d.markVerified(a);
  }
  const s = await d.call('bpSettleRequest', a.orderId, ref);
  if (s === '0') return 'paid';
  if (s === '45') return 'already-verified';
  if (s === '48') return 'failed';
  return 'retryable';
}

export async function onCallback(
  a: Attempt, form: Record<string, string | undefined>, d: Deps,
): Promise<Result> {
  // Not provably this attempt: change nothing, call nothing.
  if (field(form, 'RefId') !== a.refId || field(form, 'SaleOrderId') !== a.orderId) return 'retryable';

  const resCode = field(form, 'ResCode');
  if (resCode !== '0') {
    // A verify may already be in flight: a later "cancel" must not override it.
    if (a.saleReferenceId) return capture(a, a.saleReferenceId, d);
    if (resCode === '') return 'retryable';
    return resCode === '17' ? 'cancelled' : 'failed'; // no verify is sent, so the bank returns any debit
  }

  // Unsigned value, so it can only be used to REFUSE. Drop this check if the merchant joins a bank discount scheme.
  const final = field(form, 'FinalAmount');
  if (!a.saleReferenceId && final !== '' && final !== '0' && final !== a.amountRial) return 'failed';

  const posted = field(form, 'SaleReferenceId');
  if (!/^[1-9]\d{0,18}$/.test(posted)) return 'retryable';
  const ref = a.verified && a.saleReferenceId ? a.saleReferenceId : posted;
  if (!(await d.claim(a, ref))) return 'retryable'; // alert: reference reused
  a.saleReferenceId = ref;
  return capture(a, ref, d);
}

export const GIVE_UP_WITHOUT_CALLBACK_MS = 60 * 60 * 1000;

export async function poll(
  a: Attempt, d: Deps, nowMs: number, storesCallbackData: boolean,
): Promise<Result> {
  if (a.saleReferenceId) return capture(a, a.saleReferenceId, d);
  if (nowMs - a.createdAtMs < GIVE_UP_WITHOUT_CALLBACK_MS) return 'pending';
  // 'failed' is safe only if "no stored reference" proves that no verify was ever sent.
  return storesCallbackData ? 'failed' : 'retryable';
}

export function toRial(amount: bigint, unit: 'IRR' | 'IRT'): bigint {
  if (amount <= 0n) throw new RangeError('amount must be positive');
  return unit === 'IRT' ? amount * 10n : amount;
}

const esc = (s: string) =>
  s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

// Element order matters: pass the fields in the order of the schema.
export function envelope(op: string, fields: ReadonlyArray<readonly [string, string]>): string {
  const inner = fields.map(([k, v]) => `<${k}>${esc(v)}</${k}>`).join('');
  return '<?xml version="1.0" encoding="utf-8"?>'
    + '<soapenv:Envelope xmlns:soapenv="http://schemas.xmlsoap.org/soap/envelope/"'
    + ' xmlns:int="http://interfaces.core.sw.bps.com/">'
    + `<soapenv:Header/><soapenv:Body><int:${op}>${inner}</int:${op}></soapenv:Body></soapenv:Envelope>`;
}

export function parseReturn(httpStatus: number, body: string): { code: string; value: string } | null {
  if (httpStatus !== 200 || /<(?:[\w-]+:)?Fault[\s>]/.test(body)) return null;
  const m = /<(?:[\w-]+:)?return(?:\s[^>]*)?>([^<]*)<\/(?:[\w-]+:)?return>/.exec(body);
  if (!m) return null;
  const [code = '', ...rest] = (m[1] ?? '').split(',');
  if (!/^\d{1,4}$/.test(code.trim())) return null;
  return { code: code.trim(), value: rest.join(',').trim() };
}
```

## 11. Problems for the consumer

| Consumer assumption | Mellat | Case that fails |
|---|---|---|
| The job has only creation data | Verify, settle and inquiry need `SaleReferenceId` | Verify times out (case 4): the job cannot finish; the money may be verified or auto-settled while the order stays open. |
| `paid` needs an answer that proves the amount | No answer has an amount | Every payment: proof is indirect (section 7). |
| The job can find a payment without a callback | No documented way | Case 3: the customer paid, the bank reverses, the order is lost. |
| One verify step | Verify, then settle | Case 8: "verified, not settled" has no result of its own; use `retryable`. |
| Internal ids are strings | `orderId` is a `long` | UUID and 24-hex ids need a separate stored number. |
| Refund answer is final | `0` is only acceptance | API refund needs a second, undocumented check. |

## 12. Critical facts

Quotes are the shortest proving text. "page" means the fact was read on that page image and no line was copied.

| # | Fact | Status | Shortest quote | Sources |
|---|---|---|---|---|
| 1 | Production endpoint | CONFIRMED | `https://bpm.shaparak.ir/pgwchannel/services/pgw` | S1, S13 |
| 2 | Production payment page | CONFIRMED | `/pgwchannel/startpay.mellat` | S1, S8 |
| 3 | Test endpoint and page | SINGLE-SOURCE | `pgw.dev.bpmellat.ir` | S1 |
| 4 | `RefId` posted to the page | CONFIRMED | `RefId` | S1, S8 |
| 5 | Credential fields | CONFIRMED | `terminalId` | S1, S6 |
| 6 | Field names, types, order | CONFIRMED | `saleReferenceId` | S1, S7 |
| 7 | Body namespace | UNVERIFIED | `http://interfaces.core.sw.bps.com/` | S5, S10, S12 |
| 8 | `SOAPAction` empty | UNVERIFIED | `soapAction=""` | S5, S12 |
| 9 | Response XML wrapper | UNVERIFIED | `<return>0</return>` | S10 |
| 10 | Pay returns `code,RefId` | CONFIRMED | `0, AF82041a2Bf6989c7fF9` | S1, S9 |
| 11 | Unit is rial | UNVERIFIED | `Currency: IRR` | S11, S8, S9, S12 |
| 12 | Amount limits | NOT DOCUMENTED | — | S1–S3, S8–S12 |
| 13 | No call returns the amount | CONFIRMED | `return` | S1, S5 |
| 14 | Reference is bound to the order | NOT DOCUMENTED | — | S1–S3 |
| 15 | `orderId` unique, else `41` | CONFIRMED | «شماره درخواست تکراری است» | S1, S10 |
| 16 | Callback field names | CONFIRMED | `SaleReferenceId` | S1, S8, S10, S12 |
| 17 | Match `RefId` and `SaleOrderId` | CONFIRMED | «دقیقا همان RefId و SaleOrderId» | S1, S6 |
| 18 | `17` = cancelled | CONFIRMED | «کاربر از انجام تراکنش منصرف شده است» | S1, S6, S8 |
| 19 | `FinalAmount` meaning | SINGLE-SOURCE | «طرح تخفیف آنلاین» | S1 |
| 20 | Verify window | CONFLICT | «(20 دقیقه)» / "after 15 minutes" | S1, S2 / S3 |
| 21 | Unverified sale is reversed | SINGLE-SOURCE | «وجه به حساب دارنده کارت برگشت داده می شود» | S1, S2 |
| 22 | Settle follows verify | CONFIRMED | `bpSettleRequest` | S1, S8, S10 |
| 23 | Fate of an unsettled payment | CONFLICT | «180 دقیقه» / «settle نشود واریز نخواهد شد» | S1 |
| 24 | `43` = already verified, success | CONFIRMED | «قبلا درخواست Verify داده شده است» | S1, S10 |
| 25 | `45` = already settled, success | CONFIRMED | «تراکنش Settle شده است» | S1, S10 |
| 26 | `48` = reversed, money returned | SINGLE-SOURCE | «وجه آن به دارنده عودت داده شده است» | S2 |
| 27 | Inquiry needs `saleReferenceId` | CONFIRMED | `saleReferenceId` | S1, S5 |
| 28 | Inquiry code per state | NOT DOCUMENTED | — | S1–S3 |
| 29 | Recovery without callback | NOT DOCUMENTED | `bpSaleReferenceIdRequest` (WSDL only) | S5, S6, S7 |
| 30 | Reversal window | CONFLICT | «3 ساعت» / "2 hours" | S1, S2 / S3 |
| 31 | Reversal is full only | CONFIRMED | no amount field | S1, S5 |
| 32 | Refund rules, `0` = accepted only | SINGLE-SOURCE | page 25–26 | S1 |
| 33 | IP registration | SINGLE-SOURCE | page 13 | S1 |
| 34 | `Referer` required | SINGLE-SOURCE | «فیلد اجباری Referer» | S1, S2 |
| 35 | Callback on registered domain | CONFIRMED | «دامنه ثبت شده» | S1, S8 |
| 36 | Page lifetime | NOT DOCUMENTED | — | S1–S3 |
| 37 | Newer codes (`20`, `26`–`30`, `36`–`39` …) | SINGLE-SOURCE | page 36–38 | S1 |

## 13. Open items

Most harmful first. Run commands yourself, against the **test** environment. This helper builds the request:

```bash
# Set TID, BPUSER, BPPASS in the environment (XML-escape & and < in them).
# The values are visible in the process list while curl runs.
BP_URL=https://pgw.dev.bpmellat.ir/pgwchannel/services/pgw
bp() {  # bp <operation> <fields after userPassword>
  curl -sS -i --max-time 30 "$BP_URL" \
    -H 'Content-Type: text/xml; charset=utf-8' -H 'SOAPAction: ""' \
    --data-binary "<soapenv:Envelope xmlns:soapenv=\"http://schemas.xmlsoap.org/soap/envelope/\" xmlns:int=\"http://interfaces.core.sw.bps.com/\"><soapenv:Header/><soapenv:Body><int:$1><terminalId>$TID</terminalId><userName>$BPUSER</userName><userPassword>$BPPASS</userPassword>$2</int:$1></soapenv:Body></soapenv:Envelope>"
}
```

**1. Is `saleReferenceId` bound to `saleOrderId`?** (NOT DOCUMENTED) Default: do not go live before this test. Pay order A in the test page and do not verify it. Create order B and do not pay it. Within 15 minutes:

```bash
bp bpVerifyRequest "<orderId>ORDER_B</orderId><saleOrderId>ORDER_B</saleOrderId><saleReferenceId>REF_OF_A</saleReferenceId>"
```

It must not return `0` or `43`. If it does, the adapter cannot be used as designed.

**2. Currency unit** (UNVERIFIED). Default: send rial. Test B: before launch, pay 10,000 in production and check that the card statement shows 10,000 rial.
> واحد پارامتر `amount` در `bpPayRequest` و `refundAmount` در `bpRefundRequest` ریال است؟ حداقل و حداکثر مجاز هر تراکنش برای پایانه‌ی ما چقدر است؟

**3. Verify window** (CONFLICT). Default: 15 minutes.
> مهلت `bpVerifyRequest` بعد از تراکنش موفق ۲۰ دقیقه است یا ۱۵ دقیقه؟

**4. Unsettled payments** (CONFLICT: S1 p.21 says the company settles after 180 minutes, 360 with `SettleTime`; p.23 says an unsettled payment is not deposited). Default: always settle, record `paid` only after it.
> اگر تراکنش verify شود ولی `bpSettleRequest` ارسال نشود، وجه بعد از چند ساعت خودکار واریز می‌شود یا به دارنده کارت برمی‌گردد؟

**5. Money of an unverified sale** (SINGLE-SOURCE; the `cancelled` and `failed` mappings depend on it, as does the meaning of `48`). Default: as documented. Test: pay, do not verify, wait 25 minutes, then

```bash
bp bpVerifyRequest "<orderId>ORDER</orderId><saleOrderId>ORDER</saleOrderId><saleReferenceId>REF</saleReferenceId>"
```

Expect `48`, and check that the test card was credited.

**6. Recovery without a callback** (NOT DOCUMENTED). The WSDL has an undocumented `bpSaleReferenceIdRequest(terminalId, userName, userPassword, orderId, saleOrderId)`. Default: do not rely on it.

```bash
bp bpSaleReferenceIdRequest "<orderId>ORDER</orderId><saleOrderId>ORDER</saleOrderId>"
```

> آیا `bpSaleReferenceIdRequest` برای پذیرنده مجاز و پشتیبانی‌شده است؟ خروجی آن چیست؟ اگر callback نرسد، چطور `SaleReferenceId` را بازیابی کنیم؟

**7. Inquiry codes** (NOT DOCUMENTED). Default: decide from verify and settle answers. Run this after each state (paid, verified, settled, reversed) and note the codes:

```bash
bp bpInquiryRequest "<orderId>ORDER</orderId><saleOrderId>ORDER</saleOrderId><saleReferenceId>REF</saleReferenceId>"
```

**8. Reversal window** (CONFLICT). Default: within 2 hours, same day, before settle.
> مهلت دقیق `bpReversalRequest` چقدر است و مبدأ آن پرداخت است یا verify؟

**9. Namespace, `SOAPAction`, response wrapper** (UNVERIFIED). Default: as in section 4; a wrong value gives a Fault, which is `retryable`. From a host that can reach the bank:

```bash
curl -sS --max-time 60 'https://bpm.shaparak.ir/pgwchannel/services/pgw?wsdl'
curl -sS --max-time 60 'https://bpm.shaparak.ir/pgwchannel/services/pgw?wsdl=IPaymentGateway.wsdl'
```

**10. Test environment** (URLs SINGLE-SOURCE, access NOT DOCUMENTED).
> برای محیط تست `pgw.dev.bpmellat.ir` چه اطلاعاتی (ترمینال، کاربر، IP، دامنه، کارت تست) لازم است و چطور دریافت می‌شود؟

**11. `FinalAmount`** (SINGLE-SOURCE). Default: a different value is refused.
> در طرح تخفیف آنلاین، `FinalAmount` با `amount` فرق دارد؟ مبلغ واریزی به پذیرنده کدام است؟

**12. Refund** (SINGLE-SOURCE). Default: refund by hand.
> مستند وب‌سرویس استعلام Refund (`bpRefundInquiryRequest`) و کدهای وضعیت آن را ارسال کنید.

**13. IP registration and `Referer`** (SINGLE-SOURCE). Default: do both as written.
> برای ثبت IP سرور و دامنه چه درخواستی لازم است؟ کنترل `Referer` دقیقاً روی دامنه است یا زیردامنه‌ها هم مجازند؟

**14. Page lifetime** (NOT DOCUMENTED). Default: give up after 60 minutes.
> صفحه پرداخت (`RefId`) چند دقیقه معتبر است؟

**15. Newer result codes** (SINGLE-SOURCE). Default: the table in section 6; none of them is treated as success.

## 14. Sources

All accessed 2026-12-31. A = provider document, C = independent code.

| Id | URL | Title / publisher | Version / date / commit | Grade |
|---|---|---|---|---|
| S1 | https://www.scribd.com/document/1001735011/Mellat-PGW-Tech-Doc-Ver-1-39-Fa | درگاه پرداخت اینترنتی بانک ملت – راهنمای کاربران: شرح توابع و متدها / Behpardakht (copy on Scribd) | 1.39, آذر 1404, 38 pages | A |
| S2 | https://sepidan.net/sites/default/files/content/gateways/behpardakht-implementation-ipg-fa-1403.pdf | دروازه پرداخت اینترنتی، راهنمای کاربران / Behpardakht (copy) | 1.29, تیر 1402, 31 pages | A |
| S3 | https://sepidan.net/sites/default/files/content/gateways/Mellat_PGW_User_Manual_English_Ver%201.0.pdf | Mellat PGW User Manual, English / Behpardakht (copy) | 1.0, August 2010 | A |
| S4 | https://sepidan.net/sites/default/files/content/gateways/mellat_pgw_tech%20doc_ver%201.15_fa.pdf | Persian guide (only contents and address pages read) | 1.15, خرداد 1398 | A |
| S5 | https://github.com/odises/nopPlugins/blob/5bc9a008d36a397c55e009cc3c97d4b8c8ef869b/Payments/v3.8/mellat/src/Nop.Plugin.Payments.Mellat/Web%20References/Bpm.Mellat/IPaymentGateway.wsdl | copy of the bank WSDL | 5bc9a00, 2016-09-11 | C |
| S6 | https://github.com/honamic/PayMaster/tree/6c6e9ca190e19c736ca524de2236156c89fd628c/src/PaymentProvider/Behpardakht | .NET client generated from the WSDL, and provider class | 6c6e9ca, 2026-07-21 | C |
| S7 | https://github.com/omidashouri/edu-imi-ws/tree/48789c8afbdd6c0be1f90c88729ef53848bb3ae8/edu-imi-data/src/main/java/edu/imi/ir/eduimiws/models/wsdl/mellat | Java classes generated from the WSDL | 48789c8, 2025-04-05 | C |
| S8 | https://github.com/shetabit/multipay/blob/059df38613a2b2705049891e39a4e4e18c903fe0/src/Drivers/Behpardakht/Behpardakht.php | multipay driver | 059df38, 2026-12-27 | C |
| S9 | https://github.com/amiranmanesh/payvand/tree/621c9896be52a3da69d4f8a662edd8d422a4f87d/gateway/mellat | payvand gateway | 621c989, 2026-11-05 | C |
| S10 | https://github.com/Sina-Soltani/Parbad/tree/92fea84ab90350460e4a726f41eabfcc6a0f4921/src/Parbad | Parbad gateway and tests | 92fea84, 2026-12-04 | C |
| S11 | https://github.com/alitnk/monopay/tree/ba8881ba08c1524f549ee301c34acd442b5ec8af/packages/monopay/src/drivers/behpardakht | monopay driver | ba8881b, 2024-09-13 | C |
| S12 | https://github.com/wordpress-parsi/wp-parsidate/blob/56d27a4c60371c5fa400c26efddc594f6036ecff/inc/App/Integration/WooCommerce/wc-gateways/wpp-mellat-gateway.php | WordPress WooCommerce gateway (Parsidate) | 56d27a4, 2026-12-23 | C |
| S13 | https://github.com/shiralizadeh/OnlineStore/blob/acef718ada25cbc761272bc1c314b265b01ca283/OnlineStore.Website/Service%20References/BankMellat/PaymentGatewayImplService.wsdl | copy of the bank service WSDL | acef718, 2020-05-30 | C |

**Not opened or not used**

- The bank's production and test WSDL: did not load.
- `behpardakht.com`: not reachable. No code published by the provider was found, so there is no grade B source.
- The GitHub organisation named `behpardakht`: its repositories could not be listed here; its link to the company is unverified.
- The refund inquiry document: not found. The general and refund manuals listed on sepidan.net: not opened.
- One repository with seemingly generated comments (`amir-drn/kosarnoortoos`): read, not used as evidence.
- `docs/research/payment-gateways/behpardakht.md` in `gecut/nexload-sdk` appeared in a code search. Not opened, because the request excluded repositories of yours.
