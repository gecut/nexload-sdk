# Zarinpal integration report

Provider: Zarinpal (زرین‌پال). All sources accessed 2026-12-31. No Zarinpal API was called and no credential was used to produce this report.

**Scope and reading choices**

- Covered: the hosted card gateway, REST `v4` (`request`, `StartPay`, `verify`, `inquiry`, `unVerified`, `reverse`).
- Left out: split payments (`wages`), checkout cart (`cart_data`), card restriction, referrer programme, fee calculator, payout services.
- Source ids: `S` = graded A, B or C; `L` = lead. Section 14 lists them.
- A fact is CONFIRMED when a Zarinpal document agrees with Zarinpal's code or an independent integration. Two pages of the same documentation site do not confirm each other.
- "The six results" for a reversal describe the reversal request, not the payment: `paid` = money sent back, `failed` = rejected, nothing moved, `retryable` = unknown.

---

## 1. Verdict

**READY WITH LIMITS**

- Buildable now: create, redirect, GET callback, verify, inquiry, unverified-list recovery, reversal within 30 minutes.
- Not documented: the length of the verify window; the body of the "already verified" answer; payment page lifetime; inquiry retention.
- Conflicts: minimum amount; unit read by verify after a toman create; availability of API refund.
- Safe defaults: always create in IRR with `metadata.auto_verify=false`; verify at once; trust nothing in the callback; never report `paid` without code 100.
- Deployment needs: callback on the registered domain, redirect with a referrer, server IP set for reversal.

## 2. Flow

| # | Step | Deadline |
|---|---|---|
| 1 | Server stores the attempt: id, amount in IRR, creation time. | none |
| 2 | Server calls `request.json` with `currency: "IRR"`, `metadata.auto_verify: false`, `callback_url: https://merchant.example/payment/callback/<attemptId>`. | none |
| 3 | Server stores `data.authority`. Only after this write may the browser leave. | before redirect |
| 4 | Browser opens `https://payment.zarinpal.com/pg/StartPay/{authority}` from a page on the registered domain. | page lifetime NOT DOCUMENTED (lead: 15 minutes [L5]) |
| 5 | Customer pays or cancels. | same |
| 6 | Zarinpal sends the browser to `callback_url?Authority=…&Status=OK\|NOK` (GET). | none stated |
| 7 | Server finds the attempt by the path, checks `Authority` against the stored one, and for `OK` calls `verify.json` with the stored amount. | verify window NOT DOCUMENTED (lead: about 15 minutes [L2]). Verify at once. |
| 8 | `data.code=100` → `paid`. `101` → `already-verified`. | — |
| 9 | Background job calls `inquiry.json`; on `PAID` or `VERIFIED` it calls verify. | every minute for the first 15 minutes (section 10) |

With `auto_verify=false`, an unverified payment goes back to the buyer [S6, SINGLE-SOURCE]. There is no settle call: the documented cycle ends at verify [S1+S13, CONFIRMED].

## 3. Environments and credentials

| Use | Base URL | Status |
|---|---|---|
| Production API and payment page | `https://payment.zarinpal.com` | [S1+S13+S14, CONFIRMED] |
| Sandbox | `https://sandbox.zarinpal.com` (same paths) | [S3+S13+S14, CONFIRMED] |
| GraphQL (optional: session details, refunds) | `https://next.zarinpal.com/api/v4/graphql` | [S10, SINGLE-SOURCE] |

- Current API version: `v4`, path `/pg/v4/payment/`. The documentation shows no version number, date or changelog.
- Superseded: host `api.zarinpal.com` and page `https://www.zarinpal.com/pg/StartPay/`, shown in the older documentation [S20] and still used by a provider sample [S15] and some libraries [S19]. S18 mixes the old API host with the new page host. Use `payment.zarinpal.com` for both.

| Credential | Format | Secret | Used by | Test value |
|---|---|---|---|---|
| `merchant_id` | 36-character UUID [S1+S13, CONFIRMED] | yes | every REST call, in the JSON body | any UUID on the sandbox [S3, SINGLE-SOURCE] |
| Access token (optional) | OAuth; client id and secret come from support; token from `POST https://next.zarinpal.com/api/oauth/token` [S11] | yes | GraphQL only | none |

Sandbox authorities start with `S`, production ones with `A` [S3+S13, CONFIRMED]. Never mix them across environments.

**Merchant setup**

1. Get an active gateway and its `merchant_id` [codes −11, −15: S2].
2. Register the site domain. The callback URL must be on it (code −14) [S2+L4, SINGLE-SOURCE].
3. Redirect from a page on that domain and let the browser send a referrer (code −18) [S2, SINGLE-SOURCE]. Zarinpal's blog says an empty referrer stops the payment and that `<meta name="referrer" content="origin">` is enough; `noreferrer` and `no-referrer` break it [L3, UNVERIFIED].
4. Set the server IP in the gateway settings if you use reversal (code −62) [S4+S2, SINGLE-SOURCE]. Whether `request` and `verify` are restricted by IP is NOT DOCUMENTED; the text of code −10 mentions the IP address [S2].
5. User verification level: code −16 refers to accounts below the silver level [S2, SINGLE-SOURCE].
6. The panel has an automatic-verification setting; the request field `metadata.auto_verify` overrides it [S6, SINGLE-SOURCE].

