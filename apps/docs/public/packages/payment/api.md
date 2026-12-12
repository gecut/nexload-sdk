# API Reference & Compatibility

Public exports, runtime constraints, error codes and logging events.

**Topic:** api
**Package:** `@nexload-sdk/payment` v0.0.0
**Canonical page:** https://gecut.github.io/nexload-sdk/packages/payment/api/
The inventory is generated from the package source exports across `.`, `./payload`, `./payload/client`, `./server`, `./server/adapters` and `./testing`.

## Functions

### `CardReviewActions`

```ts
CardReviewActions() => JSX.Element
```

**Exported from:** `@nexload-sdk/payment/payload/client`

Approve or reject a card-to-card submission waiting for review.

[Source](https://github.com/gecut/nexload-sdk/blob/main/packages/payment/src/payload/client/actions.tsx#L55)

### `CredentialsField`

```ts
CredentialsField({ path, field, sealPublicKey, methodTypes, readOnly }: CredentialsFieldProps) => JSX.Element | null
```

**Exported from:** `@nexload-sdk/payment/payload/client`

Write-only credentials input for `payment-methods`. The typed values live only in this
component's state. They are checked against the method type's full credentials schema and, only
when they pass, sealed in the browser with the API's public key; only the sealed blob goes into
the form (`credentialsInput`), so neither Payload form state nor CMS ever holds the plaintext.

[Source](https://github.com/gecut/nexload-sdk/blob/main/packages/payment/src/payload/client/credentials-field.tsx#L67)

### `RefundAction`

```ts
RefundAction() => JSX.Element
```

**Exported from:** `@nexload-sdk/payment/payload/client`

Record a manual refund or queue a provider refund for a paid invoice.

[Source](https://github.com/gecut/nexload-sdk/blob/main/packages/payment/src/payload/client/actions.tsx#L115)

### `SavedFilters`

```ts
SavedFilters({ filters }: { filters: SavedFilter[]; }) => JSX.Element | null
```

**Exported from:** `@nexload-sdk/payment/payload/client`

Preset filter links above a list table. The links are built after mount: the overdue cut-off
depends on the current time, which would differ between server render and hydration.

[Source](https://github.com/gecut/nexload-sdk/blob/main/packages/payment/src/payload/client/saved-filters.tsx#L9)

### `TaskRetryAction`

```ts
TaskRetryAction() => JSX.Element
```

**Exported from:** `@nexload-sdk/payment/payload/client`

Queue a task that failed for good again.

[Source](https://github.com/gecut/nexload-sdk/blob/main/packages/payment/src/payload/client/actions.tsx#L204)

### `buildRedirectForm`

```ts
buildRedirectForm(redirect: Redirect) => string
```

**Exported from:** `@nexload-sdk/payment`

Public function exported by @nexload-sdk/payment.

[Source](https://github.com/gecut/nexload-sdk/blob/main/packages/payment/src/adapter/redirect-form.ts#L9)

### `canTransitionAttempt`

```ts
canTransitionAttempt(from: AttemptStatus, to: AttemptStatus) => boolean
```

**Exported from:** `@nexload-sdk/payment`

Public function exported by @nexload-sdk/payment.

[Source](https://github.com/gecut/nexload-sdk/blob/main/packages/payment/src/core/status.ts#L38)

### `canTransitionInvoice`

```ts
canTransitionInvoice(from: InvoiceStatus, to: InvoiceStatus) => boolean
```

**Exported from:** `@nexload-sdk/payment`

Public function exported by @nexload-sdk/payment.

[Source](https://github.com/gecut/nexload-sdk/blob/main/packages/payment/src/core/status.ts#L42)

### `cancelInvoice`

```ts
cancelInvoice(req: PayloadRequest, id: string) => Promise<Invoice>
```

**Exported from:** `@nexload-sdk/payment/payload`

Cancels an open invoice. Throws `INVOICE_NOT_OPEN` when it is in any other status.

[Source](https://github.com/gecut/nexload-sdk/blob/main/packages/payment/src/payload/invoices/invoice-api.ts#L146)

### `computePayable`

```ts
computePayable(input: ComputePayableInput) => ComputePayableResult
```

**Exported from:** `@nexload-sdk/payment`

Public function exported by @nexload-sdk/payment.

[Source](https://github.com/gecut/nexload-sdk/blob/main/packages/payment/src/core/pricing.ts#L35)

### `createInvoice`

```ts
createInvoice(req: PayloadRequest, input: CreateInvoiceInput) => Promise<Invoice>
```

**Exported from:** `@nexload-sdk/payment/payload`

Public function exported by @nexload-sdk/payment.

[Source](https://github.com/gecut/nexload-sdk/blob/main/packages/payment/src/payload/invoices/invoice-api.ts#L123)

### `createPaymentServer`

```ts
createPaymentServer(options: PaymentServerOptions) => PaymentServer
```

**Exported from:** `@nexload-sdk/payment/server`

The API side of the payment engine (spec 4, 7.1 to 7.3, 7.6). It reaches CMS only through the
`paymentContract` operations client, opens sealed credentials in memory and talks to providers
through the registered adapters.

[Source](https://github.com/gecut/nexload-sdk/blob/main/packages/payment/src/server/create-server.ts#L128)

### `defineAdapter`

```ts
defineAdapter<C extends z.ZodObject>(descriptor: AdapterDescriptor<C>, impl: AdapterImplementation<C>) => PaymentAdapter<C>
```

**Exported from:** `@nexload-sdk/payment`

Public function exported by @nexload-sdk/payment.

[Source](https://github.com/gecut/nexload-sdk/blob/main/packages/payment/src/adapter/define.ts#L19)

### `defineAdapterDescriptor`

```ts
defineAdapterDescriptor<C extends z.ZodObject>(d: AdapterDescriptor<C>) => Readonly<AdapterDescriptor<C>>
```

**Exported from:** `@nexload-sdk/payment`

Public function exported by @nexload-sdk/payment.

[Source](https://github.com/gecut/nexload-sdk/blob/main/packages/payment/src/adapter/define.ts#L9)

### `generateSealKeyPair`

```ts
generateSealKeyPair() => SealKeyPair
```

**Exported from:** `@nexload-sdk/payment`

Public function exported by @nexload-sdk/payment.

[Source](https://github.com/gecut/nexload-sdk/blob/main/packages/payment/src/seal/seal.ts#L27)

### `isPaymentError`

```ts
isPaymentError(value: unknown) => value is PaymentError
```

**Exported from:** `@nexload-sdk/payment`

Public function exported by @nexload-sdk/payment.

[Source](https://github.com/gecut/nexload-sdk/blob/main/packages/payment/src/core/errors.ts#L82)

### `markDelivered`

```ts
markDelivered(req: PayloadRequest, invoiceId: string, input: MarkDeliveredInput) => Promise<Invoice>
```

**Exported from:** `@nexload-sdk/payment/payload`

The host reports fulfilment of a paid invoice whose provider settles only after Delivery (spec
7.8): `delivery.status` moves `pending | failed → queued` as one conditional update, the delivery
details are stored, and a `deliver` task is queued for API's worker, in one transaction. Any other
delivery status (`not-required`, already `queued` or `delivered`) is `DELIVERY_NOT_PENDING`: the
provider ignores new data on a second Delivery, so it is never sent twice. Malformed input is a
`TypeError`.

[Source](https://github.com/gecut/nexload-sdk/blob/main/packages/payment/src/payload/invoices/invoice-api.ts#L232)

### `mockAdapter`

```ts
mockAdapter(options?: MockAdapterOptions) => PaymentAdapter<ZodObject<{ merchant: ZodString; }, $strip>>
```

**Exported from:** `@nexload-sdk/payment/server/adapters`

Public function exported by @nexload-sdk/payment.

[Source](https://github.com/gecut/nexload-sdk/blob/main/packages/payment/src/server/adapters/mock.ts#L30)

### `openCredentials`

```ts
openCredentials(blob: string, keys: Array<{ keyId: string; privateKey: string; }>) => unknown
```

**Exported from:** `@nexload-sdk/payment/server`

Public function exported by @nexload-sdk/payment.

[Source](https://github.com/gecut/nexload-sdk/blob/main/packages/payment/src/seal/open.ts#L9)

### `paymentPlugin`

```ts
paymentPlugin(pluginOptions: PaymentPluginOptions) => Plugin
```

**Exported from:** `@nexload-sdk/payment/payload`

Public function exported by @nexload-sdk/payment.

[Source](https://github.com/gecut/nexload-sdk/blob/main/packages/payment/src/payload/plugin.ts#L30)

### `refundBreakdown`

```ts
refundBreakdown(amounts: AttemptAmounts, refundedSoFar: { base: Money; total: Money; }, baseRefund: Money) => RefundBreakdown
```

**Exported from:** `@nexload-sdk/payment`

Splits a refund of `baseRefund` into its base and pro-rata adjustment parts. The refund that
brings the refunded base to the full base amount closes the payment: its total is whatever of
`payableAmount` is left. Throws `REFUND_EXCEEDS_PAID` when the base or the total would pass what
was paid.

[Source](https://github.com/gecut/nexload-sdk/blob/main/packages/payment/src/core/refund.ts#L20)

### `runAdapterContract`

```ts
runAdapterContract(t: typeof nodeTest, options: RunAdapterContractOptions) => void
```

**Exported from:** `@nexload-sdk/payment/testing`

Public function exported by @nexload-sdk/payment.

[Source](https://github.com/gecut/nexload-sdk/blob/main/packages/payment/src/testing/index.ts#L70)

### `sealCredentials`

```ts
sealCredentials(plain: unknown, key: { keyId: string; publicKey: string; }) => string
```

**Exported from:** `@nexload-sdk/payment`

Public function exported by @nexload-sdk/payment.

[Source](https://github.com/gecut/nexload-sdk/blob/main/packages/payment/src/seal/seal.ts#L33)

### `transition`

```ts
transition<S extends string, TDoc = Record<string, unknown>>(req: PayloadRequest, collection: string, id: string | number, from: S | readonly S[], data: { status: S; } & Record<string, unknown>) => Promise<TDoc | null>
```

**Exported from:** `@nexload-sdk/payment/payload`

Moves a document from one of the `from` statuses to `data.status` and applies the rest of `data`,
as one conditional update. Returns the updated document, or `null` when the status had already
moved (another request won the race). Joins the request's transaction or opens its own.

[Source](https://github.com/gecut/nexload-sdk/blob/main/packages/payment/src/payload/db/transitions.ts#L195)

## Classes

### `PaymentError`

```ts
class PaymentError
```

**Exported from:** `@nexload-sdk/payment`

Public classe exported by @nexload-sdk/payment.

[Source](https://github.com/gecut/nexload-sdk/blob/main/packages/payment/src/core/errors.ts#L63)

## Constants

### `AttemptStatusSchema`

```ts
AttemptStatusSchema: z.ZodEnum<{ created: "created"; "awaiting-review": "awaiting-review"; paid: "paid"; cancelled: "cancelled"; redirected: "redirected"; verifying: "verifying"; failed: "failed"; expired: "expired"; rejected: "rejected"; }>
```

**Exported from:** `@nexload-sdk/payment`

Public constant exported by @nexload-sdk/payment.

[Source](https://github.com/gecut/nexload-sdk/blob/main/packages/payment/src/contract/schemas.ts#L25)

### `CustomerSchema`

```ts
CustomerSchema: z.ZodObject<{ mobile: z.ZodString; nationalCode: z.ZodOptional<z.ZodString>; }, z.core.$strip>
```

**Exported from:** `@nexload-sdk/payment`

Public constant exported by @nexload-sdk/payment.

[Source](https://github.com/gecut/nexload-sdk/blob/main/packages/payment/src/contract/schemas.ts#L20)

### `InvoiceItemSchema`

```ts
InvoiceItemSchema: z.ZodObject<{ id: z.ZodString; title: z.ZodString; quantity: z.ZodNumber; unitPrice: z.ZodObject<{ amount: z.ZodNumber; unit: z.ZodEnum<{ IRR: "IRR"; IRT: "IRT"; }>; }, z.core.$strip>; }, z.core.$strip>
```

**Exported from:** `@nexload-sdk/payment`

Public constant exported by @nexload-sdk/payment.

[Source](https://github.com/gecut/nexload-sdk/blob/main/packages/payment/src/contract/schemas.ts#L13)

### `InvoiceStatusSchema`

```ts
InvoiceStatusSchema: z.ZodEnum<{ open: "open"; "awaiting-review": "awaiting-review"; paid: "paid"; "partially-refunded": "partially-refunded"; refunded: "refunded"; cancelled: "cancelled"; }>
```

**Exported from:** `@nexload-sdk/payment`

Public constant exported by @nexload-sdk/payment.

[Source](https://github.com/gecut/nexload-sdk/blob/main/packages/payment/src/contract/schemas.ts#L37)

### `ModeSchema`

```ts
ModeSchema: z.ZodEnum<{ sandbox: "sandbox"; live: "live"; }>
```

**Exported from:** `@nexload-sdk/payment`

Public constant exported by @nexload-sdk/payment.

[Source](https://github.com/gecut/nexload-sdk/blob/main/packages/payment/src/contract/schemas.ts#L48)

### `MoneySchema`

```ts
MoneySchema: z.ZodObject<{ amount: z.ZodNumber; unit: z.ZodEnum<{ IRR: "IRR"; IRT: "IRT"; }>; }, z.core.$strip>
```

**Exported from:** `@nexload-sdk/payment`

Public constant exported by @nexload-sdk/payment.

[Source](https://github.com/gecut/nexload-sdk/blob/main/packages/payment/src/contract/schemas.ts#L3)

### `ProviderRefSchema`

```ts
ProviderRefSchema: z.ZodRecord<z.ZodString, z.ZodUnknown>
```

**Exported from:** `@nexload-sdk/payment`

Public constant exported by @nexload-sdk/payment.

[Source](https://github.com/gecut/nexload-sdk/blob/main/packages/payment/src/contract/schemas.ts#L52)

### `RedirectSchema`

```ts
RedirectSchema: z.ZodDiscriminatedUnion<[z.ZodObject<{ method: z.ZodLiteral<"GET">; url: z.ZodString; }, z.core.$strip>, z.ZodObject<{ method: z.ZodLiteral<"POST">; url: z.ZodString; fields: z.ZodRecord<z.ZodString, z.ZodString>; }, z.core.$strip>], "method">
```

**Exported from:** `@nexload-sdk/payment`

Public constant exported by @nexload-sdk/payment.

[Source](https://github.com/gecut/nexload-sdk/blob/main/packages/payment/src/contract/schemas.ts#L8)

### `SealedCredentialsSchema`

```ts
SealedCredentialsSchema: z.ZodNullable<z.ZodString>
```

**Exported from:** `@nexload-sdk/payment`

Public constant exported by @nexload-sdk/payment.

[Source](https://github.com/gecut/nexload-sdk/blob/main/packages/payment/src/contract/schemas.ts#L50)

### `TaskKindSchema`

```ts
TaskKindSchema: z.ZodEnum<{ cancel: "cancel"; update: "update"; settle: "settle"; deliver: "deliver"; refund: "refund"; }>
```

**Exported from:** `@nexload-sdk/payment`

Public constant exported by @nexload-sdk/payment.

[Source](https://github.com/gecut/nexload-sdk/blob/main/packages/payment/src/contract/schemas.ts#L54)

### `VerifyReportSchema`

```ts
VerifyReportSchema: z.ZodObject<{ status: z.ZodEnum<{ paid: "paid"; cancelled: "cancelled"; failed: "failed"; "already-verified": "already-verified"; pending: "pending"; retryable: "retryable"; }>; verifiedAmount: z.ZodOptional<z.ZodObject<{ amount: z.ZodNumber; unit: z.ZodEnum<{ IRR: "IRR"; IRT: "IRT"; }>; }, z.core.$strip>>; refNumber: z.ZodOptional<z.ZodString>; cardMasked: z.ZodOptional<z.ZodString>; failureCode: z.ZodOptional<z.ZodString>; providerData: z.ZodOptional<z.ZodUnknown>; providerRef: z.ZodOptional<z.ZodRecord<z.ZodString, z.ZodUnknown>>; }, z.core.$strip>
```

**Exported from:** `@nexload-sdk/payment`

Public constant exported by @nexload-sdk/payment.

[Source](https://github.com/gecut/nexload-sdk/blob/main/packages/payment/src/contract/schemas.ts#L56)

### `VerifyStatusSchema`

```ts
VerifyStatusSchema: z.ZodEnum<{ paid: "paid"; cancelled: "cancelled"; failed: "failed"; "already-verified": "already-verified"; pending: "pending"; retryable: "retryable"; }>
```

**Exported from:** `@nexload-sdk/payment`

Public constant exported by @nexload-sdk/payment.

[Source](https://github.com/gecut/nexload-sdk/blob/main/packages/payment/src/contract/schemas.ts#L46)

### `mockDescriptor`

```ts
mockDescriptor: Readonly<import("@nexload-sdk/payment").AdapterDescriptor<z.ZodObject<{ merchant: z.ZodString; }, z.core.$strip>>>
```

**Exported from:** `@nexload-sdk/payment`

Public constant exported by @nexload-sdk/payment.

[Source](https://github.com/gecut/nexload-sdk/blob/main/packages/payment/src/adapter/mock-descriptor.ts#L5)

### `paymentContract`

```ts
paymentContract: { readonly payment: { readonly listMethods: import("@nexload-sdk/payload-operations").CMSOperation<z.ZodObject<{ invoiceId: z.ZodString; ownerId: z.ZodString; }, z.core.$strip>, z.ZodObject<{ invoice: z.ZodObject<{ id: z.ZodString; amount: z.ZodObject<{ amount: z.ZodNumber; unit: z.ZodEnum<{ IRR: "IRR"; IRT: "IRT"; }>; }, z.core.$strip>; status: z.ZodEnum<{ open: "open"; "awaiting-review": "awaiting-review"; paid: "paid"; "partially-refunded": "partially-refunded"; refunded: "refunded"; cancelled: "cancelled"; }>; hasItems: z.ZodBoolean; }, z.core.$strip>; methods: z.ZodArray<z.ZodObject<{ methodId: z.ZodString; type: z.ZodString; title: z.ZodString; logoUrl: z.ZodOptional<z.ZodString>; adjustment: z.ZodObject<{ percent: z.ZodNumber; amount: z.ZodObject<{ amount: z.ZodNumber; unit: z.ZodEnum<{ IRR: "IRR"; IRT: "IRT"; }>; }, z.core.$strip>; }, z.core.$strip>; payable: z.ZodObject<{ amount: z.ZodNumber; unit: z.ZodEnum<{ IRR: "IRR"; IRT: "IRT"; }>; }, z.core.$strip>; requiresItems: z.ZodBoolean; eligibilityCheck: z.ZodBoolean; mode: z.ZodEnum<{ sandbox: "sandbox"; live: "live"; }>; sealedCredentials: z.ZodNullable<z.ZodString>; }, z.core.$strip>>; }, z.core.$strip>, { INVOICE_NOT_OPEN: ErrorDefinition; INVOICE_EXPIRED: ErrorDefinition; NOT_OWNER: ErrorDefinition; }>; readonly startAttempt: import("@nexload-sdk/payload-operations").CMSOperation<z.ZodObject<{ invoiceId: z.ZodString; methodId: z.ZodString; ownerId: z.ZodString; idempotencyKey: z.ZodString; expectedPayable: z.ZodObject<{ amount: z.ZodNumber; unit: z.ZodEnum<{ IRR: "IRR"; IRT: "IRT"; }>; }, z.core.$strip>; customer: z.ZodOptional<z.ZodObject<{ mobile: z.ZodString; nationalCode: z.ZodOptional<z.ZodString>; }, z.core.$strip>>; }, z.core.$strip>, z.ZodObject<{ attemptId: z.ZodString; status: z.ZodEnum<{ created: "created"; "awaiting-review": "awaiting-review"; paid: "paid"; cancelled: "cancelled"; redirected: "redirected"; verifying: "verifying"; failed: "failed"; expired: "expired"; rejected: "rejected"; }>; payable: z.ZodObject<{ amount: z.ZodNumber; unit: z.ZodEnum<{ IRR: "IRR"; IRT: "IRT"; }>; }, z.core.$strip>; methodType: z.ZodString; mode: z.ZodEnum<{ sandbox: "sandbox"; live: "live"; }>; sealedCredentials: z.ZodNullable<z.ZodString>; items: z.ZodOptional<z.ZodArray<z.ZodObject<{ id: z.ZodString; title: z.ZodString; quantity: z.ZodNumber; unitPrice: z.ZodObject<{ amount: z.ZodNumber; unit: z.ZodEnum<{ IRR: "IRR"; IRT: "IRT"; }>; }, z.core.$strip>; }, z.core.$strip>>>; card: z.ZodOptional<z.ZodObject<{ number: z.ZodString; holderName: z.ZodString; bankName: z.ZodString; }, z.core.$strip>>; redirect: z.ZodOptional<z.ZodDiscriminatedUnion<[z.ZodObject<{ method: z.ZodLiteral<"GET">; url: z.ZodString; }, z.core.$strip>, z.ZodObject<{ method: z.ZodLiteral<"POST">; url: z.ZodString; fields: z.ZodRecord<z.ZodString, z.ZodString>; }, z.core.$strip>], "method">>; }, z.core.$strip>, { INVOICE_NOT_OPEN: ErrorDefinition; INVOICE_EXPIRED: ErrorDefinition; METHOD_UNAVAILABLE: ErrorDefinition; PRICE_CHANGED: ErrorDefinition; IDEMPOTENCY_CONFLICT: ErrorDefinition; REVIEW_PENDING: ErrorDefinition; NOT_OWNER: ErrorDefinition; INVALID_TRANSITION: ErrorDefinition; ITEMS_SUM_MISMATCH: ErrorDefinition; }>; readonly attachAuthority: import("@nexload-sdk/payload-operations").CMSOperation<z.ZodObject<{ attemptId: z.ZodString; authority: z.ZodString; redirect: z.ZodDiscriminatedUnion<[z.ZodObject<{ method: z.ZodLiteral<"GET">; url: z.ZodString; }, z.core.$strip>, z.ZodObject<{ method: z.ZodLiteral<"POST">; url: z.ZodString; fields: z.ZodRecord<z.ZodString, z.ZodString>; }, z.core.$strip>], "method">; providerRef: z.ZodOptional<z.ZodRecord<z.ZodString, z.ZodUnknown>>; }, z.core.$strip>, z.ZodObject<{ status: z.ZodEnum<{ created: "created"; "awaiting-review": "awaiting-review"; paid: "paid"; cancelled: "cancelled"; redirected: "redirected"; verifying: "verifying"; failed: "failed"; expired: "expired"; rejected: "rejected"; }>; }, z.core.$strip>, { ATTEMPT_NOT_FOUND: ErrorDefinition; INVALID_TRANSITION: ErrorDefinition; }>; readonly failAttempt: import("@nexload-sdk/payload-operations").CMSOperation<z.ZodObject<{ attemptId: z.ZodString; code: z.ZodString; }, z.core.$strip>, z.ZodObject<{ status: z.ZodEnum<{ created: "created"; "awaiting-review": "awaiting-review"; paid: "paid"; cancelled: "cancelled"; redirected: "redirected"; verifying: "verifying"; failed: "failed"; expired: "expired"; rejected: "rejected"; }>; }, z.core.$strip>, { ATTEMPT_NOT_FOUND: ErrorDefinition; INVALID_TRANSITION: ErrorDefinition; }>; readonly beginVerify: import("@nexload-sdk/payload-operations").CMSOperation<z.ZodObject<{ attemptId: z.ZodString; peek: z.ZodOptional<z.ZodBoolean>; }, z.core.$strip>, z.ZodDiscriminatedUnion<[z.ZodObject<{ state: z.ZodLiteral<"verify">; payable: z.ZodObject<{ amount: z.ZodNumber; unit: z.ZodEnum<{ IRR: "IRR"; IRT: "IRT"; }>; }, z.core.$strip>; methodType: z.ZodString; mode: z.ZodEnum<{ sandbox: "sandbox"; live: "live"; }>; sealedCredentials: z.ZodNullable<z.ZodString>; authority: z.ZodString; providerRef: z.ZodOptional<z.ZodRecord<z.ZodString, z.ZodUnknown>>; }, z.core.$strip>, z.ZodObject<{ state: z.ZodLiteral<"final">; status: z.ZodEnum<{ created: "created"; "awaiting-review": "awaiting-review"; paid: "paid"; cancelled: "cancelled"; redirected: "redirected"; verifying: "verifying"; failed: "failed"; expired: "expired"; rejected: "rejected"; }>; invoiceId: z.ZodString; }, z.core.$strip>], "state">, { ATTEMPT_NOT_FOUND: ErrorDefinition; INVALID_TRANSITION: ErrorDefinition; }>; readonly recordVerification: import("@nexload-sdk/payload-operations").CMSOperation<z.ZodObject<{ attemptId: z.ZodString; result: z.ZodObject<{ status: z.ZodEnum<{ paid: "paid"; cancelled: "cancelled"; failed: "failed"; "already-verified": "already-verified"; pending: "pending"; retryable: "retryable"; }>; verifiedAmount: z.ZodOptional<z.ZodObject<{ amount: z.ZodNumber; unit: z.ZodEnum<{ IRR: "IRR"; IRT: "IRT"; }>; }, z.core.$strip>>; refNumber: z.ZodOptional<z.ZodString>; cardMasked: z.ZodOptional<z.ZodString>; failureCode: z.ZodOptional<z.ZodString>; providerData: z.ZodOptional<z.ZodUnknown>; providerRef: z.ZodOptional<z.ZodRecord<z.ZodString, z.ZodUnknown>>; }, z.core.$strip>; }, z.core.$strip>, z.ZodObject<{ attemptStatus: z.ZodEnum<{ created: "created"; "awaiting-review": "awaiting-review"; paid: "paid"; cancelled: "cancelled"; redirected: "redirected"; verifying: "verifying"; failed: "failed"; expired: "expired"; rejected: "rejected"; }>; invoiceStatus: z.ZodEnum<{ open: "open"; "awaiting-review": "awaiting-review"; paid: "paid"; "partially-refunded": "partially-refunded"; refunded: "refunded"; cancelled: "cancelled"; }>; invoiceId: z.ZodString; }, z.core.$strip>, { ATTEMPT_NOT_FOUND: ErrorDefinition; INVALID_TRANSITION: ErrorDefinition; AMOUNT_MISMATCH: ErrorDefinition; VERIFY_WINDOW_MISSED: ErrorDefinition; }>; readonly submitCardToCard: import("@nexload-sdk/payload-operations").CMSOperation<z.ZodObject<{ attemptId: z.ZodString; ownerId: z.ZodString; trackingCode: z.ZodString; payerCardLast4: z.ZodString; paidAt: z.ZodISODateTime; receiptId: z.ZodOptional<z.ZodString>; }, z.core.$strip>, z.ZodObject<{ status: z.ZodEnum<{ created: "created"; "awaiting-review": "awaiting-review"; paid: "paid"; cancelled: "cancelled"; redirected: "redirected"; verifying: "verifying"; failed: "failed"; expired: "expired"; rejected: "rejected"; }>; }, z.core.$strip>, { REVIEW_PENDING: ErrorDefinition; NOT_OWNER: ErrorDefinition; ATTEMPT_NOT_FOUND: ErrorDefinition; INVALID_TRANSITION: ErrorDefinition; }>; readonly withdrawCardToCard: import("@nexload-sdk/payload-operations").CMSOperation<z.ZodObject<{ attemptId: z.ZodString; ownerId: z.ZodString; }, z.core.$strip>, z.ZodObject<{ status: z.ZodEnum<{ created: "created"; "awaiting-review": "awaiting-review"; paid: "paid"; cancelled: "cancelled"; redirected: "redirected"; verifying: "verifying"; failed: "failed"; expired: "expired"; rejected: "rejected"; }>; }, z.core.$strip>, { NOT_OWNER: ErrorDefinition; ATTEMPT_NOT_FOUND: ErrorDefinition; INVALID_TRANSITION: ErrorDefinition; }>; readonly listStuckAttempts: import("@nexload-sdk/payload-operations").CMSOperation<z.ZodObject<{ limit: z.ZodNumber; }, z.core.$strip>, z.ZodObject<{ attempts: z.ZodArray<z.ZodObject<{ attemptId: z.ZodString; methodType: z.ZodString; status: z.ZodEnum<{ created: "created"; "awaiting-review": "awaiting-review"; paid: "paid"; cancelled: "cancelled"; redirected: "redirected"; verifying: "verifying"; failed: "failed"; expired: "expired"; rejected: "rejected"; }>; authority: z.ZodOptional<z.ZodString>; providerRef: z.ZodOptional<z.ZodRecord<z.ZodString, z.ZodUnknown>>; payable: z.ZodObject<{ amount: z.ZodNumber; unit: z.ZodEnum<{ IRR: "IRR"; IRT: "IRT"; }>; }, z.core.$strip>; mode: z.ZodEnum<{ sandbox: "sandbox"; live: "live"; }>; sealedCredentials: z.ZodNullable<z.ZodString>; pastVerifyDeadline: z.ZodBoolean; createdAt: z.ZodISODateTime; }, z.core.$strip>>; }, z.core.$strip>, Readonly<Record<string, Readonly<{ data?: z.ZodType<unknown, unknown, z.core.$ZodTypeInternals<unknown, unknown>> | undefined; message: string; status: number; }>>>>; readonly claimTasks: import("@nexload-sdk/payload-operations").CMSOperation<z.ZodObject<{ limit: z.ZodNumber; leaseMs: z.ZodNumber; }, z.core.$strip>, z.ZodObject<{ tasks: z.ZodArray<z.ZodObject<{ taskId: z.ZodString; kind: z.ZodEnum<{ cancel: "cancel"; update: "update"; settle: "settle"; deliver: "deliver"; refund: "refund"; }>; attemptId: z.ZodString; methodType: z.ZodString; mode: z.ZodEnum<{ sandbox: "sandbox"; live: "live"; }>; sealedCredentials: z.ZodNullable<z.ZodString>; authority: z.ZodString; providerRef: z.ZodOptional<z.ZodRecord<z.ZodString, z.ZodUnknown>>; payable: z.ZodObject<{ amount: z.ZodNumber; unit: z.ZodEnum<{ IRR: "IRR"; IRT: "IRT"; }>; }, z.core.$strip>; payload: z.ZodUnknown; tries: z.ZodNumber; updatedAt: z.ZodISODateTime; claimedAt: z.ZodISODateTime; }, z.core.$strip>>; }, z.core.$strip>, Readonly<Record<string, Readonly<{ data?: z.ZodType<unknown, unknown, z.core.$ZodTypeInternals<unknown, unknown>> | undefined; message: string; status: number; }>>>>; readonly reportTask: import("@nexload-sdk/payload-operations").CMSOperation<z.ZodObject<{ taskId: z.ZodString; claimedAt: z.ZodISODateTime; outcome: z.ZodEnum<{ failed: "failed"; succeeded: "succeeded"; retry: "retry"; }>; result: z.ZodOptional<z.ZodUnknown>; error: z.ZodOptional<z.ZodString>; }, z.core.$strip>, z.ZodObject<{ status: z.ZodString; }, z.core.$strip>, { INVALID_TRANSITION: ErrorDefinition; }>; }; }
```

**Exported from:** `@nexload-sdk/payment`

Public constant exported by @nexload-sdk/payment.

[Source](https://github.com/gecut/nexload-sdk/blob/main/packages/payment/src/contract/index.ts#L103)

### `paymentErrorMessagesFa`

```ts
paymentErrorMessagesFa: Record<PaymentErrorCode, string>
```

**Exported from:** `@nexload-sdk/payment`

Public constant exported by @nexload-sdk/payment.

[Source](https://github.com/gecut/nexload-sdk/blob/main/packages/payment/src/core/errors.ts#L25)

### `paymentEventNames`

```ts
paymentEventNames: readonly ["onInvoicePaid", "onInvoicePaidLate", "onInvoiceRefunded", "onInvoicePartiallyRefunded", "onInvoiceDelivered", "onAttemptFailed", "onCardToCardSubmitted", "onCardToCardRejected", "onCardToCardReviewOverdue", "onTaskFailed"]
```

**Exported from:** `@nexload-sdk/payment/payload`

Public constant exported by @nexload-sdk/payment.

[Source](https://github.com/gecut/nexload-sdk/blob/main/packages/payment/src/payload/collections/shared.ts#L7)

## Types

### `AdapterCapabilities`

```ts
type AdapterCapabilities = {
  inquiry?: true;
  eligibility?: true;
  deliver?: true;
  cancel?: true;
  update?: true;
  refund?: true;
};
```

**Exported from:** `@nexload-sdk/payment`

Public type exported by @nexload-sdk/payment.

[Source](https://github.com/gecut/nexload-sdk/blob/main/packages/payment/src/adapter/types.ts#L31)

### `AdapterContext`

```ts
type AdapterContext<C extends z.ZodObject = z.ZodObject> = {
  credentials: z.output<C>;
  mode: "sandbox" | "live";
  attempt: { id: string; authority?: string; providerRef?: Record<string, unknown> };
  amount: Money;
  items?: InvoiceItem[];
  customer?: { mobile: string; nationalCode?: string };
  callbackUrl: string;
  callback?: ParsedCallback;
  fetch: typeof fetch;
  signal: AbortSignal;
  logger: Logger;
};
```

**Exported from:** `@nexload-sdk/payment`

Public type exported by @nexload-sdk/payment.

[Source](https://github.com/gecut/nexload-sdk/blob/main/packages/payment/src/adapter/types.ts#L78)

### `AdapterDescriptor`

```ts
type AdapterDescriptor<C extends z.ZodObject = z.ZodObject> = {
  type: string;
  unit: "IRR" | "IRT";
  credentials: C;
  capabilities: AdapterCapabilities;
  timing: { verifyDeadlineMs: number; reconcileAfterMs: number };
  requiresItems: boolean;
  /**
   * Method syntax on purpose: a descriptor for a specific credentials schema must still be
   * assignable to `AdapterDescriptor` (for example in `paymentPlugin({ methodTypes })`).
   */
  testCredentials?(c: z.output<C>): boolean;
};
```

**Exported from:** `@nexload-sdk/payment`

Public type exported by @nexload-sdk/payment.

[Source](https://github.com/gecut/nexload-sdk/blob/main/packages/payment/src/adapter/types.ts#L40)

### `AdapterFixture`

```ts
type AdapterFixture = {
  name: string;
  call: "request" | "verify" | "inquiry" | "parseCallback";
  ctx: Partial<AdapterContext>;
  /** Request handed to `parseCallback` fixtures. */
  request?: { url: string; method?: string; headers?: Record<string, string>; body?: string };
  http?: Array<{ method: string; url: string; response: { status: number; body: unknown } }>;
  /** Mutually exclusive with `expectError`. */
  expect?: Record<string, unknown>;
  /** Passes only if the call rejects with a `PaymentError` of this code. Mutually exclusive with `expect`. */
  expectError?: { code: string };
};
```

**Exported from:** `@nexload-sdk/payment/testing`

Public type exported by @nexload-sdk/payment.

[Source](https://github.com/gecut/nexload-sdk/blob/main/packages/payment/src/testing/index.ts#L11)

### `AdapterImplementation`

```ts
type AdapterImplementation<C extends z.ZodObject = z.ZodObject> = {
  request(ctx: AdapterContext<C>): Promise<RequestResult>;
  verify(ctx: AdapterContext<C>): Promise<VerifyResult>;
  inquiry?(ctx: AdapterContext<C>): Promise<VerifyResult>;
  eligibility?(ctx: AdapterContext<C>): Promise<{ eligible: boolean; reason?: string }>;
  deliver?(ctx: AdapterContext<C> & { delivery: DeliveryInput }): Promise<TaskResult>;
  cancel?(ctx: AdapterContext<C>): Promise<TaskResult>;
  update?(ctx: AdapterContext<C>): Promise<TaskResult>;
  refund?(ctx: AdapterContext<C> & { refund: { amount: Money } }): Promise<TaskResult>;
  parseCallback(request: Request): Promise<ParsedCallback>;
  redact(raw: unknown): unknown;
};
```

**Exported from:** `@nexload-sdk/payment`

Public type exported by @nexload-sdk/payment.

[Source](https://github.com/gecut/nexload-sdk/blob/main/packages/payment/src/adapter/types.ts#L98)

### `AttemptAmounts`

```ts
type AttemptAmounts = {
  baseAmount: Money;
  adjustmentAmount: Money;
  payableAmount: Money;
};
```

**Exported from:** `@nexload-sdk/payment`

Public type exported by @nexload-sdk/payment.

[Source](https://github.com/gecut/nexload-sdk/blob/main/packages/payment/src/core/refund.ts#L6)

### `AttemptStatus`

```ts
type AttemptStatus =
  | "created"
  | "redirected"
  | "verifying"
  | "paid"
  | "failed"
  | "cancelled"
  | "expired"
  | "awaiting-review"
  | "rejected";
```

**Exported from:** `@nexload-sdk/payment`

Public type exported by @nexload-sdk/payment.

[Source](https://github.com/gecut/nexload-sdk/blob/main/packages/payment/src/core/status.ts#L1)

### `CallbackResultStatus`

```ts
type CallbackResultStatus = "paid" | "failed" | "cancelled" | "pending" | "error";
```

**Exported from:** `@nexload-sdk/payment/server`

The `status` query parameter of the result URL.

[Source](https://github.com/gecut/nexload-sdk/blob/main/packages/payment/src/server/callback.ts#L8)

### `ComputePayableInput`

```ts
type ComputePayableInput = {
  base: Money;
  percent: number;
  roundingStep: Money;
};
```

**Exported from:** `@nexload-sdk/payment`

Public type exported by @nexload-sdk/payment.

[Source](https://github.com/gecut/nexload-sdk/blob/main/packages/payment/src/core/pricing.ts#L3)

### `ComputePayableResult`

```ts
type ComputePayableResult = {
  base: Money;
  adjustment: Money;
  payable: Money;
};
```

**Exported from:** `@nexload-sdk/payment`

Public type exported by @nexload-sdk/payment.

[Source](https://github.com/gecut/nexload-sdk/blob/main/packages/payment/src/core/pricing.ts#L9)

### `CreateInvoiceInput`

```ts
type CreateInvoiceInput = {
  ref: { type: string; id: string };
  owner: string;
  amount: Money;
  items?: InvoiceItem[];
  expiresAt?: Date;
};
```

**Exported from:** `@nexload-sdk/payment/payload`

Public type exported by @nexload-sdk/payment.

[Source](https://github.com/gecut/nexload-sdk/blob/main/packages/payment/src/payload/invoices/invoice-api.ts#L24)

### `CredentialsFieldProps`

```ts
type CredentialsFieldProps = JSONFieldClientProps & {
  sealPublicKey: SealPublicKey;
  /** Credentials JSON Schema per method type, built by the plugin from each descriptor. */
  methodTypes: Record<string, CredentialsJsonSchema>;
};
```

**Exported from:** `@nexload-sdk/payment/payload/client`

Public type exported by @nexload-sdk/payment.

[Source](https://github.com/gecut/nexload-sdk/blob/main/packages/payment/src/payload/client/credentials-field.tsx#L20)

### `Customer`

```ts
type Customer = { mobile: string; nationalCode?: string };
```

**Exported from:** `@nexload-sdk/payment/server`

Public type exported by @nexload-sdk/payment.

[Source](https://github.com/gecut/nexload-sdk/blob/main/packages/payment/src/server/create-server.ts#L15)

### `DeliveryInput`

```ts
type DeliveryInput = { deliveredAt: Date; invoiceNumber: string; products: string[] };
```

**Exported from:** `@nexload-sdk/payment`

Public type exported by @nexload-sdk/payment.

[Source](https://github.com/gecut/nexload-sdk/blob/main/packages/payment/src/adapter/types.ts#L70)

### `Invoice`

```ts
type Invoice = {
  id: string;
  ref: { type: string; id: string };
  owner: string;
  amount: Money;
  items: InvoiceItem[];
  status: InvoiceStatus;
  expiresAt: Date | null;
};
```

**Exported from:** `@nexload-sdk/payment/payload`

Public type exported by @nexload-sdk/payment.

[Source](https://github.com/gecut/nexload-sdk/blob/main/packages/payment/src/payload/invoices/invoice-api.ts#L14)

### `InvoiceItem`

```ts
type InvoiceItem = { id: string; title: string; quantity: number; unitPrice: Money };
```

**Exported from:** `@nexload-sdk/payment`

Public type exported by @nexload-sdk/payment.

[Source](https://github.com/gecut/nexload-sdk/blob/main/packages/payment/src/adapter/types.ts#L68)

### `InvoiceStatus`

```ts
type InvoiceStatus = "open" | "awaiting-review" | "paid" | "partially-refunded" | "refunded" | "cancelled";
```

**Exported from:** `@nexload-sdk/payment`

Public type exported by @nexload-sdk/payment.

[Source](https://github.com/gecut/nexload-sdk/blob/main/packages/payment/src/core/status.ts#L12)

### `ListMethodsInput`

```ts
type ListMethodsInput = { invoiceId: string; ownerId: string; customer?: Customer };
```

**Exported from:** `@nexload-sdk/payment/server`

`ownerId` must come from the authenticated session, never from the request body.

[Source](https://github.com/gecut/nexload-sdk/blob/main/packages/payment/src/server/create-server.ts#L56)

### `ListMethodsResult`

```ts
type ListMethodsResult = {
  invoice: { id: string; amount: Money; status: InvoiceStatus; hasItems: boolean };
  methods: ListedMethod[];
};
```

**Exported from:** `@nexload-sdk/payment/server`

Public type exported by @nexload-sdk/payment.

[Source](https://github.com/gecut/nexload-sdk/blob/main/packages/payment/src/server/create-server.ts#L50)

### `ListedMethod`

```ts
type ListedMethod = {
  methodId: string;
  type: string;
  title: string;
  logoUrl?: string | undefined;
  adjustment: { percent: number; amount: Money };
  payable: Money;
  requiresItems: boolean;
  eligibilityCheck: boolean;
  mode: "sandbox" | "live";
  /** False when the provider's eligibility check said no, failed or timed out. */
  available: boolean;
};
```

**Exported from:** `@nexload-sdk/payment/server`

Public type exported by @nexload-sdk/payment.

[Source](https://github.com/gecut/nexload-sdk/blob/main/packages/payment/src/server/create-server.ts#L36)

### `MarkDeliveredInput`

```ts
type MarkDeliveredInput = { deliveredAt: Date; invoiceNumber: string; products: string[] };
```

**Exported from:** `@nexload-sdk/payment/payload`

Public type exported by @nexload-sdk/payment.

[Source](https://github.com/gecut/nexload-sdk/blob/main/packages/payment/src/payload/invoices/invoice-api.ts#L211)

### `MockAdapterOptions`

```ts
type MockAdapterOptions = {
  scenarios?: Record<string, MockScenario>;
  /** Keyed by authority (`mock-<attemptId>`). Default `succeeded`. */
  refundScenarios?: Record<string, MockRefundScenario>;
};
```

**Exported from:** `@nexload-sdk/payment/server/adapters`

Public type exported by @nexload-sdk/payment.

[Source](https://github.com/gecut/nexload-sdk/blob/main/packages/payment/src/server/adapters/mock.ts#L13)

### `MockRefundScenario`

```ts
type MockRefundScenario = "succeeded" | "pending" | "failed";
```

**Exported from:** `@nexload-sdk/payment/server/adapters`

Public type exported by @nexload-sdk/payment.

[Source](https://github.com/gecut/nexload-sdk/blob/main/packages/payment/src/server/adapters/mock.ts#L11)

### `MockScenario`

```ts
type MockScenario = "paid" | "failed" | "cancelled" | "pending" | "timeout" | "mismatch";
```

**Exported from:** `@nexload-sdk/payment/server/adapters`

Public type exported by @nexload-sdk/payment.

[Source](https://github.com/gecut/nexload-sdk/blob/main/packages/payment/src/server/adapters/mock.ts#L9)

### `ParsedCallback`

```ts
type ParsedCallback = {
  authority?: string;
  outcomeHint: "success" | "cancelled" | "failed" | "unknown";
  providerRef?: Record<string, unknown>;
};
```

**Exported from:** `@nexload-sdk/payment`

Public type exported by @nexload-sdk/payment.

[Source](https://github.com/gecut/nexload-sdk/blob/main/packages/payment/src/adapter/types.ts#L72)

### `PaymentAdapter`

```ts
type PaymentAdapter<C extends z.ZodObject = z.ZodObject> = AdapterImplementation<C> & {
  readonly descriptor: AdapterDescriptor<C>;
};
```

**Exported from:** `@nexload-sdk/payment`

Public type exported by @nexload-sdk/payment.

[Source](https://github.com/gecut/nexload-sdk/blob/main/packages/payment/src/adapter/types.ts#L111)

### `PaymentCmsClient`

```ts
type PaymentCmsClient = InferOperationsClient<typeof paymentContract>;
```

**Exported from:** `@nexload-sdk/payment/server`

The operations client API uses to reach CMS, authenticated with the service token (for example through `baseInit`).

[Source](https://github.com/gecut/nexload-sdk/blob/main/packages/payment/src/server/runtime.ts#L12)

### `PaymentErrorCode`

```ts
type PaymentErrorCode =
  | "INVOICE_NOT_OPEN"
  | "INVOICE_EXPIRED"
  | "METHOD_UNAVAILABLE"
  | "PRICE_CHANGED"
  | "IDEMPOTENCY_CONFLICT"
  | "REVIEW_PENDING"
  | "NOT_OWNER"
  | "ATTEMPT_NOT_FOUND"
  | "INVALID_TRANSITION"
  | "AUTHORITY_MISMATCH"
  | "AMOUNT_MISMATCH"
  | "GATEWAY_TIMEOUT"
  | "GATEWAY_ERROR"
  | "VERIFY_WINDOW_MISSED"
  | "INVALID_CREDENTIALS"
  | "TEST_CREDENTIALS_IN_LIVE"
  | "SEAL_KEY_UNKNOWN"
  | "SEAL_INVALID"
  | "REFUND_EXCEEDS_PAID"
  | "REFUND_NOT_SUPPORTED"
  | "DELIVERY_NOT_PENDING"
  | "ITEMS_SUM_MISMATCH";
```

**Exported from:** `@nexload-sdk/payment`

Public type exported by @nexload-sdk/payment.

[Source](https://github.com/gecut/nexload-sdk/blob/main/packages/payment/src/core/errors.ts#L1)

### `PaymentEvent`

```ts
type PaymentEvent = { name: PaymentEventName; invoiceId: string; payload: unknown };
```

**Exported from:** `@nexload-sdk/payment/payload`

Public type exported by @nexload-sdk/payment.

[Source](https://github.com/gecut/nexload-sdk/blob/main/packages/payment/src/payload/options.ts#L14)

### `PaymentEventHandlers`

```ts
type PaymentEventHandlers = Record<
  PaymentEventName,
  (event: PaymentEvent, req: PayloadRequest) => Promise<void> | void
>;
```

**Exported from:** `@nexload-sdk/payment/payload`

Public type exported by @nexload-sdk/payment.

[Source](https://github.com/gecut/nexload-sdk/blob/main/packages/payment/src/payload/options.ts#L16)

### `PaymentEventName`

```ts
type PaymentEventName = (typeof paymentEventNames)[number];
```

**Exported from:** `@nexload-sdk/payment/payload`

Public type exported by @nexload-sdk/payment.

[Source](https://github.com/gecut/nexload-sdk/blob/main/packages/payment/src/payload/collections/shared.ts#L20)

### `PaymentPluginOptions`

```ts
type PaymentPluginOptions = {
  /** Public half of the API's seal key pair. CMS seals credentials with it and can never open them. */
  sealPublicKey: { keyId: string; publicKey: string };
  /** Shared secret API sends as `Authorization: Bearer <serviceToken>` on every operation call. */
  serviceToken: string;
  /** Slug of the collection invoice owners live in. */
  ownerCollection: string;
  /** Decides who is a payment admin. Used by every admin access rule; there is no default. */
  isAdmin: (req: PayloadRequest) => boolean;
  methodTypes: readonly AdapterDescriptor[];
  cardToCard?: { enabled: boolean };
  /** Upload collection for card-to-card receipts. Without it, attempts have no `receipt` field. */
  receiptUploadCollection?: string;
  roundingStep?: Money;
  attemptTtlMs?: number;
  overdueDeliveryMs?: number;
  events?: Partial<PaymentEventHandlers>;
  logger?: Logger;
};
```

**Exported from:** `@nexload-sdk/payment/payload`

Public type exported by @nexload-sdk/payment.

[Source](https://github.com/gecut/nexload-sdk/blob/main/packages/payment/src/payload/options.ts#L21)

### `PaymentServer`

```ts
type PaymentServer = {
  listMethods(input: ListMethodsInput): Promise<ListMethodsResult>;
  start(input: StartInput): Promise<StartResult>;
  handleCallback(attemptId: string, request: Request): Promise<Response>;
  submitCardToCard(input: SubmitCardToCardInput): Promise<{ status: AttemptStatus }>;
  withdrawCardToCard(input: WithdrawCardToCardInput): Promise<{ status: AttemptStatus }>;
  /** Starts the reconciler and task worker (spec 7.6). Run one per deployment. */
  startWorker(options?: WorkerOptions): PaymentWorker;
};
```

**Exported from:** `@nexload-sdk/payment/server`

Public type exported by @nexload-sdk/payment.

[Source](https://github.com/gecut/nexload-sdk/blob/main/packages/payment/src/server/create-server.ts#L87)

### `PaymentServerOptions`

```ts
type PaymentServerOptions = {
  /** Operations client for `paymentContract`, sending the service token on every call. */
  cms: PaymentCmsClient;
  sealPrivateKeys: SealPrivateKey[];
  /** Base of the provider return URL; each attempt returns to `<callbackUrl>/<attemptId>`. */
  callbackUrl: string;
  /** Host page the browser lands on after a callback, with `attemptId` and `status` query parameters. */
  resultUrl: string;
  adapters: PaymentAdapter[];
  logger: Logger;
  fetch?: typeof fetch;
  /** How long opened credentials stay in memory. Default 60 s. */
  credentialsTtlMs?: number;
  /** Deadline for a provider `request` or `verify`. Default 15 s. */
  adapterTimeoutMs?: number;
  /** Deadline for a provider eligibility check while listing. Default 5 s. */
  eligibilityTimeoutMs?: number;
};
```

**Exported from:** `@nexload-sdk/payment/server`

Public type exported by @nexload-sdk/payment.

[Source](https://github.com/gecut/nexload-sdk/blob/main/packages/payment/src/server/create-server.ts#L17)

### `PaymentWorker`

```ts
type PaymentWorker = {
  /** Stops scheduling passes and resolves once a running pass has finished. */
  stop(): Promise<void>;
  /** Runs one reconcile pass and one task pass. Does nothing once the worker is stopped. */
  tick(): Promise<void>;
};
```

**Exported from:** `@nexload-sdk/payment/server`

Public type exported by @nexload-sdk/payment.

[Source](https://github.com/gecut/nexload-sdk/blob/main/packages/payment/src/server/worker.ts#L18)

### `Redirect`

```ts
type Redirect =
  | { method: "GET"; url: string }
  | { method: "POST"; url: string; fields: Record<string, string> };
```

**Exported from:** `@nexload-sdk/payment`

Public type exported by @nexload-sdk/payment.

[Source](https://github.com/gecut/nexload-sdk/blob/main/packages/payment/src/adapter/types.ts#L8)

### `RefundBreakdown`

```ts
type RefundBreakdown = { base: Money; adjustment: Money; total: Money };
```

**Exported from:** `@nexload-sdk/payment`

Public type exported by @nexload-sdk/payment.

[Source](https://github.com/gecut/nexload-sdk/blob/main/packages/payment/src/core/refund.ts#L12)

### `RequestResult`

```ts
type RequestResult = {
  authority: string;
  redirect: Redirect;
  providerRef?: Record<string, unknown>;
};
```

**Exported from:** `@nexload-sdk/payment`

Public type exported by @nexload-sdk/payment.

[Source](https://github.com/gecut/nexload-sdk/blob/main/packages/payment/src/adapter/types.ts#L92)

### `RunAdapterContractOptions`

```ts
type RunAdapterContractOptions = {
  adapter: PaymentAdapter;
  credentials: unknown;
  fixtures: AdapterFixture[];
};
```

**Exported from:** `@nexload-sdk/payment/testing`

Public type exported by @nexload-sdk/payment.

[Source](https://github.com/gecut/nexload-sdk/blob/main/packages/payment/src/testing/index.ts#L24)

### `SealKeyPair`

```ts
type SealKeyPair = { keyId: string; publicKey: string; privateKey: string };
```

**Exported from:** `@nexload-sdk/payment`

Public type exported by @nexload-sdk/payment.

[Source](https://github.com/gecut/nexload-sdk/blob/main/packages/payment/src/seal/seal.ts#L12)

### `SealPrivateKey`

```ts
type SealPrivateKey = { keyId: string; privateKey: string };
```

**Exported from:** `@nexload-sdk/payment/server`

Public type exported by @nexload-sdk/payment.

[Source](https://github.com/gecut/nexload-sdk/blob/main/packages/payment/src/server/credentials-cache.ts#L3)

### `StartInput`

```ts
type StartInput = {
  invoiceId: string;
  methodId: string;
  ownerId: string;
  idempotencyKey: string;
  expectedPayable: Money;
  customer?: Customer;
};
```

**Exported from:** `@nexload-sdk/payment/server`

`ownerId` must come from the authenticated session, never from the request body.

[Source](https://github.com/gecut/nexload-sdk/blob/main/packages/payment/src/server/create-server.ts#L59)

### `StartResult`

```ts
type StartResult =
  | { kind: "redirect"; attemptId: string; redirect: Redirect }
  | { kind: "card-to-card"; attemptId: string; card: { number: string; holderName: string; bankName: string }; payable: Money }
  /** A repeated start of a card-to-card attempt the customer already submitted: no card details. */
  | { kind: "awaiting-review"; attemptId: string; payable: Money };
```

**Exported from:** `@nexload-sdk/payment/server`

Public type exported by @nexload-sdk/payment.

[Source](https://github.com/gecut/nexload-sdk/blob/main/packages/payment/src/server/create-server.ts#L68)

### `SubmitCardToCardInput`

```ts
type SubmitCardToCardInput = {
  attemptId: string;
  ownerId: string;
  trackingCode: string;
  payerCardLast4: string;
  paidAt: string;
  receiptId?: string;
};
```

**Exported from:** `@nexload-sdk/payment/server`

`ownerId` must come from the authenticated session, never from the request body.

[Source](https://github.com/gecut/nexload-sdk/blob/main/packages/payment/src/server/create-server.ts#L75)

### `TaskResult`

```ts
type TaskResult = {
  status: "succeeded" | "pending" | "failed";
  refNumber?: string;
  failureCode?: PaymentErrorCode | string;
  providerData?: unknown;
};
```

**Exported from:** `@nexload-sdk/payment`

Outcome of a worker task (`deliver`, `cancel`, `update`, `refund`).

* `succeeded`: provider completed the operation.
* `pending`: provider accepted it but it is not final; poll again later.
* `failed`: provider rejected it; do not retry.
  A thrown error is transient: the worker retries.

[Source](https://github.com/gecut/nexload-sdk/blob/main/packages/payment/src/adapter/types.ts#L61)

### `VerifyResult`

```ts
type VerifyResult =
  | (VerifyResultFields & { status: "paid" | "already-verified"; verifiedAmount: Money })
  | (VerifyResultFields & { status: "pending" | "failed" | "cancelled" | "retryable"; verifiedAmount?: Money });
```

**Exported from:** `@nexload-sdk/payment`

A provider's verify or inquiry answer. A success (`paid`, `already-verified`) must carry the
amount the provider holds: without it the payment cannot be checked against the attempt, and API
treats the answer as `retryable` instead of recording it.

[Source](https://github.com/gecut/nexload-sdk/blob/main/packages/payment/src/adapter/types.ts#L27)

### `VerifyStatus`

```ts
type VerifyStatus = "paid" | "already-verified" | "pending" | "failed" | "cancelled" | "retryable";
```

**Exported from:** `@nexload-sdk/payment`

Public type exported by @nexload-sdk/payment.

[Source](https://github.com/gecut/nexload-sdk/blob/main/packages/payment/src/adapter/types.ts#L12)

### `WithdrawCardToCardInput`

```ts
type WithdrawCardToCardInput = { attemptId: string; ownerId: string };
```

**Exported from:** `@nexload-sdk/payment/server`

`ownerId` must come from the authenticated session, never from the request body.

[Source](https://github.com/gecut/nexload-sdk/blob/main/packages/payment/src/server/create-server.ts#L85)

### `WorkerOptions`

```ts
type WorkerOptions = {
  /** Time between passes. Default: the smallest `reconcileAfterMs` among registered adapters, floored at 30 s. */
  intervalMs?: number;
  /** How long a claimed task stays this worker's before another worker may take it. Default 120 s. */
  leaseMs?: number;
};
```

**Exported from:** `@nexload-sdk/payment/server`

Public type exported by @nexload-sdk/payment.

[Source](https://github.com/gecut/nexload-sdk/blob/main/packages/payment/src/server/worker.ts#L11)

## Entrypoints and Runtime Constraints

* **Module format:** ESM only (`"type": "module"`), Node `>=20.9.0`.
* **`@nexload-sdk/payment`, `./server`, `./server/adapters`, `./testing`:** never import `payload`.
* **`@nexload-sdk/payment/payload`:** Payload server only (`payload >=3.85.0 <4.0.0`, `@nexload-sdk/payload-hooks`). Never imports `./server` and never calls `fetch`.
* **`@nexload-sdk/payment/payload/client`:** Payload admin panel only (`@payloadcms/ui`, `react`).
* **Database:** SQL adapters only. MongoDB is not supported.
* **Bin:** `nexload-payment-keygen` prints a seal key pair.
* **Errors:** `PaymentError` with `code` and Persian `messageFa`. `isPaymentError(error)` and `error instanceof PaymentError` both work across entry points.

## Error Codes Hosts Usually Map

| Code | Where | Meaning |
| --- | --- | --- |
| `PRICE_CHANGED` | `start` | Payable changed since `listMethods`; re-list and confirm. |
| `IDEMPOTENCY_CONFLICT` | `start` | Same `idempotencyKey` reused for another method. |
| `INVALID_TRANSITION` | `start`, card-to-card | Attempt or invoice is not in a state that allows the call; status in `details`. |
| `INVOICE_NOT_OPEN` | `start`, `cancelInvoice` | Invoice is paid, cancelled or expired. |
| `ITEMS_SUM_MISMATCH` | `createInvoice`, refunds (400) | Items do not add up to the amount. |
| `REFUND_EXCEEDS_PAID` | refunds (409) | Refunded total would pass the paid amount. |
| `REFUND_NOT_SUPPORTED` | refunds (400) | Adapter lacks the `cancel` / `update` capability for a provider refund. |
| `DELIVERY_NOT_PENDING` | `markDelivered` | Invoice is not waiting for delivery. |

## Logging Events Worth Alerting On

Structured logs use `@nexload-sdk/logger` (children `payment.payload` on CMS and `payment.server` on API). Adapter errors are logged as `name` and `code` only.

| Event | Level | Meaning |
| --- | --- | --- |
| `payment.attempt.unresolved` | `error` | Attempt still unresolved 24 h past its verify deadline. |
| `payment.attempt.method_missing` | `error` | Stuck attempt whose payment method was deleted. |
| `payment.attempt.adapter_missing` | `error` | Stuck attempt whose type has no adapter registered on API. |
| `payment.provider.verified_amount_missing` | `error` | Adapter reported success without `verifiedAmount`; treated as retryable. |
| `payment.verification.amount_mismatched` | `error` | Provider verified a different amount than payable. |
| `payment.attempt.paid_after_end` | `warn` | Provider success arrived after the attempt had ended; it was settled. |
| `payment.callback.authority_mismatched` | `error` | Callback authority did not match the attempt (possible forgery); nothing changed. |
| `payment.service_token.rejected` | `warn` | An operations call arrived with a wrong service token. |
