# API Reference & Compatibility

Public exports, runtime constraints, error codes and logging events.

**Topic:** api
**Package:** `@nexload-sdk/payment` v0.2.0
**Canonical page:** https://gecut.github.io/nexload-sdk/packages/payment/api/
The inventory is generated from the package source exports across `.`, `./payload`, `./payload/client`, `./server`, `./server/adapters` and `./testing`.

## Functions

### `CardReviewActions`

```ts
CardReviewActions() => JSX.Element
```

**Exported from:** `@nexload-sdk/payment/payload/client`

Approve or reject a card-to-card submission waiting for review.

[Source](https://github.com/gecut/nexload-sdk/blob/main/packages/payment/src/payload/client/actions.tsx#L45)

### `ConnectionTestAction`

```ts
ConnectionTestAction() => JSX.Element
```

**Exported from:** `@nexload-sdk/payment/payload/client`

Asks the provider whether it accepts the credentials of the form, saved or not. The browser sends them sealed, and
only API can open them. A result goes away once a value that it belongs to changes, and with each save.

[Source](https://github.com/gecut/nexload-sdk/blob/main/packages/payment/src/payload/client/connection-test.tsx#L18)

### `RefundAction`

```ts
RefundAction() => JSX.Element
```

**Exported from:** `@nexload-sdk/payment/payload/client`

Record a manual refund or queue a provider refund for a paid invoice.

[Source](https://github.com/gecut/nexload-sdk/blob/main/packages/payment/src/payload/client/actions.tsx#L105)

### `SavedFilters`

```ts
SavedFilters({ filters }: { filters: SavedFilter[]; }) => JSX.Element | null
```

**Exported from:** `@nexload-sdk/payment/payload/client`

Preset filter links above a list table. The links are built after mount: the overdue cut-off
depends on the current time, which would differ between server render and hydration.

[Source](https://github.com/gecut/nexload-sdk/blob/main/packages/payment/src/payload/client/saved-filters.tsx#L9)

### `SealedCredentialsField`

```ts
SealedCredentialsField({ path, field, publicKey, purpose, schemas, discriminatorField, flagField, readOnly }: SealedCredentialsFieldProps) => JSX.Element | null
```

**Exported from:** `@nexload-sdk/payment/payload/client`

Write-only credentials input. The typed values live only in this component's state. They are
checked against the selected schema and, only when they pass, sealed in the browser with the
project public key; only the token goes into the form, so neither Payload form state nor CMS ever
holds the plaintext.

[Source](https://github.com/gecut/nexload-sdk/blob/main/packages/seal/src/payload/client/sealed-credentials-field.tsx#L82)

### `TaskRetryAction`

```ts
TaskRetryAction() => JSX.Element
```

**Exported from:** `@nexload-sdk/payment/payload/client`

Queue a task that failed for good again.

[Source](https://github.com/gecut/nexload-sdk/blob/main/packages/payment/src/payload/client/actions.tsx#L201)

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

[Source](https://github.com/gecut/nexload-sdk/blob/main/packages/payment/src/core/status.ts#L43)

### `canTransitionInvoice`

```ts
canTransitionInvoice(from: InvoiceStatus, to: InvoiceStatus) => boolean
```

**Exported from:** `@nexload-sdk/payment`

Public function exported by @nexload-sdk/payment.

[Source](https://github.com/gecut/nexload-sdk/blob/main/packages/payment/src/core/status.ts#L47)

### `cancelInvoice`

```ts
cancelInvoice(req: PayloadRequest, id: string) => Promise<Invoice>
```

**Exported from:** `@nexload-sdk/payment/payload`

Cancels an open invoice and, in the same transaction, its card-to-card attempts that were not submitted. Attempts at a
provider stay: a customer who is there can still pay, and that payment is recorded as a late one. Throws
`INVOICE_NOT_OPEN` when the invoice is in any other status.

[Source](https://github.com/gecut/nexload-sdk/blob/main/packages/payment/src/payload/invoices/invoice-api.ts#L178)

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

[Source](https://github.com/gecut/nexload-sdk/blob/main/packages/payment/src/payload/invoices/invoice-api.ts#L136)

### `createPaymentServer`

```ts
createPaymentServer(options: PaymentServerOptions) => PaymentServer
```

**Exported from:** `@nexload-sdk/payment/server`

The API side of the payment engine (spec 4, 7.1 to 7.3, 7.6). It reaches CMS only through the
`paymentContract` operations client, opens sealed credentials in memory and talks to providers
through the registered adapters.

[Source](https://github.com/gecut/nexload-sdk/blob/main/packages/payment/src/server/create-server.ts#L192)

### `defineAdapter`

```ts
defineAdapter<C extends z.ZodObject>(descriptor: AdapterDescriptor<C>, impl: AdapterImplementation<C>) => PaymentAdapter<C>
```

**Exported from:** `@nexload-sdk/payment`

Public function exported by @nexload-sdk/payment.

[Source](https://github.com/gecut/nexload-sdk/blob/main/packages/payment/src/adapter/define.ts#L21)

### `defineAdapterDescriptor`

```ts
defineAdapterDescriptor<C extends z.ZodObject>(d: AdapterDescriptor<C>) => Readonly<AdapterDescriptor<C>>
```

**Exported from:** `@nexload-sdk/payment`

Public function exported by @nexload-sdk/payment.

[Source](https://github.com/gecut/nexload-sdk/blob/main/packages/payment/src/adapter/define.ts#L10)

### `isPaymentError`

```ts
isPaymentError(value: unknown) => value is PaymentError
```

**Exported from:** `@nexload-sdk/payment`

Public function exported by @nexload-sdk/payment.

[Source](https://github.com/gecut/nexload-sdk/blob/main/packages/payment/src/core/errors.ts#L86)

### `markDelivered`

```ts
markDelivered(req: PayloadRequest, invoiceId: string, input: MarkDeliveredInput) => Promise<Invoice>
```

**Exported from:** `@nexload-sdk/payment/payload`

The host reports fulfilment of a paid invoice whose provider settles only after Delivery (spec
7.8): `delivery.status` moves `pending | failed → queued` as one conditional update, the delivery
details are stored, and a `deliver` task is queued for API's worker, in one transaction. Any other
delivery status (`not-required`, which it also is after the provider cancelled the purchase, already
`queued` or `delivered`) is `DELIVERY_NOT_PENDING`: the
provider ignores new data on a second Delivery, so it is never sent twice. Malformed input is a
`TypeError`.

[Source](https://github.com/gecut/nexload-sdk/blob/main/packages/payment/src/payload/invoices/invoice-api.ts#L275)

### `mockAdapter`

```ts
mockAdapter(options?: MockAdapterOptions) => PaymentAdapter<ZodObject<{ merchant: ZodString; }, $strip>>
```

**Exported from:** `@nexload-sdk/payment/server/adapters`

Public function exported by @nexload-sdk/payment.

[Source](https://github.com/gecut/nexload-sdk/blob/main/packages/payment/src/server/adapters/mock.ts#L26)

### `paymentPlugin`

```ts
paymentPlugin(pluginOptions: PaymentPluginOptions) => Plugin
```

**Exported from:** `@nexload-sdk/payment/payload`

Public function exported by @nexload-sdk/payment.

[Source](https://github.com/gecut/nexload-sdk/blob/main/packages/payment/src/payload/plugin.ts#L33)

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

[Source](https://github.com/gecut/nexload-sdk/blob/main/packages/payment/src/testing/index.ts#L116)

### `snapppayAdapter`

```ts
snapppayAdapter(options?: SnapppayAdapterOptions) => PaymentAdapter<ZodObject<{ baseUrl: ZodString; clientId: ZodString; clientSecret: ZodString; username: ZodString; password: ZodString; }, $strip>>
```

**Exported from:** `@nexload-sdk/payment/server/adapters`

Public function exported by @nexload-sdk/payment.

[Source](https://github.com/gecut/nexload-sdk/blob/main/packages/payment/src/server/adapters/snapppay.ts#L338)

### `sourcesOf`

```ts
sourcesOf(target: AttemptStatus) => readonly AttemptStatus[]
```

**Exported from:** `@nexload-sdk/payment`

Every attempt status that has a transition into `target`, in table order. The table above is the only place transitions are written.

[Source](https://github.com/gecut/nexload-sdk/blob/main/packages/payment/src/core/status.ts#L39)

## Classes

### `PaymentError`

```ts
class PaymentError
```

**Exported from:** `@nexload-sdk/payment`

Public classe exported by @nexload-sdk/payment.

[Source](https://github.com/gecut/nexload-sdk/blob/main/packages/payment/src/core/errors.ts#L67)

## Constants

### `AttemptStatusSchema`

```ts
AttemptStatusSchema: z.ZodEnum<{ created: "created"; "awaiting-review": "awaiting-review"; paid: "paid"; cancelled: "cancelled"; redirected: "redirected"; verifying: "verifying"; failed: "failed"; expired: "expired"; rejected: "rejected"; }>
```

**Exported from:** `@nexload-sdk/payment`

Public constant exported by @nexload-sdk/payment.

[Source](https://github.com/gecut/nexload-sdk/blob/main/packages/payment/src/contract/schemas.ts#L31)

### `ConnectionTestInputSchema`

```ts
ConnectionTestInputSchema: z.ZodObject<{ type: z.ZodString; mode: z.ZodEnum<{ sandbox: "sandbox"; live: "live"; }>; sealedCredentials: z.ZodString; }, z.core.$strip>
```

**Exported from:** `@nexload-sdk/payment`

Public constant exported by @nexload-sdk/payment.

[Source](https://github.com/gecut/nexload-sdk/blob/main/packages/payment/src/contract/connection-test.ts#L10)

### `ConnectionTestResultSchema`

```ts
ConnectionTestResultSchema: z.ZodObject<{ status: z.ZodEnum<{ ok: "ok"; unknown: "unknown"; failed: "failed"; }>; code: z.ZodOptional<z.ZodString>; message: z.ZodOptional<z.ZodString>; }, z.core.$strip>
```

**Exported from:** `@nexload-sdk/payment`

Public constant exported by @nexload-sdk/payment.

[Source](https://github.com/gecut/nexload-sdk/blob/main/packages/payment/src/contract/connection-test.ts#L16)

### `CustomerSchema`

```ts
CustomerSchema: z.ZodObject<{ mobile: z.ZodString; nationalCode: z.ZodOptional<z.ZodString>; }, z.core.$strip>
```

**Exported from:** `@nexload-sdk/payment`

Public constant exported by @nexload-sdk/payment.

[Source](https://github.com/gecut/nexload-sdk/blob/main/packages/payment/src/contract/schemas.ts#L26)

### `InvoiceItemSchema`

```ts
InvoiceItemSchema: z.ZodObject<{ id: z.ZodString; title: z.ZodString; quantity: z.ZodNumber; unitPrice: z.ZodObject<{ amount: z.ZodNumber; unit: z.ZodEnum<{ IRR: "IRR"; IRT: "IRT"; }>; }, z.core.$strip>; }, z.core.$strip>
```

**Exported from:** `@nexload-sdk/payment`

Public constant exported by @nexload-sdk/payment.

[Source](https://github.com/gecut/nexload-sdk/blob/main/packages/payment/src/contract/schemas.ts#L19)

### `InvoiceStatusSchema`

```ts
InvoiceStatusSchema: z.ZodEnum<{ open: "open"; "awaiting-review": "awaiting-review"; paid: "paid"; "partially-refunded": "partially-refunded"; refunded: "refunded"; cancelled: "cancelled"; }>
```

**Exported from:** `@nexload-sdk/payment`

Public constant exported by @nexload-sdk/payment.

[Source](https://github.com/gecut/nexload-sdk/blob/main/packages/payment/src/contract/schemas.ts#L43)

### `ModeSchema`

```ts
ModeSchema: z.ZodEnum<{ sandbox: "sandbox"; live: "live"; }>
```

**Exported from:** `@nexload-sdk/payment`

Public constant exported by @nexload-sdk/payment.

[Source](https://github.com/gecut/nexload-sdk/blob/main/packages/payment/src/contract/schemas.ts#L54)

### `MoneySchema`

```ts
MoneySchema: z.ZodObject<{ amount: z.ZodNumber; unit: z.ZodEnum<{ IRR: "IRR"; IRT: "IRT"; }>; }, z.core.$strip>
```

**Exported from:** `@nexload-sdk/payment`

Public constant exported by @nexload-sdk/payment.

[Source](https://github.com/gecut/nexload-sdk/blob/main/packages/payment/src/contract/schemas.ts#L3)

### `PAYMENT_SEAL_PURPOSE`

```ts
PAYMENT_SEAL_PURPOSE: "nexload:payment"
```

**Exported from:** `@nexload-sdk/payment`

Seal purpose of payment credentials. CMS seals and API opens with this same value, so a value
sealed for another nexload package never opens as payment credentials.

[Source](https://github.com/gecut/nexload-sdk/blob/main/packages/payment/src/core/seal.ts#L5)

### `ProviderRefSchema`

```ts
ProviderRefSchema: z.ZodRecord<z.ZodString, z.ZodUnknown>
```

**Exported from:** `@nexload-sdk/payment`

Public constant exported by @nexload-sdk/payment.

[Source](https://github.com/gecut/nexload-sdk/blob/main/packages/payment/src/contract/schemas.ts#L58)

### `REDISPATCH_TASK_SLUG`

```ts
REDISPATCH_TASK_SLUG: "payment-redispatch-events"
```

**Exported from:** `@nexload-sdk/payment/payload`

Public constant exported by @nexload-sdk/payment.

[Source](https://github.com/gecut/nexload-sdk/blob/main/packages/payment/src/payload/events/jobs.ts#L9)

### `REVIEW_OVERDUE_TASK_SLUG`

```ts
REVIEW_OVERDUE_TASK_SLUG: "payment-card-review-overdue"
```

**Exported from:** `@nexload-sdk/payment/payload`

Public constant exported by @nexload-sdk/payment.

[Source](https://github.com/gecut/nexload-sdk/blob/main/packages/payment/src/payload/card-to-card/jobs.ts#L16)

### `RedirectSchema`

```ts
RedirectSchema: z.ZodDiscriminatedUnion<[z.ZodObject<{ method: z.ZodLiteral<"GET">; url: z.ZodString; }, z.core.$strip>, z.ZodObject<{ method: z.ZodLiteral<"POST">; url: z.ZodString; fields: z.ZodRecord<z.ZodString, z.ZodString>; }, z.core.$strip>], "method">
```

**Exported from:** `@nexload-sdk/payment`

Public constant exported by @nexload-sdk/payment.

[Source](https://github.com/gecut/nexload-sdk/blob/main/packages/payment/src/contract/schemas.ts#L14)

### `SealedCredentialsSchema`

```ts
SealedCredentialsSchema: z.ZodNullable<z.ZodString>
```

**Exported from:** `@nexload-sdk/payment`

Public constant exported by @nexload-sdk/payment.

[Source](https://github.com/gecut/nexload-sdk/blob/main/packages/payment/src/contract/schemas.ts#L56)

### `SignedMoneySchema`

```ts
SignedMoneySchema: z.ZodObject<{ amount: z.ZodNumber; unit: z.ZodEnum<{ IRR: "IRR"; IRT: "IRT"; }>; }, z.core.$strip>
```

**Exported from:** `@nexload-sdk/payment`

An amount that can be below zero. Only a method adjustment uses it: a discount is negative.

[Source](https://github.com/gecut/nexload-sdk/blob/main/packages/payment/src/contract/schemas.ts#L9)

### `TaskKindSchema`

```ts
TaskKindSchema: z.ZodEnum<{ cancel: "cancel"; update: "update"; deliver: "deliver"; }>
```

**Exported from:** `@nexload-sdk/payment`

Public constant exported by @nexload-sdk/payment.

[Source](https://github.com/gecut/nexload-sdk/blob/main/packages/payment/src/contract/schemas.ts#L60)

### `VerifyReportSchema`

```ts
VerifyReportSchema: z.ZodObject<{ status: z.ZodEnum<{ paid: "paid"; cancelled: "cancelled"; failed: "failed"; "already-verified": "already-verified"; pending: "pending"; retryable: "retryable"; }>; verifiedAmount: z.ZodOptional<z.ZodObject<{ amount: z.ZodNumber; unit: z.ZodEnum<{ IRR: "IRR"; IRT: "IRT"; }>; }, z.core.$strip>>; refNumber: z.ZodOptional<z.ZodString>; cardMasked: z.ZodOptional<z.ZodString>; failureCode: z.ZodOptional<z.ZodString>; providerData: z.ZodOptional<z.ZodUnknown>; providerRef: z.ZodOptional<z.ZodRecord<z.ZodString, z.ZodUnknown>>; }, z.core.$strip>
```

**Exported from:** `@nexload-sdk/payment`

Public constant exported by @nexload-sdk/payment.

[Source](https://github.com/gecut/nexload-sdk/blob/main/packages/payment/src/contract/schemas.ts#L62)

### `VerifyStatusSchema`

```ts
VerifyStatusSchema: z.ZodEnum<{ paid: "paid"; cancelled: "cancelled"; failed: "failed"; "already-verified": "already-verified"; pending: "pending"; retryable: "retryable"; }>
```

**Exported from:** `@nexload-sdk/payment`

Public constant exported by @nexload-sdk/payment.

[Source](https://github.com/gecut/nexload-sdk/blob/main/packages/payment/src/contract/schemas.ts#L52)

### `mockDescriptor`

```ts
mockDescriptor: Readonly<import("@nexload-sdk/payment").AdapterDescriptor<z.ZodObject<{ merchant: z.ZodString; }, z.core.$strip>>>
```

**Exported from:** `@nexload-sdk/payment`

Public constant exported by @nexload-sdk/payment.

[Source](https://github.com/gecut/nexload-sdk/blob/main/packages/payment/src/adapter/mock-descriptor.ts#L5)

### `paymentContract`

```ts
paymentContract: { readonly payment: { readonly listMethods: import("@nexload-sdk/payload-operations").CMSOperation<z.ZodObject<{ invoiceId: z.ZodString; ownerId: z.ZodString; }, z.core.$strip>, z.ZodObject<{ invoice: z.ZodObject<{ id: z.ZodString; amount: z.ZodObject<{ amount: z.ZodNumber; unit: z.ZodEnum<{ IRR: "IRR"; IRT: "IRT"; }>; }, z.core.$strip>; status: z.ZodEnum<{ open: "open"; "awaiting-review": "awaiting-review"; paid: "paid"; "partially-refunded": "partially-refunded"; refunded: "refunded"; cancelled: "cancelled"; }>; hasItems: z.ZodBoolean; }, z.core.$strip>; methods: z.ZodArray<z.ZodObject<{ methodId: z.ZodString; type: z.ZodString; title: z.ZodString; logoUrl: z.ZodOptional<z.ZodString>; adjustment: z.ZodObject<{ percent: z.ZodNumber; amount: z.ZodObject<{ amount: z.ZodNumber; unit: z.ZodEnum<{ IRR: "IRR"; IRT: "IRT"; }>; }, z.core.$strip>; }, z.core.$strip>; payable: z.ZodObject<{ amount: z.ZodNumber; unit: z.ZodEnum<{ IRR: "IRR"; IRT: "IRT"; }>; }, z.core.$strip>; requiresItems: z.ZodBoolean; eligibilityCheck: z.ZodBoolean; mode: z.ZodEnum<{ sandbox: "sandbox"; live: "live"; }>; sealedCredentials: z.ZodNullable<z.ZodString>; }, z.core.$strip>>; }, z.core.$strip>, NoInfer<{ INVOICE_NOT_OPEN: ErrorDefinition; INVOICE_EXPIRED: ErrorDefinition; NOT_OWNER: ErrorDefinition; }>>; readonly startAttempt: import("@nexload-sdk/payload-operations").CMSOperation<z.ZodObject<{ invoiceId: z.ZodString; methodId: z.ZodString; ownerId: z.ZodString; idempotencyKey: z.ZodString; expectedPayable: z.ZodObject<{ amount: z.ZodNumber; unit: z.ZodEnum<{ IRR: "IRR"; IRT: "IRT"; }>; }, z.core.$strip>; customer: z.ZodOptional<z.ZodObject<{ mobile: z.ZodString; nationalCode: z.ZodOptional<z.ZodString>; }, z.core.$strip>>; }, z.core.$strip>, z.ZodObject<{ attemptId: z.ZodString; status: z.ZodEnum<{ created: "created"; "awaiting-review": "awaiting-review"; paid: "paid"; cancelled: "cancelled"; redirected: "redirected"; verifying: "verifying"; failed: "failed"; expired: "expired"; rejected: "rejected"; }>; payable: z.ZodObject<{ amount: z.ZodNumber; unit: z.ZodEnum<{ IRR: "IRR"; IRT: "IRT"; }>; }, z.core.$strip>; methodType: z.ZodString; mode: z.ZodEnum<{ sandbox: "sandbox"; live: "live"; }>; sealedCredentials: z.ZodNullable<z.ZodString>; items: z.ZodOptional<z.ZodArray<z.ZodObject<{ id: z.ZodString; title: z.ZodString; quantity: z.ZodNumber; unitPrice: z.ZodObject<{ amount: z.ZodNumber; unit: z.ZodEnum<{ IRR: "IRR"; IRT: "IRT"; }>; }, z.core.$strip>; }, z.core.$strip>>>; card: z.ZodOptional<z.ZodObject<{ number: z.ZodString; holderName: z.ZodString; bankName: z.ZodString; }, z.core.$strip>>; redirect: z.ZodOptional<z.ZodDiscriminatedUnion<[z.ZodObject<{ method: z.ZodLiteral<"GET">; url: z.ZodString; }, z.core.$strip>, z.ZodObject<{ method: z.ZodLiteral<"POST">; url: z.ZodString; fields: z.ZodRecord<z.ZodString, z.ZodString>; }, z.core.$strip>], "method">>; ref: z.ZodOptional<z.ZodObject<{ type: z.ZodString; id: z.ZodString; }, z.core.$strip>>; }, z.core.$strip>, NoInfer<{ INVOICE_NOT_OPEN: ErrorDefinition; INVOICE_EXPIRED: ErrorDefinition; METHOD_UNAVAILABLE: ErrorDefinition; PRICE_CHANGED: ErrorDefinition; IDEMPOTENCY_CONFLICT: ErrorDefinition; REVIEW_PENDING: ErrorDefinition; VERIFICATION_IN_PROGRESS: ErrorDefinition; NOT_OWNER: ErrorDefinition; INVALID_TRANSITION: ErrorDefinition; ITEMS_SUM_MISMATCH: ErrorDefinition; }>>; readonly attachAuthority: import("@nexload-sdk/payload-operations").CMSOperation<z.ZodObject<{ attemptId: z.ZodString; authority: z.ZodString; redirect: z.ZodDiscriminatedUnion<[z.ZodObject<{ method: z.ZodLiteral<"GET">; url: z.ZodString; }, z.core.$strip>, z.ZodObject<{ method: z.ZodLiteral<"POST">; url: z.ZodString; fields: z.ZodRecord<z.ZodString, z.ZodString>; }, z.core.$strip>], "method">; providerRef: z.ZodOptional<z.ZodRecord<z.ZodString, z.ZodUnknown>>; }, z.core.$strip>, z.ZodObject<{ status: z.ZodEnum<{ created: "created"; "awaiting-review": "awaiting-review"; paid: "paid"; cancelled: "cancelled"; redirected: "redirected"; verifying: "verifying"; failed: "failed"; expired: "expired"; rejected: "rejected"; }>; }, z.core.$strip>, NoInfer<{ ATTEMPT_NOT_FOUND: ErrorDefinition; INVALID_TRANSITION: ErrorDefinition; }>>; readonly failAttempt: import("@nexload-sdk/payload-operations").CMSOperation<z.ZodObject<{ attemptId: z.ZodString; code: z.ZodString; }, z.core.$strip>, z.ZodObject<{ status: z.ZodEnum<{ created: "created"; "awaiting-review": "awaiting-review"; paid: "paid"; cancelled: "cancelled"; redirected: "redirected"; verifying: "verifying"; failed: "failed"; expired: "expired"; rejected: "rejected"; }>; }, z.core.$strip>, NoInfer<{ ATTEMPT_NOT_FOUND: ErrorDefinition; INVALID_TRANSITION: ErrorDefinition; }>>; readonly beginVerify: import("@nexload-sdk/payload-operations").CMSOperation<z.ZodObject<{ attemptId: z.ZodString; peek: z.ZodOptional<z.ZodBoolean>; callbackRef: z.ZodOptional<z.ZodRecord<z.ZodString, z.ZodUnknown>>; }, z.core.$strip>, z.ZodDiscriminatedUnion<[z.ZodObject<{ state: z.ZodLiteral<"verify">; payable: z.ZodObject<{ amount: z.ZodNumber; unit: z.ZodEnum<{ IRR: "IRR"; IRT: "IRT"; }>; }, z.core.$strip>; methodType: z.ZodString; mode: z.ZodEnum<{ sandbox: "sandbox"; live: "live"; }>; sealedCredentials: z.ZodNullable<z.ZodString>; authority: z.ZodString; providerRef: z.ZodOptional<z.ZodRecord<z.ZodString, z.ZodUnknown>>; }, z.core.$strip>, z.ZodObject<{ state: z.ZodLiteral<"final">; status: z.ZodEnum<{ created: "created"; "awaiting-review": "awaiting-review"; paid: "paid"; cancelled: "cancelled"; redirected: "redirected"; verifying: "verifying"; failed: "failed"; expired: "expired"; rejected: "rejected"; }>; invoiceId: z.ZodString; late: z.ZodOptional<z.ZodBoolean>; }, z.core.$strip>], "state">, NoInfer<{ ATTEMPT_NOT_FOUND: ErrorDefinition; INVALID_TRANSITION: ErrorDefinition; }>>; readonly recordVerification: import("@nexload-sdk/payload-operations").CMSOperation<z.ZodObject<{ attemptId: z.ZodString; result: z.ZodObject<{ status: z.ZodEnum<{ paid: "paid"; cancelled: "cancelled"; failed: "failed"; "already-verified": "already-verified"; pending: "pending"; retryable: "retryable"; }>; verifiedAmount: z.ZodOptional<z.ZodObject<{ amount: z.ZodNumber; unit: z.ZodEnum<{ IRR: "IRR"; IRT: "IRT"; }>; }, z.core.$strip>>; refNumber: z.ZodOptional<z.ZodString>; cardMasked: z.ZodOptional<z.ZodString>; failureCode: z.ZodOptional<z.ZodString>; providerData: z.ZodOptional<z.ZodUnknown>; providerRef: z.ZodOptional<z.ZodRecord<z.ZodString, z.ZodUnknown>>; }, z.core.$strip>; callbackRef: z.ZodOptional<z.ZodRecord<z.ZodString, z.ZodUnknown>>; abandoned: z.ZodOptional<z.ZodBoolean>; }, z.core.$strip>, z.ZodObject<{ attemptStatus: z.ZodEnum<{ created: "created"; "awaiting-review": "awaiting-review"; paid: "paid"; cancelled: "cancelled"; redirected: "redirected"; verifying: "verifying"; failed: "failed"; expired: "expired"; rejected: "rejected"; }>; invoiceStatus: z.ZodEnum<{ open: "open"; "awaiting-review": "awaiting-review"; paid: "paid"; "partially-refunded": "partially-refunded"; refunded: "refunded"; cancelled: "cancelled"; }>; invoiceId: z.ZodString; late: z.ZodOptional<z.ZodBoolean>; }, z.core.$strip>, NoInfer<{ ATTEMPT_NOT_FOUND: ErrorDefinition; INVALID_TRANSITION: ErrorDefinition; }>>; readonly submitCardToCard: import("@nexload-sdk/payload-operations").CMSOperation<z.ZodObject<{ attemptId: z.ZodString; ownerId: z.ZodString; trackingCode: z.ZodString; payerCardLast4: z.ZodString; paidAt: z.ZodISODateTime; receiptId: z.ZodOptional<z.ZodString>; }, z.core.$strip>, z.ZodObject<{ status: z.ZodEnum<{ created: "created"; "awaiting-review": "awaiting-review"; paid: "paid"; cancelled: "cancelled"; redirected: "redirected"; verifying: "verifying"; failed: "failed"; expired: "expired"; rejected: "rejected"; }>; }, z.core.$strip>, NoInfer<{ REVIEW_PENDING: ErrorDefinition; NOT_OWNER: ErrorDefinition; ATTEMPT_NOT_FOUND: ErrorDefinition; INVALID_TRANSITION: ErrorDefinition; }>>; readonly withdrawCardToCard: import("@nexload-sdk/payload-operations").CMSOperation<z.ZodObject<{ attemptId: z.ZodString; ownerId: z.ZodString; }, z.core.$strip>, z.ZodObject<{ status: z.ZodEnum<{ created: "created"; "awaiting-review": "awaiting-review"; paid: "paid"; cancelled: "cancelled"; redirected: "redirected"; verifying: "verifying"; failed: "failed"; expired: "expired"; rejected: "rejected"; }>; }, z.core.$strip>, NoInfer<{ NOT_OWNER: ErrorDefinition; ATTEMPT_NOT_FOUND: ErrorDefinition; INVALID_TRANSITION: ErrorDefinition; }>>; readonly listStuckAttempts: import("@nexload-sdk/payload-operations").CMSOperation<z.ZodObject<{ limit: z.ZodNumber; }, z.core.$strip>, z.ZodObject<{ attempts: z.ZodArray<z.ZodObject<{ attemptId: z.ZodString; methodType: z.ZodString; status: z.ZodEnum<{ created: "created"; "awaiting-review": "awaiting-review"; paid: "paid"; cancelled: "cancelled"; redirected: "redirected"; verifying: "verifying"; failed: "failed"; expired: "expired"; rejected: "rejected"; }>; authority: z.ZodOptional<z.ZodString>; providerRef: z.ZodOptional<z.ZodRecord<z.ZodString, z.ZodUnknown>>; payable: z.ZodObject<{ amount: z.ZodNumber; unit: z.ZodEnum<{ IRR: "IRR"; IRT: "IRT"; }>; }, z.core.$strip>; mode: z.ZodEnum<{ sandbox: "sandbox"; live: "live"; }>; sealedCredentials: z.ZodNullable<z.ZodString>; pastVerifyDeadline: z.ZodBoolean; createdAt: z.ZodISODateTime; }, z.core.$strip>>; }, z.core.$strip>, NoInfer<Readonly<Record<string, never>>>>; readonly claimTasks: import("@nexload-sdk/payload-operations").CMSOperation<z.ZodObject<{ limit: z.ZodNumber; leaseMs: z.ZodNumber; }, z.core.$strip>, z.ZodObject<{ tasks: z.ZodArray<z.ZodObject<{ taskId: z.ZodString; kind: z.ZodEnum<{ cancel: "cancel"; update: "update"; deliver: "deliver"; }>; attemptId: z.ZodString; methodType: z.ZodString; mode: z.ZodEnum<{ sandbox: "sandbox"; live: "live"; }>; sealedCredentials: z.ZodNullable<z.ZodString>; authority: z.ZodString; providerRef: z.ZodOptional<z.ZodRecord<z.ZodString, z.ZodUnknown>>; payable: z.ZodObject<{ amount: z.ZodNumber; unit: z.ZodEnum<{ IRR: "IRR"; IRT: "IRT"; }>; }, z.core.$strip>; payload: z.ZodUnknown; tries: z.ZodNumber; updatedAt: z.ZodISODateTime; claimedAt: z.ZodISODateTime; previousResult: z.ZodOptional<z.ZodUnknown>; }, z.core.$strip>>; }, z.core.$strip>, NoInfer<Readonly<Record<string, never>>>>; readonly reportTask: import("@nexload-sdk/payload-operations").CMSOperation<z.ZodObject<{ taskId: z.ZodString; claimedAt: z.ZodISODateTime; outcome: z.ZodEnum<{ failed: "failed"; succeeded: "succeeded"; retry: "retry"; }>; result: z.ZodOptional<z.ZodUnknown>; error: z.ZodOptional<z.ZodString>; }, z.core.$strip>, z.ZodObject<{ status: z.ZodString; }, z.core.$strip>, NoInfer<{ INVALID_TRANSITION: ErrorDefinition; }>>; }; }
```

**Exported from:** `@nexload-sdk/payment`

Public constant exported by @nexload-sdk/payment.

[Source](https://github.com/gecut/nexload-sdk/blob/main/packages/payment/src/contract/index.ts#L114)

### `paymentErrorMessagesFa`

```ts
paymentErrorMessagesFa: Record<PaymentErrorCode, string>
```

**Exported from:** `@nexload-sdk/payment`

Public constant exported by @nexload-sdk/payment.

[Source](https://github.com/gecut/nexload-sdk/blob/main/packages/payment/src/core/errors.ts#L27)

### `paymentEventNames`

```ts
paymentEventNames: readonly ["onInvoicePaid", "onInvoicePaidLate", "onInvoiceRefunded", "onInvoicePartiallyRefunded", "onInvoiceDelivered", "onAttemptFailed", "onCardToCardSubmitted", "onCardToCardRejected", "onCardToCardReviewOverdue", "onTaskFailed"]
```

**Exported from:** `@nexload-sdk/payment/payload`

Public constant exported by @nexload-sdk/payment.

[Source](https://github.com/gecut/nexload-sdk/blob/main/packages/payment/src/payload/collections/shared.ts#L7)

### `snapppayDescriptor`

```ts
snapppayDescriptor: Readonly<import("@nexload-sdk/payment").AdapterDescriptor<z.ZodObject<{ baseUrl: z.ZodString; clientId: z.ZodString; clientSecret: z.ZodString; username: z.ZodString; password: z.ZodString; }, z.core.$strip>>>
```

**Exported from:** `@nexload-sdk/payment`

SnappPay's online credit purchase. The merchant portal gives the base URL of production and of stage; public sources
disagree about both, so it is a part of the credentials. SnappPay documents no time limit for the verify, so
`verifyDeadlineMs` is a choice, as in Zibal's descriptor.

[Source](https://github.com/gecut/nexload-sdk/blob/main/packages/payment/src/adapter/snapppay-descriptor.ts#L10)

### `zibalAdapter`

```ts
zibalAdapter: import("@nexload-sdk/payment").PaymentAdapter<import("zod").ZodObject<{ merchant: import("zod").ZodString; }, import("zod/v4/core").$strip>>
```

**Exported from:** `@nexload-sdk/payment/server/adapters`

Public constant exported by @nexload-sdk/payment.

[Source](https://github.com/gecut/nexload-sdk/blob/main/packages/payment/src/server/adapters/zibal.ts#L148)

### `zibalDescriptor`

```ts
zibalDescriptor: Readonly<import("@nexload-sdk/payment").AdapterDescriptor<z.ZodObject<{ merchant: z.ZodString; }, z.core.$strip>>>
```

**Exported from:** `@nexload-sdk/payment`

Zibal's card gateway. Zibal documents no time limit for the verify, so `verifyDeadlineMs` is a choice: how long the
engine waits for a customer who never comes back.

[Source](https://github.com/gecut/nexload-sdk/blob/main/packages/payment/src/adapter/zibal-descriptor.ts#L12)

## Types

### `AdapterCapabilities`

```ts
type AdapterCapabilities = {
  inquiry?: true;
  eligibility?: true;
  deliver?: true;
  cancel?: true;
  update?: true;
  /** The adapter can check credentials without a payment. The admin panel shows its "Test connection" button for it. */
  testConnection?: true;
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
  /**
   * Only for `deliver`, `cancel` and `update`, and only when the provider has accepted this task before: what the
   * adapter answered with `pending`, with `providerData` as `redact` left it. Ask about that work then instead of
   * sending it again. A field that a later `pending` leaves out keeps its value.
   */
  previous?: { refNumber?: string; failureCode?: string; providerData?: unknown };
  /**
   * The invoice being paid, for the order id that some providers show in their panel. Only `request` gets it. `ref` is
   * what the host gave `createInvoice`; it is missing when CMS is older than this field.
   */
  invoice?: { id: string; ref?: { type: string; id: string } };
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

[Source](https://github.com/gecut/nexload-sdk/blob/main/packages/payment/src/adapter/types.ts#L92)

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
   * The provider does not allow a higher price for paying with it. CMS then refuses a method of this type with an
   * `adjustmentPercent` above 0.
   */
  forbidsSurcharge?: boolean;
  /**
   * Whether the provider sends the authority back on the callback. With `required`, the default, a callback without one
   * changes nothing: the reconciler asks the provider instead. Use `none` only for a provider that never sends it. Then
   * anyone who knows an attempt id can start a verify of that attempt.
   */
  callbackAuthority?: "required" | "none";
  /**
   * Method syntax on purpose: a descriptor for a specific credentials schema must still be
   * assignable to `AdapterDescriptor` (for example in `paymentPlugin({ methodTypes })`).
   */
  testCredentials?(c: z.output<C>): boolean;
};
```

**Exported from:** `@nexload-sdk/payment`

Public type exported by @nexload-sdk/payment.

[Source](https://github.com/gecut/nexload-sdk/blob/main/packages/payment/src/adapter/types.ts#L41)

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
  /** Passes only if the call rejects with an `Error` that has this `code`, a `PaymentError` or any other. Mutually exclusive with `expect`. */
  expectError?: { code: string };
};
```

**Exported from:** `@nexload-sdk/payment/testing`

Public type exported by @nexload-sdk/payment.

[Source](https://github.com/gecut/nexload-sdk/blob/main/packages/payment/src/testing/index.ts#L12)

### `AdapterImplementation`

```ts
type AdapterImplementation<C extends z.ZodObject = z.ZodObject> = {
  request(ctx: AdapterContext<C>): Promise<RequestResult>;
  verify(ctx: AdapterContext<C>): Promise<VerifyResult>;
  inquiry?(ctx: AdapterContext<C>): Promise<VerifyResult>;
  eligibility?(ctx: AdapterContext<C>): Promise<EligibilityResult>;
  deliver?(ctx: AdapterContext<C> & { delivery: DeliveryInput }): Promise<TaskResult>;
  cancel?(ctx: AdapterContext<C>): Promise<TaskResult>;
  update?(ctx: AdapterContext<C>): Promise<TaskResult>;
  /** Checks the credentials with a call that moves no money and reaches no customer. */
  testConnection?(ctx: ConnectionTestContext<C>): Promise<ConnectionTestResult>;
  parseCallback(request: Request): Promise<ParsedCallback>;
  redact(raw: unknown): unknown;
};
```

**Exported from:** `@nexload-sdk/payment`

Public type exported by @nexload-sdk/payment.

[Source](https://github.com/gecut/nexload-sdk/blob/main/packages/payment/src/adapter/types.ts#L143)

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

[Source](https://github.com/gecut/nexload-sdk/blob/main/packages/payment/src/server/callback.ts#L12)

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

### `ConnectionTestContext`

```ts
type ConnectionTestContext<C extends z.ZodObject = z.ZodObject> = Pick<AdapterContext<C>, "credentials" | "mode" | "callbackUrl" | "fetch" | "signal" | "logger">;
```

**Exported from:** `@nexload-sdk/payment`

What a connection test works with. No attempt exists: `callbackUrl` is the base that every attempt's address starts with.

[Source](https://github.com/gecut/nexload-sdk/blob/main/packages/payment/src/adapter/types.ts#L127)

### `ConnectionTestInput`

```ts
type ConnectionTestInput = z.output<typeof ConnectionTestInputSchema>;
```

**Exported from:** `@nexload-sdk/payment`

Public type exported by @nexload-sdk/payment.

[Source](https://github.com/gecut/nexload-sdk/blob/main/packages/payment/src/contract/connection-test.ts#L25)

### `ConnectionTestResult`

```ts
type ConnectionTestResult = {
  status: "ok" | "failed" | "unknown";
  /** Upper case with `_`, as in the code of an error. Goes into the log. */
  code?: string;
  /** What the admin should know or do, shown in the panel as it is. Never a credential or a raw text of the provider. */
  message?: string;
};
```

**Exported from:** `@nexload-sdk/payment`

Outcome of a connection test.

* `ok`: the provider accepted the credentials.
* `failed`: the provider refused the credentials, this server or the setup of the merchant.
* `unknown`: the answer says neither. A thrown error counts as this too.

[Source](https://github.com/gecut/nexload-sdk/blob/main/packages/payment/src/adapter/types.ts#L135)

### `CreateInvoiceInput`

```ts
type CreateInvoiceInput = {
  ref: { type: string; id: string };
  /** Id of the owner, as the collection stores it or as a string. */
  owner: string | number;
  amount: Money;
  items?: InvoiceItem[];
  expiresAt?: Date;
};
```

**Exported from:** `@nexload-sdk/payment/payload`

Public type exported by @nexload-sdk/payment.

[Source](https://github.com/gecut/nexload-sdk/blob/main/packages/payment/src/payload/invoices/invoice-api.ts#L29)

### `Customer`

```ts
type Customer = { mobile: string; nationalCode?: string };
```

**Exported from:** `@nexload-sdk/payment/server`

Public type exported by @nexload-sdk/payment.

[Source](https://github.com/gecut/nexload-sdk/blob/main/packages/payment/src/server/create-server.ts#L21)

### `DeliveryInput`

```ts
type DeliveryInput = { deliveredAt: Date; invoiceNumber: string; products: string[] };
```

**Exported from:** `@nexload-sdk/payment`

Public type exported by @nexload-sdk/payment.

[Source](https://github.com/gecut/nexload-sdk/blob/main/packages/payment/src/adapter/types.ts#L83)

### `EligibilityResult`

```ts
type EligibilityResult = { eligible: boolean; reason?: string; title?: string; description?: string };
```

**Exported from:** `@nexload-sdk/payment`

Answer of an eligibility check. `title` and `description` are texts of the provider for the customer, such as the instalments.

[Source](https://github.com/gecut/nexload-sdk/blob/main/packages/payment/src/adapter/types.ts#L124)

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

[Source](https://github.com/gecut/nexload-sdk/blob/main/packages/payment/src/payload/invoices/invoice-api.ts#L19)

### `InvoiceItem`

```ts
type InvoiceItem = { id: string; title: string; quantity: number; unitPrice: Money };
```

**Exported from:** `@nexload-sdk/payment`

Public type exported by @nexload-sdk/payment.

[Source](https://github.com/gecut/nexload-sdk/blob/main/packages/payment/src/adapter/types.ts#L81)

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

[Source](https://github.com/gecut/nexload-sdk/blob/main/packages/payment/src/server/create-server.ts#L80)

### `ListMethodsResult`

```ts
type ListMethodsResult = {
  invoice: { id: string; amount: Money; status: InvoiceStatus; hasItems: boolean };
  methods: ListedMethod[];
};
```

**Exported from:** `@nexload-sdk/payment/server`

Public type exported by @nexload-sdk/payment.

[Source](https://github.com/gecut/nexload-sdk/blob/main/packages/payment/src/server/create-server.ts#L74)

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
  /** False when no adapter is registered here for the type, or when the provider's eligibility check said no, failed or timed out. */
  available: boolean;
  /**
   * What the provider said in its eligibility check, when there was one. Show `title` and `description` to the customer
   * as text. `reason` says why the answer was no, such as `MOBILE_REQUIRED`; it is missing when the check failed.
   */
  eligibility?: { title?: string; description?: string; reason?: string };
};
```

**Exported from:** `@nexload-sdk/payment/server`

Public type exported by @nexload-sdk/payment.

[Source](https://github.com/gecut/nexload-sdk/blob/main/packages/payment/src/server/create-server.ts#L55)

### `MarkDeliveredInput`

```ts
type MarkDeliveredInput = { deliveredAt: Date; invoiceNumber: string; products: string[] };
```

**Exported from:** `@nexload-sdk/payment/payload`

Public type exported by @nexload-sdk/payment.

[Source](https://github.com/gecut/nexload-sdk/blob/main/packages/payment/src/payload/invoices/invoice-api.ts#L253)

### `MockAdapterOptions`

```ts
type MockAdapterOptions = {
  scenarios?: Record<string, MockScenario>;
};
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
  /** The authority that the callback carries. Leave it out only when the callback has none (see `callbackAuthority`). */
  authority?: string;
  outcomeHint: "success" | "cancelled" | "failed" | "unknown";
  providerRef?: Record<string, unknown>;
};
```

**Exported from:** `@nexload-sdk/payment`

Public type exported by @nexload-sdk/payment.

[Source](https://github.com/gecut/nexload-sdk/blob/main/packages/payment/src/adapter/types.ts#L85)

### `PaymentAdapter`

```ts
type PaymentAdapter<C extends z.ZodObject = z.ZodObject> = AdapterImplementation<C> & {
  readonly descriptor: AdapterDescriptor<C>;
};
```

**Exported from:** `@nexload-sdk/payment`

Public type exported by @nexload-sdk/payment.

[Source](https://github.com/gecut/nexload-sdk/blob/main/packages/payment/src/adapter/types.ts#L157)

### `PaymentCmsClient`

```ts
type PaymentCmsClient = InferOperationsClient<typeof paymentContract>;
```

**Exported from:** `@nexload-sdk/payment/server`

The operations client API uses to reach CMS, authenticated with the service token (for example through `baseInit`).

[Source](https://github.com/gecut/nexload-sdk/blob/main/packages/payment/src/server/runtime.ts#L14)

### `PaymentErrorCode`

```ts
type PaymentErrorCode =
  | "INVOICE_NOT_OPEN"
  | "INVOICE_EXPIRED"
  | "METHOD_UNAVAILABLE"
  | "PRICE_CHANGED"
  | "IDEMPOTENCY_CONFLICT"
  | "REVIEW_PENDING"
  | "VERIFICATION_IN_PROGRESS"
  | "NOT_OWNER"
  | "ATTEMPT_NOT_FOUND"
  | "INVALID_TRANSITION"
  | "AMOUNT_MISMATCH"
  | "GATEWAY_TIMEOUT"
  | "GATEWAY_ERROR"
  | "CMS_TIMEOUT"
  | "VERIFY_WINDOW_MISSED"
  | "INVALID_CREDENTIALS"
  | "TEST_CREDENTIALS_IN_LIVE"
  | "SEAL_KEY_UNKNOWN"
  | "SEAL_INVALID"
  | "REFUND_EXCEEDS_PAID"
  | "REFUND_NOT_SUPPORTED"
  | "REFUND_IN_PROGRESS"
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

An event as a handler gets it. The shape of `payload` depends on the name. Three of them decide about money:

* `onAttemptFailed` has `attemptId` and `failureCode`. With `AMOUNT_MISMATCH` the provider holds an amount that nobody agreed to, and
  the payload has `expectedAmount`, `verifiedAmount` (`null` when the provider named none) and `cancelQueued`. This
  event also comes for an attempt that had already ended, once per attempt.
* `onInvoicePaidLate` has `attemptId`, `methodType`, `amount`, `invoiceStatus` and `cancelQueued`.
* `onTaskFailed` has `taskId`, `kind`, `attemptId`, `tries` and `error`, and `refundId` for a refund.

When `cancelQueued` is true the engine already asks the provider to cancel, so do not give the money back yourself.
When `cancelQueued` is false the engine does nothing about it.

If that cancel fails for good, `onTaskFailed` comes with the `kind` `cancel` and the same `attemptId`. The engine has
then stopped trying, and it is yours to settle. It does not mean that the provider still holds the money: a call whose
answer was lost can have worked, as after `GATEWAY_TIMEOUT`, `GATEWAY_ERROR`, `PENDING` or `REPORT_MISSING`, and
`error` names only the last try. So always check at the provider first whether the cancel took effect. If it did not,
either retry the task in the panel or give the money back by hand, never both. The same goes for a failed refund.

There is no `onTaskFailed` when nobody needs the task any more: the delivery of a purchase that the provider cancelled,
and the cancel of a wrong amount once the right amount paid the attempt.

[Source](https://github.com/gecut/nexload-sdk/blob/main/packages/payment/src/payload/options.ts#L36)

### `PaymentEventHandlers`

```ts
type PaymentEventHandlers = Record<
  PaymentEventName,
  (event: PaymentEvent, req: PayloadRequest) => Promise<void> | void
>;
```

**Exported from:** `@nexload-sdk/payment/payload`

Public type exported by @nexload-sdk/payment.

[Source](https://github.com/gecut/nexload-sdk/blob/main/packages/payment/src/payload/options.ts#L38)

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
  /** SPKI PEM of the API's seal public key. CMS seals credentials with it and can never open them. */
  sealPublicKey: string;
  /** Shared secret API sends as `Authorization: Bearer <serviceToken>` on every operation call. */
  serviceToken: string;
  /** Slug of the collection invoice owners live in. */
  ownerCollection: string;
  /** Decides who is a payment admin. Used by every admin access rule; there is no default. */
  isAdmin: (req: PayloadRequest) => boolean;
  methodTypes: readonly AdapterDescriptor[];
  cardToCard?: { enabled: boolean };
  /**
   * Adds a "Test connection" button to the methods whose type can check its credentials. `url` is the address of the
   * route where API mounts `handleConnectionTest`, as CMS reaches it. CMS sends the sealed credentials there with
   * `serviceToken`, so API needs the same `serviceToken`. This is the only request that CMS sends.
   */
  connectionTest?: { url: string };
  /**
   * Upload collection for card-to-card receipts. It must be in the config already when `paymentPlugin` runs, or the
   * build of the config throws a `TypeError`. Without it, attempts have no `receipt` field.
   */
  receiptUploadCollection?: string;
  roundingStep?: Money;
  /**
   * Refuse a new payment with `VERIFICATION_IN_PROGRESS` while another payment of the invoice is being verified, so a
   * customer whose result is still open is less likely to pay twice. It ends 5 minutes after the provider's verify
   * window. It refuses new starts and redirects only: a customer who already has a second redirect can still pay there,
   * and that payment comes as `onInvoicePaidLate`.
   * Default false. API must be on the same version, or it reports the refusal as an unknown error.
   */
  blockWhileVerifying?: boolean;
  attemptTtlMs?: number;
  overdueDeliveryMs?: number;
  events?: Partial<PaymentEventHandlers>;
  /**
   * When Payload queues the tasks of the plugin. Default none: the host queues them itself. A schedule makes Payload add
   * the global `payload-jobs-stats` and the field `meta` of `payload-jobs`, which needs a migration. The jobs still run
   * only where the host runs its queue, for example with `jobs.autoRun`.
   */
  schedules?: {
    /** `REDISPATCH_TASK_SLUG`: gives events that no handler took yet to their handler again. Each minute is a good value. */
    redispatchEvents?: Schedules;
    /** `REVIEW_OVERDUE_TASK_SLUG`: reports card-to-card submissions that wait longer than their method allows. */
    reviewOverdue?: Schedules;
  };
  /** Called after each call of a payment operation, also for a refused one. The response does not wait for it. */
  onSettled?: (event: CMSOperationSettledEvent) => Promise<void> | void;
  /** Log each internal failure of an operation through Payload's logger. Default true; `false` needs `onSettled`. */
  logFailures?: boolean;
  logger?: Logger;
};
```

**Exported from:** `@nexload-sdk/payment/payload`

Public type exported by @nexload-sdk/payment.

[Source](https://github.com/gecut/nexload-sdk/blob/main/packages/payment/src/payload/options.ts#L49)

### `PaymentServer`

```ts
type PaymentServer = {
  listMethods(input: ListMethodsInput): Promise<ListMethodsResult>;
  start(input: StartInput): Promise<StartResult>;
  handleCallback(attemptId: string, request: Request): Promise<Response>;
  submitCardToCard(input: SubmitCardToCardInput): Promise<{ status: AttemptStatus }>;
  withdrawCardToCard(input: WithdrawCardToCardInput): Promise<{ status: AttemptStatus }>;
  /**
   * Asks a provider whether it accepts credentials, sealed as CMS holds them. No attempt is made and no money moves. It
   * never throws. For a host that has its own way to call it; `handleConnectionTest` is the route for CMS.
   */
  testConnection(input: ConnectionTestInput): Promise<ConnectionTestResult>;
  /**
   * The route that the "Test connection" button of the admin panel reaches through CMS (`paymentPlugin({ connectionTest })`).
   * Mount it for `POST`. It answers 401 without the service token.
   */
  handleConnectionTest(request: Request): Promise<Response>;
  /** The reconciler and task worker (spec 7.6). It does nothing until `start()`; run one per deployment. */
  worker(options?: WorkerOptions): PaymentWorker;
};
```

**Exported from:** `@nexload-sdk/payment/server`

Public type exported by @nexload-sdk/payment.

[Source](https://github.com/gecut/nexload-sdk/blob/main/packages/payment/src/server/create-server.ts#L111)

### `PaymentServerOptions`

```ts
type PaymentServerOptions = {
  /** Operations client for `paymentContract`, sending the service token on every call. */
  cms: PaymentCmsClient;
  sealPrivateKeys: PrivateKeyInput[];
  /** Base of the provider return URL; each attempt returns to `<callbackUrl>/<attemptId>`. */
  callbackUrl: string;
  /**
   * Host page the browser lands on after a callback, with `attemptId` and `status` query parameters. `late=1` comes with
   * `status=paid` when the invoice could not take the payment any more, so the customer is owed a refund.
   */
  resultUrl: string;
  adapters: PaymentAdapter[];
  logger: Logger;
  fetch?: typeof fetch;
  /** How long opened credentials stay in memory. Default 60 s. */
  credentialsTtlMs?: number;
  /** Deadline for a provider `request`, `verify`, `inquiry` or task, and for reading and parsing a callback. Default 15 s. */
  adapterTimeoutMs?: number;
  /** Deadline for a provider eligibility check while listing. Default 5 s. */
  eligibilityTimeoutMs?: number;
  /**
   * Deadline for each call to CMS. Default 10 s. A call that runs out of time throws `CMS_TIMEOUT`, and CMS may still
   * have done it: repeat a `start` with the same key. A callback answers `pending`.
   */
  cmsTimeoutMs?: number;
  /**
   * The token that `paymentPlugin` has as `serviceToken`. Only `handleConnectionTest` needs it: CMS sends it there, and
   * without it that route answers 503.
   */
  serviceToken?: string;
};
```

**Exported from:** `@nexload-sdk/payment/server`

Public type exported by @nexload-sdk/payment.

[Source](https://github.com/gecut/nexload-sdk/blob/main/packages/payment/src/server/create-server.ts#L23)

### `PaymentWorker`

```ts
type PaymentWorker = {
  /** Schedules a pass every `intervalMs`. Calling it twice, or after `stop()`, does nothing. */
  start(): void;
  /**
   * Stops scheduling passes, starts no further provider call and resolves once the running pass has finished. When
   * `timeoutMs` or `signal` ends the wait first, inquiries in flight are cut off and nothing is recorded for them. A
   * `verify` or a task in flight is never cut off: it runs on to its deadline and is still reported when the process
   * lives that long.
   */
  stop(options?: PaymentWorkerStopOptions): Promise<void>;
  /**
   * Runs one pass now. During a running pass it waits for one more pass, which all calls made in that time share. Does
   * nothing once the worker is stopped.
   */
  tick(): Promise<void>;
  /** The current state, for a health check. */
  status(): PaymentWorkerStatus;
};
```

**Exported from:** `@nexload-sdk/payment/server`

Public type exported by @nexload-sdk/payment.

[Source](https://github.com/gecut/nexload-sdk/blob/main/packages/payment/src/server/worker.ts#L45)

### `PaymentWorkerStatus`

```ts
type PaymentWorkerStatus = {
  /** `idle` until `start()`, also for a host that only calls `tick()`. */
  state: "idle" | "started" | "stopping" | "stopped";
  /** ISO start of the running pass; an old one means that the pass hangs. */
  runningSince: string | null;
  /**
   * `failure` when CMS could not be reached for the attempts or the tasks. `more` says that more work is waiting; only
   * after a `success` of a started worker does the next pass follow at once.
   */
  lastPass: { startedAt: string; durationMs: number; outcome: "success" | "failure"; more: boolean } | null;
};
```

**Exported from:** `@nexload-sdk/payment/server`

Public type exported by @nexload-sdk/payment.

[Source](https://github.com/gecut/nexload-sdk/blob/main/packages/payment/src/server/worker.ts#L33)

### `PaymentWorkerStopOptions`

```ts
type PaymentWorkerStopOptions = {
  /** Longest wait for the running pass, in milliseconds. 0 does not wait. Without it the wait has no limit. */
  timeoutMs?: number;
  /** Ends the wait when it aborts. */
  signal?: AbortSignal;
};
```

**Exported from:** `@nexload-sdk/payment/server`

Public type exported by @nexload-sdk/payment.

[Source](https://github.com/gecut/nexload-sdk/blob/main/packages/payment/src/server/worker.ts#L26)

### `PrivateKeyInput`

```ts
type PrivateKeyInput = string | { pem: string; kid: string };
```

**Exported from:** `@nexload-sdk/payment/server`

A PKCS#8 PEM private key, or one pinned to its expected `kid` (RFC 7638 thumbprint).

[Source](https://github.com/gecut/nexload-sdk/blob/main/packages/seal/src/open/opener.ts#L10)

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

[Source](https://github.com/gecut/nexload-sdk/blob/main/packages/payment/src/adapter/types.ts#L117)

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

[Source](https://github.com/gecut/nexload-sdk/blob/main/packages/payment/src/testing/index.ts#L25)

### `SealedCredentialsFieldProps`

```ts
type SealedCredentialsFieldProps = JSONFieldClientProps & {
  /** SPKI PEM public key; set by `sealedCredentialsField`. */
  publicKey: string;
  purpose: string;
  /** Credentials JSON Schema per discriminator value. */
  schemas: Record<string, CredentialsJsonSchema>;
  discriminatorField: string;
  flagField: string;
};
```

**Exported from:** `@nexload-sdk/payment/payload/client`

Public type exported by @nexload-sdk/payment.

[Source](https://github.com/gecut/nexload-sdk/blob/main/packages/seal/src/payload/client/sealed-credentials-field.tsx#L21)

### `SnapppayAdapterOptions`

```ts
type SnapppayAdapterOptions = {
  /** SnappPay wants a category for each item, and an invoice has none. Default `general`. */
  category?: string;
  /** Commission type of each item, from the contract. Default 100, SnappPay's value for a shop without separate categories. */
  commissionType?: number;
};
```

**Exported from:** `@nexload-sdk/payment/server/adapters`

Public type exported by @nexload-sdk/payment.

[Source](https://github.com/gecut/nexload-sdk/blob/main/packages/payment/src/server/adapters/snapppay.ts#L19)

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

[Source](https://github.com/gecut/nexload-sdk/blob/main/packages/payment/src/server/create-server.ts#L83)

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

[Source](https://github.com/gecut/nexload-sdk/blob/main/packages/payment/src/server/create-server.ts#L92)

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

[Source](https://github.com/gecut/nexload-sdk/blob/main/packages/payment/src/server/create-server.ts#L99)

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

Outcome of a worker task (`deliver`, `cancel`, `update`).

* `succeeded`: provider completed the operation.
* `pending`: provider accepted it but it is not final. The task runs again later, for as long as the provider needs,
  and gets this answer as `ctx.previous`.
* `failed`: provider rejected it; do not retry.
  A thrown error is transient: the worker retries.

[Source](https://github.com/gecut/nexload-sdk/blob/main/packages/payment/src/adapter/types.ts#L74)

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

[Source](https://github.com/gecut/nexload-sdk/blob/main/packages/payment/src/server/create-server.ts#L109)

### `WorkerOptions`

```ts
type WorkerOptions = {
  /**
   * Time between passes, at most 2147483647 ms. Default: the smallest `reconcileAfterMs` among registered adapters,
   * floored at 30 s. A pass that got a full batch and stored a final result is followed at once.
   */
  intervalMs?: number;
  /**
   * How long a claimed task stays this worker's before another worker may take it. It must be longer than
   * `adapterTimeoutMs` and `cmsTimeoutMs` together, with room for the claim, or no task could be reported in time.
   * Default: twice their sum, and at least 120 s. A pass that runs longer than this logs `payment.worker.slow`.
   */
  leaseMs?: number;
  /**
   * Wraps every pass, for a host that keeps a request context of its own. Await `pass()` once: it rejects when the pass
   * failed, which the worker logs itself.
   */
  runPass?: (pass: () => Promise<void>) => Promise<void>;
};
```

**Exported from:** `@nexload-sdk/payment/server`

Public type exported by @nexload-sdk/payment.

[Source](https://github.com/gecut/nexload-sdk/blob/main/packages/payment/src/server/worker.ts#L7)

## Entrypoints and Runtime Constraints

* **Module format:** ESM only (`"type": "module"`), Node `^22.23.5 || ^24.22.3 || >=26.13.1`. Needs `zod >=4.6.0 <5.0.0`.
* **`@nexload-sdk/payment`, `./server`, `./server/adapters`, `./testing`:** never import `payload`.
* **`@nexload-sdk/payment/payload`:** Payload server only (`payload >=3.95.0 <4.0.0`, `@nexload-sdk/payload-hooks ^4.0.0`). Never imports `./server` and never talks to a provider. Its only outbound request is the [connection test](../guides/#connection-test), to your own API, when `connectionTest` is set.
* **`@nexload-sdk/payment/payload/client`:** Payload admin panel only (`@payloadcms/ui >=3.95.0 <4.0.0`, `react ~19.0.9 || ~19.1.10 || ~19.2.9 || ^19.3.1`).
* **Database:** SQL adapters only. MongoDB is not supported. The adapter must have transactions: `transactionOptions: {}` on SQLite, and not `false` on Postgres. Otherwise the plugin throws a `TypeError` at init.
* **Seal:** credentials are sealed and opened by `@nexload-sdk/seal` (purpose `nexload:payment`, exported as `PAYMENT_SEAL_PURPOSE`). Generate keys with `openssl`, see the guide.
* **Errors:** `PaymentError` with `code` and Persian `messageFa`. `isPaymentError(error)` and `error instanceof PaymentError` both work across entry points. `details` holds only what the side that throws knows itself: it does not travel from CMS to API.

## Error Codes Hosts Usually Map

| Code | Where | Meaning |
| --- | --- | --- |
| `PRICE_CHANGED` | `start` | Payable changed since `listMethods`; re-list and confirm. |
| `IDEMPOTENCY_CONFLICT` | `start`, refunds (409) | The key was used for another method or amount, or for another refund. |
| `METHOD_UNAVAILABLE` | `start` | The method or its card was disabled, or API has no adapter for it. List again. |
| `INVALID_TRANSITION` | `start`, card-to-card | The attempt or invoice is not in a state that allows the call. From `start`, `details.status` says where the attempt is: `failed`, `cancelled`, `expired` and `rejected` need a new key. Without `details.status`, send the same key once more. |
| `CMS_TIMEOUT` | `listMethods`, `start`, `submitCardToCard`, `withdrawCardToCard` | CMS did not answer within `cmsTimeoutMs`. It may have done the work: repeat a `start` with the same key. A callback answers `pending` instead. |
| `GATEWAY_TIMEOUT`, `GATEWAY_ERROR` | `start` | The provider gave no redirect. Send the same key once more: `details.status` of that answer says whether the attempt has ended. |
| `VERIFICATION_IN_PROGRESS` | `start` | Only with `blockWhileVerifying`: another payment of this invoice is being verified. |
| `REVIEW_PENDING` | `start`, `submitCardToCard` | A card-to-card submission waits for review. |
| `INVOICE_NOT_OPEN` | `listMethods`, `start`, `cancelInvoice` | Invoice is paid, cancelled or under review. A repeated `start` of an open attempt gets it too. |
| `INVOICE_EXPIRED` | `listMethods`, `start` | The invoice is past its `expiresAt`. A repeated `start` of an open attempt gets it too. |
| `ITEMS_SUM_MISMATCH` | `createInvoice`, refunds (400) | Items do not add up to the amount. |
| `REFUND_EXCEEDS_PAID` | refunds (409) | Refunded total would pass the paid amount. |
| `REFUND_IN_PROGRESS` | provider refunds and their retry (409) | Another provider refund of the invoice has not ended. |
| `REFUND_NOT_SUPPORTED` | provider refunds and their retry (400) | Adapter lacks the `cancel` / `update` capability, the invoice has a manual refund (`reason: "prior-manual-refund"`), or it repeats an item id (`repeated-item-ids`). Refund it manually. |
| `INVALID_IDEMPOTENCY_KEY` | refunds (400) | The key is not a text of 1 to 200 characters. Not a `PaymentErrorCode`. |
| `DELIVERY_NOT_PENDING` | `markDelivered` | Invoice is not waiting for delivery. |

## Logging Events Worth Alerting On

Structured logs use `@nexload-sdk/logger` (children `payment.payload` on CMS and `payment.server` on API). Adapter errors are logged as `name` and `code` only.

### Money that needs a person

| Event | Level | Meaning |
| --- | --- | --- |
| `payment.provider.amount_mismatched` | `error` | SnappPay settled a purchase with another amount than ours. It is not recorded and not cancelled: check it in the SnappPay panel. |
| `payment.provider.order_mismatched` | `error` | Zibal names another order for a payment. It is not recorded. |
| `payment.provider.purchase_cancelled` | `error` | SnappPay had cancelled the whole purchase when a partial refund came. The customer got more back. |
| `payment.attempt.unresolved` | `error` | One line per pass for all attempts still open 24 h past their verify deadline: `count`, up to 20 `attemptIds`, `providers`, `oldestAgeMs`. |
| `payment.attempt.verify_window_missed` | `error` | No callback and no verify came within the window; the attempt failed. |
| `payment.verification.amount_mismatched` | `error` | Provider verified a different amount than payable. |
| `payment.invoice.paid_late` | `warn` | A payment came for an invoice that can no longer take it. |
| `payment.card_to_card.submitted_late` | `warn` | A customer reported a transfer for an invoice that was paid another way or cancelled. The claim is not stored: give the money back by hand. |
| `payment.task.failed` | `warn` | A provider task failed for good; `onTaskFailed` comes with it. |
| `payment.task.paid_attempt_cancelled` | `error` | The provider cancelled a wrong amount after the right one was paid. Check there whether the paid invoice still has its money. |
| `payment.task.cancel_unconfirmed` | `error` | The same cancel may have been sent, and its outcome is unknown. Check at the provider. |
| `payment.task.pending_long` | `error` | The provider accepted a task over 3 days ago and has not finished it. |
| `payment.task.report_missing` | `error` | The provider accepted a task, but no worker reports about it. It is asked about again in 6 h. |

### Setup and adapters

| Event | Level | Meaning |
| --- | --- | --- |
| `payment.attempt.method_missing` | `error` | Open attempt whose payment method was deleted. |
| `payment.attempt.adapter_missing` | `error` | Open attempt whose type has no adapter registered on API. |
| `payment.method.adapter_missing` | `warn` | CMS lists methods whose type has no adapter on API; they are shown as unavailable. |
| `payment.provider.task_blocked` | `error` | The provider accepted a task, but its adapter or credentials are gone. |
| `payment.provider.result_invalid` | `error` | The adapter answered with a field of the wrong type; `fields` names it. |
| `payment.provider.verified_amount_missing` | `error` | Adapter reported success without `verifiedAmount`; treated as retryable. |
| `payment.callback.authority_mismatched` | `error` | Callback authority did not match the attempt; nothing changed. |
| `payment.callback.authority_missing` | `warn` | Callback without an authority; nothing changed. |
| `payment.callback.parse_failed` | `warn` | The adapter could not read the callback, or its body is over 64 KiB. |
| `payment.service_token.rejected` | `warn` | An operations call arrived with a wrong service token. |
| `payment.connection.tested` | `info`, `warn` when not `ok` | API tested credentials for an admin; `status` and `code` say the result. |
| `payment.connection.test_failed` | `warn` | CMS got no result from API for a connection test; `code` says why. |
| `payment.connection.test_refused` | `warn` | A connection test arrived at API with a wrong service token. |
| `payment.connection.test_misconfigured` | `error` | API has the route but no `serviceToken`. |

### Worker and events

| Event | Level | Meaning |
| --- | --- | --- |
| `payment.reconcile.failed`, `payment.tasks.failed` | `error` | The pass could not reach CMS. |
| `payment.worker.slow` | `warn` | A pass runs longer than the lease. |
| `payment.worker.stop_timed_out` | `warn` | `stop()` gave up waiting for the running pass. |
| `payment.event.dispatch_failed` | `warn`, `error` at try 10 | A handler of the host failed; the event is tried again. |
| `payment.event.dispatch_slow` | `warn` | A handler took longer than 3 s; the operation answered without it. |
| `payment.event.dispatch_errored` | `error` | An event could not be read or updated. |
| `payment.attempt.paid_after_end` | `warn` | Provider success arrived after the attempt had ended; it was settled. |
| `payment.verification.record_retried` | `warn` | A confirmed payment could not be recorded at first and is sent to CMS once more. |

`payment.attempt.expired_unpaid` (`info`) tells that an attempt ended because nobody paid it.