Access from Iran only: NOT DOCUMENTED (looked in S1–S8, S13, S14).

## 4. Operations

**Common rules.** `POST`, headers `Content-Type: application/json` and `Accept: application/json`, no auth header [S1, SINGLE-SOURCE]. A response has `data` and `errors`, and their shapes vary:

| Case | `data` | `errors` | Seen in |
|---|---|---|---|
| success | object | `[]` | [S1], [S4], [S7] |
| business error | `{}` or `[]` | object `{code, message, validations}` | [S4] (`{}`), [S19] (`[]`) |
| invalid authority on inquiry | absent | object `{"authority": ["Invalid authority.", "-54"]}`, plus top-level `message` | [S7] |

HTTP status of business and malformed-request errors is NOT DOCUMENTED. The provider's PHP SDK reads the error body on non-200 answers [S14]. Parse the body whatever the status.

In the raw exchanges, bodies are copied from the source and the HTTP framing is assembled. Blocks marked **CONSTRUCTED** are not from a source.

### 4.1 Create payment

`POST https://payment.zarinpal.com/pg/v4/payment/request.json` [S1+S13, CONFIRMED]

| Request field | Type | Required | Notes |
|---|---|---|---|
| `merchant_id` | string, 36 | yes | |
| `amount` | integer | yes | unit set by `currency` |
| `currency` | string | no | `IRR` or `IRT` [S1+S5, S14, CONFIRMED]. Send `IRR`. |
| `description` | string | yes | at most 500 characters [S2, code −9 sub 3] |
| `callback_url` | string | yes | on the registered domain |
| `referrer_id` | string | no | do not send. S1 shows it at the top level, S14 puts it in `metadata`. |
| `metadata` | object | no | `mobile`, `email`, `order_id` [S1]; `auto_verify` boolean [S6] |

Length limits of `callback_url`, `order_id` and `email` are NOT DOCUMENTED (S1, S2, S13). The Node SDK expects `mobile` as `09XXXXXXXXX` [S13].

| Response field (`data`) | Type | Notes |
|---|---|---|
| `code` | integer | 100 = created |
| `message` | string | `Success` |
| `authority` | string, 36 characters | payment identifier [S1+S13, CONFIRMED] |
| `fee_type`, `fee` | string, integer | |

Request (**CONSTRUCTED** from the fields of S1 and S6):

```http
POST /pg/v4/payment/request.json HTTP/1.1
Host: payment.zarinpal.com
Content-Type: application/json
Accept: application/json

{"merchant_id":"<MERCHANT_ID>","amount":100000,"currency":"IRR",
 "description":"Order 1234","callback_url":"https://merchant.example/payment/callback/<attemptId>",
 "metadata":{"auto_verify":false,"order_id":"<attemptId>"}}
```

Success [S1]:

```json
{"data":{"code":100,"message":"Success","authority":"A0000000000000000000000000000wwOGYpd","fee_type":"Merchant","fee":100},"errors":[]}
```

Error (**CONSTRUCTED**; shape assumed from S4, HTTP status unknown):

```json
{"data":[],"errors":{"code":-9,"message":"Validation error","validations":[]}}
```

- Repeated call: whether the same `order_id` returns the same authority is NOT DOCUMENTED. Treat every call as a new payment. A lost answer is harmless, because that authority was never shown to the buyer.
- Deadline: none.

### 4.2 Redirect

`GET https://payment.zarinpal.com/pg/StartPay/{authority}` [S1+S13, CONFIRMED]. A link or HTTP redirect from the registered domain. No body.

### 4.3 Verify

`POST https://payment.zarinpal.com/pg/v4/payment/verify.json` [S1+S13, CONFIRMED]

| Request field | Type | Notes |
|---|---|---|
| `merchant_id` | string | |
| `amount` | integer, rial | the same amount as at creation |
| `authority` | string | |

| Response field (`data`) | Type | Notes |
|---|---|---|
| `code` | integer | 100 or 101 |
| `ref_id` | integer | bank-side reference for the customer. Maximum size NOT DOCUMENTED; store as a string. |
| `card_pan` | string | masked |
| `card_hash` | string | SHA-256 of the card |
| `fee_type`, `fee` | string, integer | |

**The response has no amount field** [S1+S17, CONFIRMED].

Request [S1, body from the provider's cURL sample]:

```json
{"merchant_id":"xxxxxxxx-xxxx-xxxx-xxxx-xxxxxxxxxxxx","amount":"1000","authority":"A0000000000000000000000000000wwOGYpd"}
```

Success [S1]:

```json
{"data":{"code":100,"message":"Verified","card_hash":"1EBE3EBEBE35C7EC0F8D6EE4F2F859107A87822CA179BC9528767EA7B5489B69","card_pan":"502229******5995","ref_id":201,"fee_type":"Merchant","fee":0},"errors":[]}
```

Error (**CONSTRUCTED**; code and message from S2, shape from S4):

```json
{"data":[],"errors":{"code":-50,"message":"Session is not valid, amounts values is not the same.","validations":[]}}
```

- Repeated call: code 100 once, then 101 every time [S1+S17+S18, CONFIRMED]. What else a 101 answer contains, and whether it checks `amount` again, is NOT DOCUMENTED.
- Concurrent calls: whether exactly one caller gets 100 is NOT DOCUMENTED.
- Deadline with `auto_verify=false`: the documentation says "in the set time" and gives no number [S6, NOT DOCUMENTED]. A 2021 blog post says about 15 minutes [L2, UNVERIFIED].
- With `auto_verify=true` Zarinpal verifies with the bank itself, so there is no merchant window, and the merchant need not call verify [S6, SINGLE-SOURCE]. A 2025 blog post says merchants still call it [L1, UNVERIFIED]; what code it then returns is NOT DOCUMENTED. This adapter must not use that mode: the money would be captured without your amount check.

### 4.4 Inquiry

`POST https://payment.zarinpal.com/pg/v4/payment/inquiry.json` [S7+S13, CONFIRMED]. Request: `merchant_id`, `authority`. Response `data`: `status`, `code`, `message`. **No amount, no `ref_id`** [S7, SINGLE-SOURCE].

| `status` | Original meaning [S7] |
|---|---|
| `VERIFIED` | وریفای شده |
| `PAID` | پرداخت شده (وریفای نشده) |
| `IN_BANK` | درحال پرداخت |
| `FAILED` | ناموفق (تکمیل نشده) |
| `REVERSED` | تراکنش ریورس شده |

Status names [S7+S18, CONFIRMED]. `PAID` still needs a verify: it is defined as paid and not verified [S7, SINGLE-SOURCE]. Zarinpal says never to use inquiry in place of verify [S7].

Success [S7]:

```json
{"data":{"status":"PAID","code":100,"message":"Success"},"errors":[]}
```

Error [S7]:

```json
{"message":"Invalid authority","errors":{"authority":["Invalid authority.","-54"]}}
```

- Repeated call: read-only.
- How long a payment stays queryable: NOT DOCUMENTED.
- Which status a payment has before the buyer presses pay, or after the page expires: NOT DOCUMENTED.

### 4.5 Unverified list

`POST https://payment.zarinpal.com/pg/v4/payment/unVerified.json` [S8+S13, CONFIRMED]. Request: `merchant_id`. Lists payments that are paid and not verified, at most the last 100 [S8, SINGLE-SOURCE].

Response (**CONSTRUCTED** from the field list of S8; note that `code` is a string here):

```json
{"data":{"code":"100","message":"Success","authorities":[
  {"authority":"A0000000000000000000000000000wwOGYpd","amount":100000,
   "callback_url":"https://merchant.example/payment/callback/<attemptId>",
   "referer":"https://merchant.example/","date":"<date>"}]},"errors":[]}
```

Because `callback_url` contains the attempt id, this list can restore a lost authority. The unit of `amount` here is NOT DOCUMENTED. Error answer: not shown in the source.

### 4.6 Reversal

`POST https://payment.zarinpal.com/pg/v4/payment/reverse.json` [S4+S13, CONFIRMED]. Request: `merchant_id`, `authority`. Full amount only. No fee [S4].

Success [S4]:

```json
{"data":{"code":100,"message":"Reversed"},"errors":[]}
```

Error [S4]:

```json
{"data":{},"errors":{"message":"Session can not be reversed with bank.","code":-60,"validations":[]}}
```

- Deadline: successful payments, at most 30 minutes after payment [S4+S2, SINGLE-SOURCE].
- Repeated call: code −61 covers "not successful or already reversed" [S2, SINGLE-SOURCE]. No double return is described.
- Server IP must be set, else −62.

## 5. Callback

`GET <callback_url>?Authority=<authority>&Status=OK|NOK` [S1+S16, CONFIRMED]

| Case | `Authority` | `Status` |
|---|---|---|
| success | yes | `OK` |
| cancelled by buyer | yes | `NOK` |
| failed | yes | `NOK` |

Example [S1]: `http://www.yoursite.ir/?Authority=A0000000000000000000000000000wwOGYpd&Status=OK`

- `Authority` identifies the payment. The path identifies your attempt. Require both to match your stored row. The provider's WooCommerce plugin added this check in 5.1.2 as a security fix [S16].
- There is no signature (NOT DOCUMENTED: S1, S6, S13, S14). Anyone who knows the URL and authority, including the buyer, can send either status.
- `Status=OK` is only a reason to verify. `NOK` cannot separate cancel from failure [S1].

## 6. Code map

### Request (`request.json`)

A failed create moves no money. "failed" here means this attempt cannot continue.

| Code | Original message [S2] | Meaning | Result |
|---|---|---|---|
| 100 | Success | created | `pending` |
| −9 | Validation error | −1 merchant_id, −2 callback_url, −3 description missing or over 500, −4 amount outside limits, −5 referrer_id | `failed` |
| −10 | Terminal is not valid, please check merchant_id or ip address. | wrong id or IP | `failed` + alert |
| −11 | Terminal is not active, please contact our support team. | | `failed` + alert |
| −12 | Too many attempts, please try again later. | rate limit | `retryable` |
| −13 | terminal limit reached. | | `failed` + alert |
| −14 | The callback URL domain does not match the registered terminal domain. | | `failed` + alert |
| −15 | Terminal user is suspend : (please contact our support team). | | `failed` + alert |
| −16 | Terminal user level is not valid : ( please contact our support team). | below silver level | `failed` + alert |
| −17 | Terminal user level is not valid : ( please contact our support team). | blue-level limit | `failed` + alert |
| −18 | The referrer address does not match the registered domain. | | `failed` + alert |
| −19 | Terminal user transactions are banned. | | `failed` + alert |
| −40 | Invalid extra params, expire_in is not valid. | | `failed` |
| −41 | Maximum amount is 100,000,000 tomans. | amount too high | `failed` |

### Verify (`verify.json`)

A payment may exist, so configuration errors stay open.

| Code | Original message [S2] | Meaning | Result |
|---|---|---|---|
| 100 | Success / Verified | verified now | `paid` |
| 101 | Verified (تراکنش وریفای شده است.) | verified earlier | `already-verified` |
| −50 | Session is not valid, amounts values is not the same. | amount mismatch [S2+S17, CONFIRMED] | `retryable` + alert, never `paid` |
| −51 | Session is not valid, session is not active paid try. (پرداخت ناموفق) | no successful payment try | `pending`; `failed` after 60 minutes |
| −52 | Oops!!, please contact our support team | unexpected error | `retryable` |
| −53 | Session is not this merchant_id session | wrong merchant_id | `retryable` + alert |
| −54 | Invalid authority. | unknown authority, or wrong environment | `retryable` + alert |
| −55 | manual payment request not found. | | `retryable` |
| −9 … −19 | as above | configuration or rate problem | `retryable` + alert |

### Inquiry (`inquiry.json`)

| Answer | Result |
|---|---|
| `VERIFIED` | call verify → `already-verified` |
| `PAID` | call verify |
| `IN_BANK` | `pending`; `failed` after 24 hours |
| `FAILED` | `pending`; `failed` after 60 minutes |
| `REVERSED` | `failed` (money returned) |
| any error | `retryable` |

### Reversal (`reverse.json`)

| Code | Original message [S2] | Result |
|---|---|---|
| 100 | Reversed | `paid` (sent back) |
| −60 | Session can not be reversed with bank. | `failed` |
| −61 | Session is not in success status. | `failed`; check inquiry for `REVERSED` |
| −62 | Terminal ip limit must be active. | `failed` + alert |
| −63 | Maximum time for reverse this session is expired. | `failed` |

### All operations

| Case | Result |
|---|---|
| unknown code or status | `retryable` + log |
| HTTP 5xx without a readable body | `retryable` |
| timeout or connection error | `retryable` |
| body is not JSON or has no usable code | `retryable` |

The "after 60 minutes" and "after 24 hours" limits are recommendations of this report, not provider rules. They are money-safe because unverified money returns to the buyer [S6].

## 7. Money

| Operation | Unit | Status |
|---|---|---|
| `request.amount` | per `currency`: `IRR` or `IRT` | [S1+S14, CONFIRMED] |
| `request.amount` without `currency` | rial | [S9, SINGLE-SOURCE] |
| `verify.amount` after an IRR create | rial | [S1+S17, CONFIRMED] |
| `verify.amount` after an IRT create | **CONFLICT**: S1 says rial; S18 sends the creation unit | do not create in IRT |
| `unVerified.amount` | NOT DOCUMENTED | |
| `inquiry`, `reverse` | no amount | |

**Limits**

- Maximum: 100,000,000 toman = 1,000,000,000 IRR (code −41) [S2, SINGLE-SOURCE]. Your gateway or bank card limit can be lower.
- Minimum: **CONFLICT**. The provider's Node SDK rejects less than 1,000 [S13]; its SDK documentation says 10,000 rial [S9]. Neither page is dated against the other. Enforce **10,000 IRR**.

**Proving the paid amount.** Verify does not return it. You send the stored amount, and Zarinpal answers −50 if it differs from the payment [S2+S17, CONFIRMED]. So code 100 to a request carrying your stored amount is the proof. Code 101 alone is not documented to prove anything.

Fees: if the buyer pays the fee, the provider's plugin raises the requested amount first and verifies that same raised amount [S16]. Always verify exactly the amount you sent to `request`.

## 8. Scenarios

| # | Case | Zarinpal answers | Adapter does |
|---|---|---|---|
| 1 | Success, callback, verify | `OK`, then code 100 | `paid`; store `ref_id` |
| 2 | Buyer cancels | `Status=NOK` | check the authority, call inquiry: `FAILED` or `REVERSED` → `cancelled`; anything else → `pending` |
| 3 | Paid, no callback | inquiry `PAID` | job calls verify with stored amount → `paid`. Authority and amount were stored at creation, so nothing from the callback is needed. |
| 4 | Verify times out after processing | retry gives 101 | return `already-verified`. Your first request carried the stored amount; see section 11, item 2. |
| 5 | Two callbacks or parallel verifies | one 100, others 101 (parallel behaviour NOT DOCUMENTED) | lock per attempt; 101 never creates a second credit |
| 6 | Forged callback, or another payment's authority | — | authority differs from the stored one → change nothing. Matching authority with forged `OK` → verify fails (−51). Forged `NOK` → inquiry decides. |
| 7 | Different amount, or none | −50; verify never returns an amount | never `paid` on −50; alert; check the unit conversion |
| 8 | Settle fails | there is no settle step | — |
| 9 | Job asks while buyer is on the page | `IN_BANK`, possibly `FAILED` (NOT DOCUMENTED) | `pending`; do not close before 60 minutes; do not call verify unless `PAID` |
| 10 | Job asks after the deadline | NOT DOCUMENTED; expected `FAILED` or `REVERSED` | if `PAID` still try verify (100 → `paid`); otherwise apply the age limits |

## 9. Reversal and refund

| Operation | Allowed state | Deadline | Amount | Repeated call |
|---|---|---|---|---|
| `reverse.json` | successful payment | 30 minutes after payment | full | −61, no second return described |
| GraphQL `AddRefund` | **CONFLICT**, see below | NOT DOCUMENTED | partial possible by its `amount` field | NOT DOCUMENTED |

**API refund conflict.** The provider's SDKs define `AddRefund(session_id, amount, description, method: PAYA|CARD, reason)` and `GetRefund` [S13, S14]. The refund documentation pages redirect to the home page. The provider's WooCommerce plugin 5.1.2, which is newer, is released with "remove refunds" [S16], and its changelog says the method is no longer offered. Recommendation: **do not implement API refund**; refund by hand in the panel. A wrong automatic refund cannot be undone.

## 10. Adapter recommendations

**Create**: always `currency: "IRR"`, `metadata.auto_verify: false`, `metadata.order_id: <attemptId>`, amount between 10,000 and 1,000,000,000.

**Timeouts and retries**

- HTTP timeout 15 seconds (the value of the provider's plugin [S16]).
- After an unknown verify result: retry after 5 s, 20 s, then every minute.
- Background job: every minute until the attempt is 15 minutes old, every 5 minutes until 60 minutes, then hourly.
- Give up: `FAILED` or −51 after 60 minutes; `IN_BANK` after 24 hours. Errors and timeouts are never converted to `failed` automatically; after 24 hours send them to a person.
- Once a minute (or each job run), call `unVerified.json` and match `callback_url` to open attempts.

**Store at creation**: attempt id, amount in IRR, `authority`, environment, merchant_id reference, creation time.
**Store from the callback**: `Status`, `Authority` (audit only; not needed for recovery).
**Store after verify**: `code`, `ref_id` as string, `card_pan`, `card_hash`, `fee`, `fee_type`, time of the first verify call.
**Hide in logs**: `merchant_id`, access token, `card_pan`, `card_hash`, `mobile`, `email`.

**Decision procedure**

```ts
type Result = 'paid' | 'already-verified' | 'pending' | 'failed' | 'cancelled' | 'retryable';

const CLOSE_AFTER = 60 * 60_000;       // FAILED / -51
const BANK_CLOSE_AFTER = 24 * 3600_000; // IN_BANK

function codeOf(body: any): number | undefined {
  const d = body?.data;
  if (d && !Array.isArray(d) && d.code !== undefined) return Number(d.code);
  const e = body?.errors;
  if (e?.code !== undefined) return Number(e.code);
  // {"errors":{"authority":["Invalid authority.","-54"]}}
  return Object.values(e ?? {}).flat().map(Number).find((n) => Number.isInteger(n) && n < 0);
}

// post() throws on timeout, connection error and non-JSON body; it does not throw on 4xx with JSON
async function verify(a: Attempt): Promise<Result> {
  let body: any;
  try {
    body = await post('/pg/v4/payment/verify.json',
      { merchant_id, amount: a.amountIrr, authority: a.authority });
  } catch { return 'retryable'; }
  const code = codeOf(body);
  if (code === 100 && body.data?.ref_id != null) return 'paid';
  if (code === 101) return 'already-verified';
  if (code === -51) return age(a) > CLOSE_AFTER ? 'failed' : 'pending';
  if (code === -50) alertOperator(a, body);
  return 'retryable';
}

async function inquiryStatus(a: Attempt): Promise<string | undefined> {
  try {
    const body = await post('/pg/v4/payment/inquiry.json', { merchant_id, authority: a.authority });
    return codeOf(body) === 100 ? body.data.status : undefined;
  } catch { return undefined; }
}

async function check(a: Attempt): Promise<Result> {          // background job
  switch (await inquiryStatus(a)) {
    case 'PAID':
    case 'VERIFIED': return verify(a);
    case 'IN_BANK': return age(a) > BANK_CLOSE_AFTER ? 'failed' : 'pending';
    case 'FAILED': return age(a) > CLOSE_AFTER ? 'failed' : 'pending';
    case 'REVERSED': return 'failed';
    default: return 'retryable';
  }
}

async function callback(a: Attempt, q: { Authority?: string; Status?: string }): Promise<Result> {
  if (q.Authority !== a.authority) return 'retryable';       // change nothing
  if (q.Status === 'OK') return verify(a);
  const s = await inquiryStatus(a);
  return s === 'FAILED' || s === 'REVERSED' ? 'cancelled' : 'pending';
}
```

## 11. Problems for the consumer

1. **"Paid only when the answer proves the amount."** No answer contains the amount. The proof is indirect: code 100 for the amount you sent. If the consumer demands an amount field, this provider does not fit without the GraphQL session query.
2. **Lost verify answer.** The next answer is 101, whose content is undocumented. Case: verify succeeds, the response is lost, the order stays `already-verified` and never `paid`. Under `auto_verify=false`, where only this adapter verifies and always with the stored amount, a 101 follows your own successful call; accepting it as `paid` is a decision for the owner of the consumer. The alternative is a GraphQL `Session` query, which returns the amount in rial [S12] but needs a second credential.
3. **Short, unknown verify window.** A background job that runs hourly would lose paid orders (the money returns to the buyer).
4. **Cancel and failure look the same**, and inquiry adds only `FAILED`. `cancelled` really means "cancelled or failed".
5. **One domain per gateway.** `https://merchant.example` must be the registered domain (code −14). Several installations on different domains need separate gateways.
6. **Refund.** No dependable API; reversal only for 30 minutes.

## 12. Critical facts

| # | Fact | Status | Shortest quote | Sources |
|---|---|---|---|---|
| 1 | Create URL | CONFIRMED | "https://payment.zarinpal.com/pg/v4/payment/request.json" | S1, S13 |
| 2 | Start page | CONFIRMED | "https://payment.zarinpal.com/pg/StartPay/" | S1, S13 |
| 3 | Verify URL | CONFIRMED | "https://payment.zarinpal.com/pg/v4/payment/verify.json" | S1, S13 |
| 4 | Inquiry URL | CONFIRMED | "/pg/v4/payment/inquiry.json" | S7, S13 |
| 5 | Unverified URL | CONFIRMED | "/pg/v4/payment/unVerified.json" | S8, S13 |
| 6 | Reverse URL | CONFIRMED | "/pg/v4/payment/reverse.json" | S4, S13 |
| 7 | Sandbox host | CONFIRMED | "https://sandbox.zarinpal.com" | S3, S13 |
| 8 | `merchant_id` is 36 characters | CONFIRMED | "کد ۳۶ کاراکتری اختصاصی پذیرنده" | S1, S13 |
| 9 | `currency` IRR or IRT | CONFIRMED | "ریال (IRR) یا تومان(IRT)" | S1, S14 |
| 10 | Default unit rial | SINGLE-SOURCE | "مبلغ پرداختی به ریال" | S9 |
| 11 | Verify amount in rial (IRR create) | CONFIRMED | "مبلغ تراکنش به (ریال)" | S1, S17 |
| 12 | Verify unit after IRT create | CONFLICT | "مبلغ تراکنش به (ریال)" | S1 vs S18 |
| 13 | Minimum amount | CONFLICT | "حداقل مقدار پرداخت 10000 ریال است" | S9 vs S13 |
| 14 | Maximum 100,000,000 toman | SINGLE-SOURCE | "Maximum amount is 100,000,000 tomans." | S2 |
| 15 | Verify returns no amount | CONFIRMED | response table: `code, ref_id, card_pan, card_hash, fee_type, fee` | S1, S17 |
| 16 | Code 100 once, later 101 | CONFIRMED | "تنها یکبار کد100 رخ می‌دهد" | S1, S17, S18 |
| 17 | −50 = amount mismatch | CONFIRMED | "amounts values is not the same" | S2, S17 |
| 18 | Callback `Status` is `OK` or `NOK` | CONFIRMED | "دو مقدار ثابت”OK“ و”NOK“ است" | S1, S16 |
| 19 | `NOK` = failed or cancelled | SINGLE-SOURCE | "ناموفق بوده یا توسط خریدار لغو شده است" | S1 |
| 20 | With `auto_verify=false` only your verify reaches the bank | SINGLE-SOURCE | "تنها زمانی اعتبارسنجی نهایی تراکنش را نزد PSP" | S6 |
| 21 | Unverified money returns | SINGLE-SOURCE | "مبلغ تراکنش به حساب خریدار بازگردانده خواهد شد" | S6 |
| 22 | Verify window length | NOT DOCUMENTED | "در بازه‌ی زمانی مقرر" | S1, S2, S6, S13, S14 |
| 23 | Inquiry statuses | CONFIRMED | "PAID : پرداخت شده (وریفای نشده)" | S7, S18 |
| 24 | Reversal within 30 minutes | SINGLE-SOURCE | "نهایت ۳۰ دقیقه گذشته باشد" | S4, S2 |
| 25 | Repeat reversal → −61 | SINGLE-SOURCE | "تراکنش موفق نیست یا قبلا ریورس شده است" | S2 |
| 26 | Reversal needs server IP | SINGLE-SOURCE | "Terminal ip limit must be active." | S2, S4 |
| 27 | Callback on registered domain | SINGLE-SOURCE | "does not match the registered terminal domain" | S2 |
| 28 | Referrer must match domain | SINGLE-SOURCE | "referrer address does not match the registered domain" | S2 |
| 29 | Payment page lifetime | NOT DOCUMENTED | "expire at 15 minutes" (lead) | L5; S1, S2 |
| 30 | API refund | CONFLICT | "remove refunds" | S13, S14 vs S16 |
| 31 | No settle step | CONFIRMED | verify is the last step of the documented cycle | S1, S13 |

## 13. Open items

Most harmful first. Placeholders: `<M>` = merchant_id, `<A>` = authority. Use the sandbox first.

**1. Verify window length (facts 21, 22).** Default: verify at once; job every minute for 15 minutes. A sandbox test cannot prove the production value. Ask support (question 1 below).

**2. What 101 contains, and whether it checks the amount.** Default: return `already-verified`. Pay a sandbox order, then:

```bash
curl -sS -X POST https://sandbox.zarinpal.com/pg/v4/payment/verify.json -H 'Content-Type: application/json' -H 'Accept: application/json' -d '{"merchant_id":"<M>","amount":100000,"authority":"<A>"}'
# run again (expect 101), then once more with "amount":100010
```

**3. Parallel verify.** Default: one lock per attempt. On a fresh paid sandbox order:

```bash
for i in 1 2 3; do curl -sS -X POST https://sandbox.zarinpal.com/pg/v4/payment/verify.json -H 'Content-Type: application/json' -d '{"merchant_id":"<M>","amount":100000,"authority":"<A>"}' & done; wait
```

**4. Inquiry before payment and after expiry (scenarios 9, 10; fact 29).** Default: close nothing before 60 minutes. Create a payment, run this at once, after opening the page, and after 20 and 70 minutes:

```bash
curl -sS -X POST https://sandbox.zarinpal.com/pg/v4/payment/inquiry.json -H 'Content-Type: application/json' -d '{"merchant_id":"<M>","authority":"<A>"}'
```

**5. Verify unit after an IRT create (fact 12).** Default: never create in IRT. To settle it, create with `"currency":"IRT","amount":10000`, pay, then verify with `10000` and, if −50, with `100000`.

```bash
curl -sS -X POST https://sandbox.zarinpal.com/pg/v4/payment/request.json -H 'Content-Type: application/json' -d '{"merchant_id":"<M>","amount":10000,"currency":"IRT","description":"unit test","callback_url":"https://merchant.example/payment/callback/unit","metadata":{"auto_verify":false}}'
```

**6. Cancel versus failure; single-source callback meaning (facts 19, 20).** Default: check inquiry before `cancelled`. Cancel a sandbox payment and record the callback URL and the inquiry answer.

**7. Minimum amount and default unit (facts 10, 13, 14).** Default: send `IRR`, 10,000 to 1,000,000,000.

```bash
curl -sS -i -X POST https://sandbox.zarinpal.com/pg/v4/payment/request.json -H 'Content-Type: application/json' -d '{"merchant_id":"<M>","amount":1000,"currency":"IRR","description":"limit test","callback_url":"https://merchant.example/payment/callback/limit"}'
```

The same command with a wrong `merchant_id` shows the HTTP status and body of an error. The sandbox may not enforce production limits.

**8. Reversal rules (facts 24–26).** Default: allow reversal only within 25 minutes; on timeout check inquiry for `REVERSED` before retrying.

```bash
curl -sS -X POST https://sandbox.zarinpal.com/pg/v4/payment/reverse.json -H 'Content-Type: application/json' -d '{"merchant_id":"<M>","authority":"<A>"}'
# run twice. If the sandbox cannot reverse, use payment.zarinpal.com on your own small payment: that moves real money back
```

**9. Domain and referrer rules (facts 27, 28).** Default: redirect from the registered domain with `Referrer-Policy: origin` or the browser default. Test once from the real domain in production with a small payment.

**10. API refund (fact 30).** Default: manual refunds only. Ask support (question 4).

**11. Remaining single-source facts** (no amount in inquiry; unverified list limited to 100; `auto_verify` override; GraphQL URL; any UUID as sandbox `merchant_id`; user-level and IP rules). Default: follow the documented value; none of them can by itself mark a payment `paid`.

**12. Inquiry retention, unit of `unVerified.amount`, size of `ref_id`, shape of rate limits (code −12).** Default: stop inquiring after 24 hours; match the unverified list by `callback_url` and verify with your stored amount; keep `ref_id` as a string; back off on −12. Ask support (question 5).

**Message for Zarinpal support (ready to send)**

> سلام. برای پیاده‌سازی درگاه پرداخت (REST v4) چند پرسش دقیق داریم:
> ۱. با `metadata.auto_verify=false`، مهلت فراخوانی verify چند دقیقه است، از چه لحظه‌ای حساب می‌شود و پس از آن وجه چه زمانی به خریدار برمی‌گردد؟
> ۲. پاسخ verify تکراری (کد 101) چه فیلدهایی دارد و آیا مقدار amount را دوباره کنترل می‌کند؟
> ۳. اعتبار صفحه پرداخت (authority) پیش از پرداخت چقدر است و inquiry برای پرداخت منقضی‌شده و پرداخت‌نشده چه وضعیتی برمی‌گرداند؟
> ۴. آیا استرداد وجه از طریق API (متد AddRefund در GraphQL) همچنان ارائه می‌شود؟ شرایط و مهلت آن چیست؟
> ۵. حداقل مبلغ تراکنش، واحد amount در unVerified، مدت نگهداری اطلاعات برای inquiry و سقف تعداد درخواست‌ها (کد ‎-12) چیست؟
> ۶. اگر تراکنش با `currency=IRT` ساخته شود، amount در verify به تومان خوانده می‌شود یا ریال؟

## 14. Sources

All accessed 2026-12-31. A = provider documentation, B = provider code, C = independent code.

| Id | URL | Title / publisher | Version / date / commit | Grade |
|---|---|---|---|---|
| S1 | https://www.zarinpal.com/docs/paymentGateway/connectToGateway.html | راهنمای اتصال به درگاه / Zarinpal | undated | A |
| S2 | https://www.zarinpal.com/docs/paymentGateway/errorList.html | لیست خطاها / Zarinpal | undated | A |
| S3 | https://www.zarinpal.com/docs/paymentGateway/sandBox.html | سرویس تست / Zarinpal | undated | A |
| S4 | https://www.zarinpal.com/docs/paymentGateway/moreFeatures/reverse.html | Reverse / Zarinpal | undated | A |
| S5 | https://www.zarinpal.com/docs/paymentGateway/moreFeatures/currency.html | Currency / Zarinpal | undated | A |
| S6 | https://www.zarinpal.com/docs/paymentGateway/moreFeatures/session-validation.html | اعتبارسنجی تراکنش / Zarinpal | undated | A |
| S7 | https://www.zarinpal.com/docs/paymentGateway/otherMethods/Inquiry.html | استعلام وضعیت پرداخت / Zarinpal | undated | A |
| S8 | https://www.zarinpal.com/docs/paymentGateway/otherMethods/unVerified.html | unVerified / Zarinpal | undated | A |
| S9 | https://www.zarinpal.com/docs/sdk/nodejs/method/request.html | Node SDK, request / Zarinpal | undated | A |
| S10 | https://www.zarinpal.com/docs/apiDocs/guide.html | GraphQL API guide / Zarinpal | undated | A |
| S11 | https://www.zarinpal.com/docs/apiDocs/auth.html | API authentication / Zarinpal | undated | A |
| S12 | https://www.zarinpal.com/docs/apiDocs/query/session.html | Session query / Zarinpal | undated | A |
| S13 | https://github.com/ZarinPal/zarinpal-node-sdk | Node SDK / ZarinPal | 30813f3, 2025-07-01 | B |
| S14 | https://github.com/ZarinPal/zarinpal-php-sdk | PHP SDK / ZarinPal | 7025d15, 2025-08-30 | B |
| S15 | https://github.com/ZarinPal-Lab/Zarinpal-RestAPI-Sample-php | REST sample / ZarinPal-Lab | 9cf6b4e, 2025-07-21 | B |
| S16 | https://plugins.trac.wordpress.org/browser/zarinpal-woocommerce-payment-gateway/trunk | WooCommerce plugin / Zarinpal | 5.1.2, revision 3790807 | B |
| S17 | https://github.com/shetabit/multipay | `src/Drivers/Zarinpal` / shetabit | 059df38, 2026-12-27 | C |
| S18 | https://github.com/amiranmanesh/payvand | `gateway/zarinpal` / amiranmanesh | 621c989, 2026-11-05 | C |
| S19 | https://github.com/alitnk/monopay | zarinpal driver / alitnk | ba8881b, 2024-09-13 | C |
| S20 | https://next.zarinpal.com/paymentGateway/guide/ | Older gateway guide / Zarinpal | superseded, undated | A |
| L1 | https://www.zarinpal.com/blog/?p=8240 | Blog: verification modes | 1404-05-31 | Lead |
| L2 | https://www.zarinpal.com/blog/unverified/ | Blog: unverified transactions | 1400-02-19 | Lead |
| L3 | https://www.zarinpal.com/blog/?p=8224 | Blog: referrer | 1404-05-01 | Lead |
| L4 | https://www.zarinpal.com/blog/?p=7842 | Blog: registered domain | 1404-04-25 | Lead |
| L5 | https://packagist.org/packages/nimah79/f3-zarinpal | Third-party package notes | undated | Lead |

**Not opened or not used**

- Refund documentation (`/docs/apiDocs/query/refund`, SDK `refund.html`): redirects to the home page. `/features/refund/`: 404.
- Read and not used (out of scope or nothing relevant): the checkout, card-restriction, referrer and fee pages of the gateway documentation; https://www.zarinpal.com/terms (no verify window); the `help.ZarinPal.com` repository (2019); skeleton SDK repositories.
- The sandbox was not called. Everything marked NOT DOCUMENTED could not be tested.
