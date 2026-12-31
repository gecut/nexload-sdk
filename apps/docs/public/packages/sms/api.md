# API Reference & Compatibility

Public exports, runtime constraints, error codes and logging events.

**Topic:** api
**Package:** `@nexload-sdk/sms` v0.2.0
**Canonical page:** https://gecut.github.io/nexload-sdk/packages/sms/api/
The inventory is generated from the package source exports across `.`, `./payload`, `./payload/client`, `./server`, `./server/adapters` and `./testing`.

## Functions

### `MessageRetryAction`

```ts
MessageRetryAction() => JSX.Element
```

**Exported from:** `@nexload-sdk/sms/payload/client`

Queue a failed message again.

[Source](https://github.com/gecut/nexload-sdk/blob/main/packages/sms/src/payload/client/actions.tsx#L53)

### `SavedFilters`

```ts
SavedFilters({ filters }: { filters: SavedFilter[]; }) => JSX.Element | null
```

**Exported from:** `@nexload-sdk/sms/payload/client`

Preset filter links above a list table. The links are built after mount: the "today" cut-off
depends on the current time, which would differ between server render and hydration.

[Source](https://github.com/gecut/nexload-sdk/blob/main/packages/sms/src/payload/client/saved-filters.tsx#L9)

### `SealedCredentialsField`

```ts
SealedCredentialsField({ path, field, publicKey, purpose, schemas, discriminatorField, flagField, readOnly }: SealedCredentialsFieldProps) => JSX.Element | null
```

**Exported from:** `@nexload-sdk/sms/payload/client`

Write-only credentials input. The typed values live only in this component's state. They are
checked against the selected schema and, only when they pass, sealed in the browser with the
project public key; only the token goes into the form, so neither Payload form state nor CMS ever
holds the plaintext.

[Source](https://github.com/gecut/nexload-sdk/blob/main/packages/seal/src/payload/client/sealed-credentials-field.tsx#L82)

### `checkTokens`

```ts
checkTokens(template: SmsTemplateShape, input: unknown) => Record<string, string>
```

**Exported from:** `@nexload-sdk/sms`

Checks tokens against a template and returns every template token as a string; an absent optional token is `""`.
Throws `SmsError("INVALID_TOKENS", { template, missing, unknown })`. Values are never part of the error.

[Source](https://github.com/gecut/nexload-sdk/blob/main/packages/sms/src/core/templates.ts#L151)

### `createSmsServer`

```ts
createSmsServer<T extends AnySmsTemplates>(options: SmsServerOptions<T>) => SmsServer<T>
```

**Exported from:** `@nexload-sdk/sms/server`

The API side of the SMS package. It reaches CMS only through the `smsContract` operations client, opens sealed
credentials in memory and talks to providers through the registered adapters.

[Source](https://github.com/gecut/nexload-sdk/blob/main/packages/sms/src/server/create-server.ts#L98)

### `defineSmsAdapter`

```ts
defineSmsAdapter<C extends z.ZodObject, M extends z.ZodType>(descriptor: SmsAdapterDescriptor<string, C, M>, impl: SmsAdapterImplementation<C, M>) => SmsAdapter<C, M>
```

**Exported from:** `@nexload-sdk/sms`

Public function exported by @nexload-sdk/sms.

[Source](https://github.com/gecut/nexload-sdk/blob/main/packages/sms/src/adapter/define.ts#L19)

### `defineSmsAdapterDescriptor`

```ts
defineSmsAdapterDescriptor<const T extends string, C extends z.ZodObject, M extends z.ZodType>(d: SmsAdapterDescriptor<T, C, M>) => Readonly<SmsAdapterDescriptor<T, C, M>>
```

**Exported from:** `@nexload-sdk/sms`

Public function exported by @nexload-sdk/sms.

[Source](https://github.com/gecut/nexload-sdk/blob/main/packages/sms/src/adapter/define.ts#L9)

### `defineSmsTemplates`

```ts
defineSmsTemplates<const D extends readonly AnySmsAdapterDescriptor[], const Defs extends Record<string, SmsTemplateDefinition<D>>>(descriptors: D, definitions: Defs) => SmsTemplates<D, Defs>
```

**Exported from:** `@nexload-sdk/sms`

Defines the project's templates once, in a module both CMS and API import. Every mapping is validated against its
descriptor here, so a typo fails at startup. Import descriptors only, never adapter implementations.

[Source](https://github.com/gecut/nexload-sdk/blob/main/packages/sms/src/core/templates.ts#L112)

### `enqueueSms`

```ts
enqueueSms<T extends AnySmsTemplates = Readonly<{ descriptors: readonly AnySmsAdapterDescriptor[]; definitions: any; names: readonly string[]; get(name: string): ResolvedSmsTemplate | undefined; unmappedFor(type: string): string[]; }>>(req: PayloadRequest, input: SmsMessageInput<T>, options?: EnqueueSmsOptions) => Promise<EnqueueSmsResult>
```

**Exported from:** `@nexload-sdk/sms/payload`

Queues an SMS on `req`'s transaction, like payment's `queueTask`: when the surrounding write rolls back, the row never
exists, so no SMS goes out for it. API's worker sends it. Throws `TEMPLATE_UNKNOWN` / `INVALID_TOKENS`; a receptor
that is not an Iranian mobile number is returned as `{ queued: false }`.

With `idempotencyKey` a repeated call returns `{ queued: false, reason: "duplicate", id }` and the transaction stays usable. On
Postgres it waits for another open transaction that queued the key: when that one rolls back, this call queues the message.
Such a message is written by the database directly, without the hooks, field defaults and validation of Payload. So a field that
a host added to `sms-messages` stays empty unless the database has a default for it. When that field is required, the insert
fails, which on Postgres also ends the transaction of `req`.

[Source](https://github.com/gecut/nexload-sdk/blob/main/packages/sms/src/payload/messages/enqueue.ts#L52)

### `isHeldRetryCode`

```ts
isHeldRetryCode(code: string) => boolean
```

**Exported from:** `@nexload-sdk/sms`

True for a retry code that should not count toward `maxTries` (see `HELD_RETRY_CODES`).

[Source](https://github.com/gecut/nexload-sdk/blob/main/packages/sms/src/core/errors.ts#L46)

### `isSmsError`

```ts
isSmsError(value: unknown) => value is SmsError
```

**Exported from:** `@nexload-sdk/sms`

Public function exported by @nexload-sdk/sms.

[Source](https://github.com/gecut/nexload-sdk/blob/main/packages/sms/src/core/errors.ts#L86)

### `isSmsErrorCode`

```ts
isSmsErrorCode(value: unknown) => value is SmsErrorCode
```

**Exported from:** `@nexload-sdk/sms`

True for a string that is one of the package's error codes (a provider's own failure code is not).

[Source](https://github.com/gecut/nexload-sdk/blob/main/packages/sms/src/core/errors.ts#L91)

### `maskReceptor`

```ts
maskReceptor(receptor: string) => string
```

**Exported from:** `@nexload-sdk/sms`

The only form of a receptor that may appear in logs: `09*****4567` (the `09` prefix and the last 4 digits).

[Source](https://github.com/gecut/nexload-sdk/blob/main/packages/sms/src/core/receptor.ts#L9)

### `mockSmsAdapter`

```ts
mockSmsAdapter(options?: MockSmsAdapterOptions) => SmsAdapter<ZodObject<{ apiKey: ZodString; }, $strip>, ZodObject<{ template: ZodString; }, $strip>>
```

**Exported from:** `@nexload-sdk/sms/server/adapters`

In-memory adapter for development and tests: never calls the network. Replaces `DISABLE_SMS`-style switches.

[Source](https://github.com/gecut/nexload-sdk/blob/main/packages/sms/src/server/adapters/mock.ts#L35)

### `normalizeReceptor`

```ts
normalizeReceptor(input: unknown) => string | null
```

**Exported from:** `@nexload-sdk/sms`

The receptor as `09XXXXXXXXX`, or `null` when the input is not an Iranian mobile number. Only strings are accepted.

[Source](https://github.com/gecut/nexload-sdk/blob/main/packages/sms/src/core/receptor.ts#L4)

### `purgeSmsMessages`

```ts
purgeSmsMessages(req: PayloadRequest, options?: PurgeSmsMessagesOptions) => Promise<PurgeSmsMessagesResult>
```

**Exported from:** `@nexload-sdk/sms/payload`

Deletes `sent` and `failed` messages older than `retention` of `smsPlugin`, the oldest first, counted from their last change.
Nothing calls it: run it from a job of the host, and again while `more` is true. Throws a `TypeError` without `retention`.

Call it outside a transaction: each batch is then stored on its own, and an error keeps the batches before it. The hooks of
`sms-messages` do not run. A deleted message frees its idempotency key. A relationship of the host to a deleted message
becomes empty. When that field is required, the database refuses to delete the message and the call throws, without the count
of the batches before it. Every later call throws too and no newer message is deleted, until that host row is gone.

[Source](https://github.com/gecut/nexload-sdk/blob/main/packages/sms/src/payload/messages/purge.ts#L49)

### `redactTokens`

```ts
redactTokens(tokens: Readonly<Record<string, string>>) => Record<string, string>
```

**Exported from:** `@nexload-sdk/sms`

The tokens with every value replaced by `"[redacted]"`, for logs of sensitive templates.

[Source](https://github.com/gecut/nexload-sdk/blob/main/packages/sms/src/core/templates.ts#L172)

### `runSmsAdapterContract`

```ts
runSmsAdapterContract(t: typeof nodeTest, options: RunSmsAdapterContractOptions) => void
```

**Exported from:** `@nexload-sdk/sms/testing`

Public function exported by @nexload-sdk/sms.

[Source](https://github.com/gecut/nexload-sdk/blob/main/packages/sms/src/testing/index.ts#L72)

### `sanitizeKavenegarToken`

```ts
sanitizeKavenegarToken(name: string, value: string) => string
```

**Exported from:** `@nexload-sdk/sms/server/adapters`

Makes a token acceptable to Kavenegar (error 431 otherwise).

[Source](https://github.com/gecut/nexload-sdk/blob/main/packages/sms/src/server/adapters/kavenegar.ts#L46)

### `sanitizeMelipayamakToken`

```ts
sanitizeMelipayamakToken(value: string) => string
```

**Exported from:** `@nexload-sdk/sms/server/adapters`

One `text` slot: ASCII digits, no control characters, and no `;` (it separates slots; replaced by the Persian `؛`).

[Source](https://github.com/gecut/nexload-sdk/blob/main/packages/sms/src/server/adapters/melipayamak.ts#L44)

### `smsPlugin`

```ts
smsPlugin(pluginOptions: SmsPluginOptions) => Plugin
```

**Exported from:** `@nexload-sdk/sms/payload`

Public function exported by @nexload-sdk/sms.

[Source](https://github.com/gecut/nexload-sdk/blob/main/packages/sms/src/payload/plugin.ts#L15)

## Classes

### `SmsError`

```ts
class SmsError
```

**Exported from:** `@nexload-sdk/sms`

Public classe exported by @nexload-sdk/sms.

[Source](https://github.com/gecut/nexload-sdk/blob/main/packages/sms/src/core/errors.ts#L66)

## Constants

### `ClaimedMessageSchema`

```ts
ClaimedMessageSchema: z.ZodObject<{ messageId: z.ZodString; template: z.ZodString; receptor: z.ZodString; tokens: z.ZodRecord<z.ZodString, z.ZodString>; claimedAt: z.ZodISODateTime; expiresInMs: z.ZodOptional<z.ZodNumber>; }, z.core.$strip>
```

**Exported from:** `@nexload-sdk/sms`

Public constant exported by @nexload-sdk/sms.

[Source](https://github.com/gecut/nexload-sdk/blob/main/packages/sms/src/contract/schemas.ts#L15)

### `DEFAULT_SENSITIVE_TTL_MS`

```ts
DEFAULT_SENSITIVE_TTL_MS: 600000
```

**Exported from:** `@nexload-sdk/sms`

Time to live of a sensitive template without `ttlMs`: an OTP older than this is no use to the user.

[Source](https://github.com/gecut/nexload-sdk/blob/main/packages/sms/src/core/templates.ts#L66)

### `ImmediateResultSchema`

```ts
ImmediateResultSchema: z.ZodDiscriminatedUnion<[z.ZodObject<{ outcome: z.ZodLiteral<"sent">; providerMessageId: z.ZodOptional<z.ZodString>; providerData: z.ZodOptional<z.ZodUnknown>; }, z.core.$strip>, z.ZodObject<{ outcome: z.ZodLiteral<"failed">; code: z.ZodString; }, z.core.$strip>], "outcome">
```

**Exported from:** `@nexload-sdk/sms`

Public constant exported by @nexload-sdk/sms.

[Source](https://github.com/gecut/nexload-sdk/blob/main/packages/sms/src/contract/schemas.ts#L39)

### `KAVENEGAR_TOKEN_NAMES`

```ts
KAVENEGAR_TOKEN_NAMES: readonly ["token", "token2", "token3", "token10", "token20"]
```

**Exported from:** `@nexload-sdk/sms`

Token names Kavenegar's `verify/lookup` accepts.

[Source](https://github.com/gecut/nexload-sdk/blob/main/packages/sms/src/adapter/kavenegar-descriptor.ts#L6)

### `MELIPAYAMAK_SEND_URL`

```ts
MELIPAYAMAK_SEND_URL: "https://rest.payamak-panel.com/api/SendSMS/BaseServiceNumber"
```

**Exported from:** `@nexload-sdk/sms/server/adapters`

Melipayamak REST "send by base service number" (shared line, approved body). Verify against its docs before changing.

[Source](https://github.com/gecut/nexload-sdk/blob/main/packages/sms/src/server/adapters/melipayamak.ts#L8)

### `MessageStatusSchema`

```ts
MessageStatusSchema: z.ZodEnum<{ failed: "failed"; sent: "sent"; queued: "queued"; claimed: "claimed"; }>
```

**Exported from:** `@nexload-sdk/sms`

Public constant exported by @nexload-sdk/sms.

[Source](https://github.com/gecut/nexload-sdk/blob/main/packages/sms/src/contract/schemas.ts#L3)

### `ProviderSchema`

```ts
ProviderSchema: z.ZodObject<{ providerId: z.ZodString; providerType: z.ZodString; sender: z.ZodOptional<z.ZodString>; sealedCredentials: z.ZodNullable<z.ZodString>; }, z.core.$strip>
```

**Exported from:** `@nexload-sdk/sms`

The active provider as API needs it. `sealedCredentials` is the JWE token, never opened by CMS.

[Source](https://github.com/gecut/nexload-sdk/blob/main/packages/sms/src/contract/schemas.ts#L8)

### `ReportResultSchema`

```ts
ReportResultSchema: z.ZodDiscriminatedUnion<[z.ZodObject<{ outcome: z.ZodLiteral<"sent">; providerMessageId: z.ZodOptional<z.ZodString>; providerData: z.ZodOptional<z.ZodUnknown>; }, z.core.$strip>, z.ZodObject<{ outcome: z.ZodLiteral<"failed">; code: z.ZodString; }, z.core.$strip>, z.ZodObject<{ outcome: z.ZodLiteral<"retry">; code: z.ZodString; }, z.core.$strip>, z.ZodObject<{ outcome: z.ZodLiteral<"released">; }, z.core.$strip>], "outcome">
```

**Exported from:** `@nexload-sdk/sms`

Public constant exported by @nexload-sdk/sms.

[Source](https://github.com/gecut/nexload-sdk/blob/main/packages/sms/src/contract/schemas.ts#L37)

### `SMS_SEAL_PURPOSE`

```ts
SMS_SEAL_PURPOSE: "nexload:sms"
```

**Exported from:** `@nexload-sdk/sms`

Seal purpose of SMS provider credentials. CMS seals and API opens with this same value, so a value
sealed for another nexload package (payment) never opens as SMS credentials.

[Source](https://github.com/gecut/nexload-sdk/blob/main/packages/sms/src/core/seal.ts#L5)

### `TokensSchema`

```ts
TokensSchema: z.ZodRecord<z.ZodString, z.ZodString>
```

**Exported from:** `@nexload-sdk/sms`

Public constant exported by @nexload-sdk/sms.

[Source](https://github.com/gecut/nexload-sdk/blob/main/packages/sms/src/contract/schemas.ts#L5)

### `kavenegarAdapter`

```ts
kavenegarAdapter: import("@nexload-sdk/sms").SmsAdapter<import("zod").ZodObject<{ apiKey: import("zod").ZodString; }, import("zod/v4/core").$strip>, import("zod").ZodObject<{ pattern: import("zod").ZodString; }, import("zod/v4/core").$strip>>
```

**Exported from:** `@nexload-sdk/sms/server/adapters`

Public constant exported by @nexload-sdk/sms.

[Source](https://github.com/gecut/nexload-sdk/blob/main/packages/sms/src/server/adapters/kavenegar.ts#L78)

### `kavenegarDescriptor`

```ts
kavenegarDescriptor: Readonly<import("@nexload-sdk/sms").SmsAdapterDescriptor<"kavenegar", z.ZodObject<{ apiKey: z.ZodString; }, z.core.$strip>, z.ZodObject<{ pattern: z.ZodString; }, z.core.$strip>>>
```

**Exported from:** `@nexload-sdk/sms`

Public constant exported by @nexload-sdk/sms.

[Source](https://github.com/gecut/nexload-sdk/blob/main/packages/sms/src/adapter/kavenegar-descriptor.ts#L8)

### `melipayamakAdapter`

```ts
melipayamakAdapter: import("@nexload-sdk/sms").SmsAdapter<import("zod").ZodObject<{ username: import("zod").ZodString; password: import("zod").ZodString; }, import("zod/v4/core").$strip>, import("zod").ZodObject<{ bodyId: import("zod").ZodNumber; args: import("zod").ZodOptional<import("zod").ZodArray<import("zod").ZodString>>; }, import("zod/v4/core").$strip>>
```

**Exported from:** `@nexload-sdk/sms/server/adapters`

Public constant exported by @nexload-sdk/sms.

[Source](https://github.com/gecut/nexload-sdk/blob/main/packages/sms/src/server/adapters/melipayamak.ts#L66)

### `melipayamakDescriptor`

```ts
melipayamakDescriptor: Readonly<import("@nexload-sdk/sms").SmsAdapterDescriptor<"melipayamak", z.ZodObject<{ username: z.ZodString; password: z.ZodString; }, z.core.$strip>, z.ZodObject<{ bodyId: z.ZodNumber; args: z.ZodOptional<z.ZodArray<z.ZodString>>; }, z.core.$strip>>>
```

**Exported from:** `@nexload-sdk/sms`

Public constant exported by @nexload-sdk/sms.

[Source](https://github.com/gecut/nexload-sdk/blob/main/packages/sms/src/adapter/melipayamak-descriptor.ts#L5)

### `mockSmsDescriptor`

```ts
mockSmsDescriptor: Readonly<import("@nexload-sdk/sms").SmsAdapterDescriptor<"mock", z.ZodObject<{ apiKey: z.ZodString; }, z.core.$strip>, z.ZodObject<{ template: z.ZodString; }, z.core.$strip>>>
```

**Exported from:** `@nexload-sdk/sms`

Descriptor of the in-memory `mock` adapter: one API key, one template name per mapping.

[Source](https://github.com/gecut/nexload-sdk/blob/main/packages/sms/src/adapter/mock-descriptor.ts#L6)

### `smsContract`

```ts
smsContract: { readonly sms: { readonly claimMessages: import("@nexload-sdk/payload-operations").CMSOperation<z.ZodObject<{ limit: z.ZodNumber; leaseMs: z.ZodNumber; }, z.core.$strip>, z.ZodObject<{ provider: z.ZodNullable<z.ZodObject<{ providerId: z.ZodString; providerType: z.ZodString; sender: z.ZodOptional<z.ZodString>; sealedCredentials: z.ZodNullable<z.ZodString>; }, z.core.$strip>>; messages: z.ZodArray<z.ZodObject<{ messageId: z.ZodString; template: z.ZodString; receptor: z.ZodString; tokens: z.ZodRecord<z.ZodString, z.ZodString>; claimedAt: z.ZodISODateTime; expiresInMs: z.ZodOptional<z.ZodNumber>; }, z.core.$strip>>; }, z.core.$strip>, NoInfer<Readonly<Record<string, never>>>>; readonly reportMessage: import("@nexload-sdk/payload-operations").CMSOperation<z.ZodObject<{ messageId: z.ZodString; claimedAt: z.ZodISODateTime; providerId: z.ZodString; providerType: z.ZodString; result: z.ZodDiscriminatedUnion<[z.ZodObject<{ outcome: z.ZodLiteral<"sent">; providerMessageId: z.ZodOptional<z.ZodString>; providerData: z.ZodOptional<z.ZodUnknown>; }, z.core.$strip>, z.ZodObject<{ outcome: z.ZodLiteral<"failed">; code: z.ZodString; }, z.core.$strip>, z.ZodObject<{ outcome: z.ZodLiteral<"retry">; code: z.ZodString; }, z.core.$strip>, z.ZodObject<{ outcome: z.ZodLiteral<"released">; }, z.core.$strip>], "outcome">; }, z.core.$strip>, z.ZodObject<{ status: z.ZodEnum<{ failed: "failed"; sent: "sent"; queued: "queued"; claimed: "claimed"; }>; }, z.core.$strip>, NoInfer<{ MESSAGE_NOT_FOUND: ErrorDefinition; }>>; readonly getActiveProvider: import("@nexload-sdk/payload-operations").CMSOperation<z.ZodObject<{}, z.core.$strip>, z.ZodObject<{ providerId: z.ZodString; providerType: z.ZodString; sender: z.ZodOptional<z.ZodString>; sealedCredentials: z.ZodNullable<z.ZodString>; }, z.core.$strip>, NoInfer<{ NO_ACTIVE_PROVIDER: ErrorDefinition; }>>; readonly recordImmediate: import("@nexload-sdk/payload-operations").CMSOperation<z.ZodObject<{ template: z.ZodString; receptor: z.ZodString; tokens: z.ZodRecord<z.ZodString, z.ZodString>; providerId: z.ZodString; providerType: z.ZodString; result: z.ZodDiscriminatedUnion<[z.ZodObject<{ outcome: z.ZodLiteral<"sent">; providerMessageId: z.ZodOptional<z.ZodString>; providerData: z.ZodOptional<z.ZodUnknown>; }, z.core.$strip>, z.ZodObject<{ outcome: z.ZodLiteral<"failed">; code: z.ZodString; }, z.core.$strip>], "outcome">; }, z.core.$strip>, z.ZodObject<{ messageId: z.ZodString; }, z.core.$strip>, NoInfer<{ INVALID_RECEPTOR: ErrorDefinition; TEMPLATE_UNKNOWN: ErrorDefinition; }>>; }; }
```

**Exported from:** `@nexload-sdk/sms`

Public constant exported by @nexload-sdk/sms.

[Source](https://github.com/gecut/nexload-sdk/blob/main/packages/sms/src/contract/index.ts#L20)

### `smsErrorMessagesFa`

```ts
smsErrorMessagesFa: Record<SmsErrorCode, string>
```

**Exported from:** `@nexload-sdk/sms`

Public constant exported by @nexload-sdk/sms.

[Source](https://github.com/gecut/nexload-sdk/blob/main/packages/sms/src/core/errors.ts#L19)

## Interfaces

### `SmsRegister`

```ts
interface SmsRegister {}
```

**Exported from:** `@nexload-sdk/sms`

Register the project's templates module to type `enqueueSms`:
`declare module "@nexload-sdk/sms" { interface SmsRegister { templates: typeof templates } }`.

[Source](https://github.com/gecut/nexload-sdk/blob/main/packages/sms/src/core/templates.ts#L45)

## Types

### `AnySmsAdapterDescriptor`

```ts
type AnySmsAdapterDescriptor = SmsAdapterDescriptor<string, z.ZodObject, z.ZodType>;
```

**Exported from:** `@nexload-sdk/sms`

Public type exported by @nexload-sdk/sms.

[Source](https://github.com/gecut/nexload-sdk/blob/main/packages/sms/src/adapter/types.ts#L24)

### `AnySmsTemplates`

```ts
type AnySmsTemplates = SmsTemplates<readonly AnySmsAdapterDescriptor[], any>;
```

**Exported from:** `@nexload-sdk/sms`

Public type exported by @nexload-sdk/sms.

[Source](https://github.com/gecut/nexload-sdk/blob/main/packages/sms/src/core/templates.ts#L38)

### `EnqueueSmsOptions`

```ts
type EnqueueSmsOptions = {
  /**
   * 1 to 200 characters. A second call with the same key queues nothing. A key is taken as long as its message exists, also
   * when that message failed, and the content of the two messages is not compared. Administrators can read it, so put no secret in it.
   */
  idempotencyKey?: string;
};
```

**Exported from:** `@nexload-sdk/sms/payload`

Public type exported by @nexload-sdk/sms.

[Source](https://github.com/gecut/nexload-sdk/blob/main/packages/sms/src/payload/messages/enqueue.ts#L10)

### `EnqueueSmsResult`

```ts
type EnqueueSmsResult = { queued: true; id: string } | { queued: false; reason: "invalid-receptor" } | { queued: false; reason: "duplicate"; id: string };
```

**Exported from:** `@nexload-sdk/sms/payload`

`duplicate`: the message `id` already has the idempotency key.

[Source](https://github.com/gecut/nexload-sdk/blob/main/packages/sms/src/payload/messages/enqueue.ts#L19)

### `MockSentSms`

```ts
type MockSentSms = { receptor: string; template: string; mapping: { template: string }; tokens: Record<string, string>; sender?: string };
```

**Exported from:** `@nexload-sdk/sms/server/adapters`

Public type exported by @nexload-sdk/sms.

[Source](https://github.com/gecut/nexload-sdk/blob/main/packages/sms/src/server/adapters/mock.ts#L8)

### `MockSmsAdapterOptions`

```ts
type MockSmsAdapterOptions = {
  /** Every accepted message is pushed here. */
  outbox?: MockSentSms[];
  /** Outcome per receptor (`09XXXXXXXXX`). Default `sent`. */
  scenarios?: Record<string, MockSmsScenario>;
};
```

**Exported from:** `@nexload-sdk/sms/server/adapters`

Public type exported by @nexload-sdk/sms.

[Source](https://github.com/gecut/nexload-sdk/blob/main/packages/sms/src/server/adapters/mock.ts#L10)

### `MockSmsScenario`

```ts
type MockSmsScenario = "sent" | "failed" | "throw" | "timeout";
```

**Exported from:** `@nexload-sdk/sms/server/adapters`

Public type exported by @nexload-sdk/sms.

[Source](https://github.com/gecut/nexload-sdk/blob/main/packages/sms/src/server/adapters/mock.ts#L6)

### `PrivateKeyInput`

```ts
type PrivateKeyInput = string | { pem: string; kid: string };
```

**Exported from:** `@nexload-sdk/sms/server`

A PKCS#8 PEM private key, or one pinned to its expected `kid` (RFC 7638 thumbprint).

[Source](https://github.com/gecut/nexload-sdk/blob/main/packages/seal/src/open/opener.ts#L10)

### `PurgeSmsMessagesOptions`

```ts
type PurgeSmsMessagesOptions = {
  /** Messages that one statement deletes at most. Default 500, at most 5000. */
  batchSize?: number;
  /** Statements that one call runs at most. Default 20. */
  maxBatches?: number;
};
```

**Exported from:** `@nexload-sdk/sms/payload`

Public type exported by @nexload-sdk/sms.

[Source](https://github.com/gecut/nexload-sdk/blob/main/packages/sms/src/payload/messages/purge.ts#L6)

### `PurgeSmsMessagesResult`

```ts
type PurgeSmsMessagesResult = { deleted: number; more: boolean };
```

**Exported from:** `@nexload-sdk/sms/payload`

`more`: messages past their time are left, because the call reached its bound.

[Source](https://github.com/gecut/nexload-sdk/blob/main/packages/sms/src/payload/messages/purge.ts#L14)

### `RegisteredSmsTemplates`

```ts
type RegisteredSmsTemplates = SmsRegister extends { templates: infer T extends AnySmsTemplates } ? T : AnySmsTemplates;
```

**Exported from:** `@nexload-sdk/sms`

Public type exported by @nexload-sdk/sms.

[Source](https://github.com/gecut/nexload-sdk/blob/main/packages/sms/src/core/templates.ts#L47)

### `ResolvedSmsTemplate`

```ts
type ResolvedSmsTemplate = SmsTemplateShape & { sensitive: boolean; /** Effective time to live in ms, `null` for none. */ ttlMs: number | null; providers: Readonly<Record<string, unknown>> };
```

**Exported from:** `@nexload-sdk/sms`

Public type exported by @nexload-sdk/sms.

[Source](https://github.com/gecut/nexload-sdk/blob/main/packages/sms/src/core/templates.ts#L23)

### `RunSmsAdapterContractOptions`

```ts
type RunSmsAdapterContractOptions = { adapter: SmsAdapter; credentials: unknown; mapping: unknown; fixtures: SmsAdapterFixture[] };
```

**Exported from:** `@nexload-sdk/sms/testing`

Public type exported by @nexload-sdk/sms.

[Source](https://github.com/gecut/nexload-sdk/blob/main/packages/sms/src/testing/index.ts#L23)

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

**Exported from:** `@nexload-sdk/sms/payload/client`

Public type exported by @nexload-sdk/sms.

[Source](https://github.com/gecut/nexload-sdk/blob/main/packages/seal/src/payload/client/sealed-credentials-field.tsx#L21)

### `SendNowResult`

```ts
type SendNowResult = { messageId?: string };
```

**Exported from:** `@nexload-sdk/sms/server`

Public type exported by @nexload-sdk/sms.

[Source](https://github.com/gecut/nexload-sdk/blob/main/packages/sms/src/server/create-server.ts#L45)

### `SendResult`

```ts
type SendResult =
  | { status: "sent"; messageId?: string; providerData?: unknown }
  | { status: "failed"; failureCode: SmsErrorCode | string; providerData?: unknown };
```

**Exported from:** `@nexload-sdk/sms`

A provider's answer. `sent` means accepted by the provider. `failed` is a permanent rejection (invalid number,
unknown template, invalid token): it is not retried. A thrown error is transient: the worker retries.

[Source](https://github.com/gecut/nexload-sdk/blob/main/packages/sms/src/adapter/types.ts#L30)

### `SmsAdapter`

```ts
type SmsAdapter<C extends z.ZodObject = z.ZodObject, M extends z.ZodType = z.ZodType> = SmsAdapterImplementation<C, M> & {
  readonly descriptor: SmsAdapterDescriptor<string, C, M>;
};
```

**Exported from:** `@nexload-sdk/sms`

Public type exported by @nexload-sdk/sms.

[Source](https://github.com/gecut/nexload-sdk/blob/main/packages/sms/src/adapter/types.ts#L54)

### `SmsAdapterContext`

```ts
type SmsAdapterContext<C extends z.ZodObject = z.ZodObject, M extends z.ZodType = z.ZodType> = {
  credentials: z.output<C>;
  mapping: z.output<M>;
  template: SmsTemplateShape;
  /** Normalized `09XXXXXXXXX`. */
  receptor: string;
  /** Every template token; an absent optional token is `""`. */
  tokens: Readonly<Record<string, string>>;
  sender?: string;
  fetch: typeof fetch;
  signal: AbortSignal;
  logger: Logger;
};
```

**Exported from:** `@nexload-sdk/sms`

Public type exported by @nexload-sdk/sms.

[Source](https://github.com/gecut/nexload-sdk/blob/main/packages/sms/src/adapter/types.ts#L34)

### `SmsAdapterDescriptor`

```ts
type SmsAdapterDescriptor<T extends string = string, C extends z.ZodObject = z.ZodObject, M extends z.ZodType = z.ZodType> = {
  /** `/^[a-z][a-z0-9-]*$/`, for example `kavenegar`. */
  type: T;
  /** Credentials schema; the admin panel renders and seals it (`SealedCredentialsField`). */
  credentials: C;
  /** Schema of one template's entry for this provider, for example `{ pattern }` or `{ bodyId }`. */
  mapping: M;
  /**
   * Extra check of a template against this provider. Returns an error message, or undefined when the template fits.
   * Method syntax on purpose: a specific descriptor must stay assignable to `AnySmsAdapterDescriptor`.
   */
  checkTemplate?(template: SmsTemplateShape, mapping: z.output<M>): string | undefined;
};
```

**Exported from:** `@nexload-sdk/sms`

Public type exported by @nexload-sdk/sms.

[Source](https://github.com/gecut/nexload-sdk/blob/main/packages/sms/src/adapter/types.ts#L10)

### `SmsAdapterFixture`

```ts
type SmsAdapterFixture = {
  name: string;
  /** Overrides the default context: template `contract` with one token `token`, receptor `09120000000`, tokens `{ token: "1234" }`, the runner's mapping. */
  ctx?: Partial<Omit<SmsAdapterContext, "credentials" | "fetch" | "signal" | "logger">>;
  /** Expected HTTP calls, in order. `body`, when set, must equal the request body string exactly. Every call must be made. */
  http?: Array<{ method: string; url: string; body?: string; response: { status: number; body: unknown } }>;
  /** Dot paths into the `SendResult`. Mutually exclusive with `expectError`. */
  expect?: Record<string, unknown>;
  /** Passes only if `send` rejects with an `SmsError` of this code. */
  expectError?: { code: string };
};
```

**Exported from:** `@nexload-sdk/sms/testing`

Public type exported by @nexload-sdk/sms.

[Source](https://github.com/gecut/nexload-sdk/blob/main/packages/sms/src/testing/index.ts#L11)

### `SmsAdapterImplementation`

```ts
type SmsAdapterImplementation<C extends z.ZodObject = z.ZodObject, M extends z.ZodType = z.ZodType> = {
  send(ctx: SmsAdapterContext<C, M>): Promise<SendResult>;
  /** Returns `raw` without secrets, message text or receptor; stored as `providerData`. */
  redact(raw: unknown): unknown;
};
```

**Exported from:** `@nexload-sdk/sms`

Public type exported by @nexload-sdk/sms.

[Source](https://github.com/gecut/nexload-sdk/blob/main/packages/sms/src/adapter/types.ts#L48)

### `SmsCmsClient`

```ts
type SmsCmsClient = InferOperationsClient<typeof smsContract>;
```

**Exported from:** `@nexload-sdk/sms/server`

The operations client API uses to reach CMS, authenticated with the service token (for example through `baseInit`).

[Source](https://github.com/gecut/nexload-sdk/blob/main/packages/sms/src/server/runtime.ts#L16)

### `SmsErrorCode`

```ts
type SmsErrorCode =
  | "INVALID_CREDENTIALS"
  | "SEAL_INVALID"
  | "SEAL_KEY_UNKNOWN"
  | "NO_ACTIVE_PROVIDER"
  | "PROVIDER_UNMAPPED"
  | "PROVIDER_ERROR"
  | "PROVIDER_TIMEOUT"
  | "INVALID_RECEPTOR"
  | "INVALID_TOKENS"
  | "TEMPLATE_UNKNOWN"
  | "MESSAGE_NOT_FOUND"
  | "INVALID_TRANSITION"
  | "PROVIDER_ACCOUNT"
  | "CLAIM_LIMIT"
  | "TEMPLATE_NOT_DEPLOYED"
  | "EXPIRED";
```

**Exported from:** `@nexload-sdk/sms`

Public type exported by @nexload-sdk/sms.

[Source](https://github.com/gecut/nexload-sdk/blob/main/packages/sms/src/core/errors.ts#L1)

### `SmsMessageInput`

```ts
type SmsMessageInput<T extends AnySmsTemplates = RegisteredSmsTemplates> = string extends keyof DefsOf<T>
  ? LooseSmsMessageInput
  : { [N in keyof DefsOf<T> & string]: { template: N; to: string; tokens: SmsTokens<DefsOf<T>[N]> } }[keyof DefsOf<T> & string];
```

**Exported from:** `@nexload-sdk/sms`

What `enqueueSms` and `sendNow` take: a template name, a receptor and that template's tokens.

[Source](https://github.com/gecut/nexload-sdk/blob/main/packages/sms/src/core/templates.ts#L58)

### `SmsPluginOptions`

```ts
type SmsPluginOptions = {
  /** SPKI PEM of the API's seal public key (the same `NEXLOAD_SEAL_PUBLIC_KEY` payment uses). */
  sealPublicKey: string;
  /** Shared secret API sends as `Authorization: Bearer <serviceToken>`. At least 32 characters. */
  serviceToken: string;
  /** Decides who is an SMS admin. There is no default. */
  isAdmin: (req: PayloadRequest) => boolean;
  /** Provider descriptors offered in the panel. */
  providerTypes: readonly AnySmsAdapterDescriptor[];
  /** The shared templates module (`defineSmsTemplates`). */
  templates: AnySmsTemplates;
  /**
   * Default 3 tries (at most 20), 30 s base delay doubling per try up to `maxDelayMs` (default 10 min). A retry caused by the provider setup (account, credentials, seal key,
   * mapping) is held instead: it does not spend a try and waits with the same backoff, capped at `maxHeldDelayMs` (default 10 min).
   */
  retry?: { maxTries?: number; baseDelayMs?: number; maxDelayMs?: number; maxHeldDelayMs?: number };
  /**
   * How long `sent` and `failed` messages stay after their last change, in milliseconds. `purgeSmsMessages` deletes older ones
   * when the host calls it. There is no default: without a time a message is kept. Keep at least the time in which an
   * idempotency key can come again, and the window of any count that the host makes over `sms-messages`.
   */
  retention?: SmsRetention;
  /** Called once for each call of an operation, also for a refused one, as `onSettled` of `createPayloadEndpoints`. */
  onSettled?: (event: CMSOperationSettledEvent) => Promise<void> | void;
  /** `false` keeps unexpected failures of an operation out of Payload's log; it needs `onSettled`. As `logFailures` of `createPayloadEndpoints`. */
  logFailures?: boolean;
  logger?: Logger;
};
```

**Exported from:** `@nexload-sdk/sms/payload`

Public type exported by @nexload-sdk/sms.

[Source](https://github.com/gecut/nexload-sdk/blob/main/packages/sms/src/payload/options.ts#L14)

### `SmsServer`

```ts
type SmsServer<T extends AnySmsTemplates = AnySmsTemplates> = {
  /**
   * Creates a new queue worker. Keep one for the whole process, also when a scheduler calls `tick()`, and call `stop()` before
   * the process ends. The worker holds the results that CMS did not take, so a new one does not know them: their messages may
   * be sent again.
   */
  worker(options?: SmsWorkerOptions): SmsWorker;
  /** Sends now (OTP) and records the result. Throws `SmsError` when the message was not sent. */
  sendNow(input: SmsMessageInput<T>): Promise<SendNowResult>;
  /**
   * Resolves when every record that `sendNow` left behind (see `recordWaitMs`) is stored or has failed, after `cmsTimeoutMs` at
   * the latest. Never rejects. Call it at shutdown, once the running `sendNow` calls have answered.
   */
  flush(): Promise<void>;
};
```

**Exported from:** `@nexload-sdk/sms/server`

Public type exported by @nexload-sdk/sms.

[Source](https://github.com/gecut/nexload-sdk/blob/main/packages/sms/src/server/create-server.ts#L47)

### `SmsServerOptions`

```ts
type SmsServerOptions<T extends AnySmsTemplates = AnySmsTemplates> = {
  /** Operations client for `smsContract`, sending the service token on every call. */
  cms: SmsCmsClient;
  sealPrivateKeys: PrivateKeyInput[];
  adapters: SmsAdapter[];
  /** The shared templates module; it types `sendNow`. */
  templates: T;
  logger: Logger;
  fetch?: typeof fetch;
  /** How long opened credentials stay in memory. Default 60 s. */
  credentialsTtlMs?: number;
  /** Deadline for one provider send. Default 5 s. */
  adapterTimeoutMs?: number;
  /** How long `sendNow` reuses the active provider it read. Default 10 s; switching provider takes effect after it. */
  providerCacheMs?: number;
  /**
   * Deadline for one call to CMS. Default 10 s. A call past it is aborted and rejects with an error named `TimeoutError`; CMS
   * may still have done its part.
   */
  cmsTimeoutMs?: number;
  /**
   * How long `sendNow` waits until CMS stored the record of the send. Default 1 s. A slower write goes on in the background:
   * call `flush()` before the process ends. `0` does not wait, `Infinity` waits until the write ends.
   */
  recordWaitMs?: number;
};
```

**Exported from:** `@nexload-sdk/sms/server`

Public type exported by @nexload-sdk/sms.

[Source](https://github.com/gecut/nexload-sdk/blob/main/packages/sms/src/server/create-server.ts#L18)

### `SmsTemplateDefinition`

```ts
type SmsTemplateDefinition<D extends readonly AnySmsAdapterDescriptor[] = readonly AnySmsAdapterDescriptor[]> = {
  tokens: readonly string[];
  /** Tokens that may be left out. Kavenegar omits them; Melipayamak sends `""` in their slot. */
  optional?: readonly string[];
  /** Tokens hidden from reads and cleared after the send (OTP). */
  sensitive?: boolean;
  /**
   * How long a queued message stays worth sending, in ms (positive integer). Past it the message fails with `EXPIRED`
   * and is never sent. Default: 10 minutes for a `sensitive` template, none otherwise.
   */
  ttlMs?: number;
  /** Mapping per provider type, validated by that descriptor's `mapping` schema. A missing type blocks activating it. */
  providers: { [K in D[number] as K["type"]]?: z.input<K["mapping"]> };
};
```

**Exported from:** `@nexload-sdk/sms`

One template as written in code: token names, which are optional, privacy, and the per-provider mapping.

[Source](https://github.com/gecut/nexload-sdk/blob/main/packages/sms/src/core/templates.ts#L8)

### `SmsTemplateShape`

```ts
type SmsTemplateShape = { name: string; tokens: readonly string[]; optional: readonly string[] };
```

**Exported from:** `@nexload-sdk/sms`

What an adapter and a descriptor see of a template.

[Source](https://github.com/gecut/nexload-sdk/blob/main/packages/sms/src/adapter/types.ts#L8)

### `SmsTemplates`

```ts
type SmsTemplates<
  D extends readonly AnySmsAdapterDescriptor[] = readonly AnySmsAdapterDescriptor[],
  Defs extends Record<string, SmsTemplateDefinition<D>> = Record<string, SmsTemplateDefinition<D>>,
> = Readonly<{
  descriptors: D;
  definitions: Defs;
  names: readonly (keyof Defs & string)[];
  get(name: string): ResolvedSmsTemplate | undefined;
  /** Names of templates that have no mapping for provider `type`. */
  unmappedFor(type: string): string[];
}>;
```

**Exported from:** `@nexload-sdk/sms`

Public type exported by @nexload-sdk/sms.

[Source](https://github.com/gecut/nexload-sdk/blob/main/packages/sms/src/core/templates.ts#L25)

### `SmsTokens`

```ts
type SmsTokens<Def> = { [K in Exclude<TokenNames<Def>, OptionalNames<Def>>]: string } & { [K in OptionalNames<Def>]?: string };
```

**Exported from:** `@nexload-sdk/sms`

Public type exported by @nexload-sdk/sms.

[Source](https://github.com/gecut/nexload-sdk/blob/main/packages/sms/src/core/templates.ts#L53)

### `SmsWorker`

```ts
type SmsWorker = {
  /** Schedules a pass every `intervalMs`. Calling it twice, or after `stop()`, does nothing. */
  start(): void;
  /**
   * Runs one pass now. During a running pass it waits for one more pass, which all calls made in that time share. Does nothing
   * after `stop()`. For tests and cron-style hosts. Such a host calls `tick()` on one worker each time, not on a new one, and
   * calls `stop()` before the process ends: the results that CMS did not take live in the worker.
   */
  tick(): Promise<void>;
  /**
   * Stops scheduling and waits for the running pass, which ends after the send in flight and gives its unsent messages back.
   * Then it reports once more the results that CMS did not take, until three of these reports failed. A result that is still
   * open is logged with its message id: that message may be sent again, unless it is sensitive.
   */
  stop(options?: SmsWorkerStopOptions): Promise<void>;
  /** A copy of the current state, for a health check. */
  status(): SmsWorkerStatus;
};
```

**Exported from:** `@nexload-sdk/sms/server`

Public type exported by @nexload-sdk/sms.

[Source](https://github.com/gecut/nexload-sdk/blob/main/packages/sms/src/server/worker.ts#L38)

### `SmsWorkerOptions`

```ts
type SmsWorkerOptions = {
  /** Time between the end of one pass and the start of the next, in milliseconds. Default 10 s. A full batch is followed at once. */
  intervalMs?: number;
  /** How long CMS holds a claimed message for this worker, in milliseconds. Default 60 s. More than `adapterTimeoutMs`. */
  leaseMs?: number;
  /**
   * Wraps every pass, scheduled or from `tick()`, for a host that keeps a request context of its own. Await `pass()` once.
   * `getLogContext().traceId` is already the trace id of the pass.
   */
  runPass?: (pass: () => Promise<void>) => Promise<void>;
};
```

**Exported from:** `@nexload-sdk/sms/server`

Public type exported by @nexload-sdk/sms.

[Source](https://github.com/gecut/nexload-sdk/blob/main/packages/sms/src/server/worker.ts#L7)

### `SmsWorkerStatus`

```ts
type SmsWorkerStatus = {
  /** `idle` until `start()`, also for a host that only calls `tick()`. `stopping` while a pass still runs after `stop()`. */
  state: "idle" | "started" | "stopping" | "stopped";
  /** ISO start of the running pass; an old one means that the pass hangs. */
  runningSince: string | null;
  /**
   * `failure`: CMS did not take a result, or the pass threw. `more`: the pass succeeded with a full batch, and the next one
   * follows at once.
   */
  lastPass: { startedAt: string; durationMs: number; outcome: "success" | "failure"; more: boolean } | null;
};
```

**Exported from:** `@nexload-sdk/sms/server`

Public type exported by @nexload-sdk/sms.

[Source](https://github.com/gecut/nexload-sdk/blob/main/packages/sms/src/server/worker.ts#L26)

### `SmsWorkerStopOptions`

```ts
type SmsWorkerStopOptions = {
  /** Longest wait in milliseconds, for the running pass and the last reports together. 0 does not wait. Default: no limit. */
  timeoutMs?: number;
  /** Ends the wait when it aborts. */
  signal?: AbortSignal;
};
```

**Exported from:** `@nexload-sdk/sms/server`

Public type exported by @nexload-sdk/sms.

[Source](https://github.com/gecut/nexload-sdk/blob/main/packages/sms/src/server/worker.ts#L19)

## Entrypoints and Runtime Constraints

* **Module format:** ESM only (`"type": "module"`), Node `^22.23.5 || ^24.22.3 || >=26.13.1`. Needs `zod >=4.6.0 <5.0.0`.
* **`@nexload-sdk/sms`, `./server`, `./server/adapters`, `./testing`:** never import `payload`.
* **`@nexload-sdk/sms/payload`:** Payload server only (`payload >=3.95.0 <4.0.0`). Never imports `./server` and never calls `fetch`.
* **`@nexload-sdk/sms/payload/client`:** Payload admin panel only (`@payloadcms/ui >=3.95.0 <4.0.0`, `react ~19.0.9 || ~19.1.10 || ~19.2.9 || ^19.3.1`).
* **Database:** SQL adapters only. MongoDB is not supported.
* **Seal:** credentials are sealed and opened by `@nexload-sdk/seal` (purpose `nexload:sms`, exported as `SMS_SEAL_PURPOSE`).
* **Errors:** `SmsError` with `code` and Persian `messageFa`. `isSmsError(error)` and `error instanceof SmsError` also hold for an error of a second installed copy. `instanceof` a subclass of your own holds only for errors of that subclass. A CMS call that failed or took too long is not an `SmsError`; use `isTimeoutError` of `@nexload-sdk/payload-operations/plugins/timeout`.

## Error Codes Hosts Usually Map

| Code | Where | Meaning |
| --- | --- | --- |
| `INVALID_RECEPTOR` | `sendNow`, provider | The number is not an Iranian mobile number. |
| `INVALID_TOKENS` | `enqueueSms`, `sendNow` | Missing or unknown token names for the template. |
| `TEMPLATE_UNKNOWN` | `enqueueSms`, `sendNow` | The template is not in the shared module. |
| `NO_ACTIVE_PROVIDER` | `sendNow` | No provider is active in CMS. |
| `PROVIDER_UNMAPPED` | activation | Some template has no mapping for the provider type. In an `APIError` (409), with the `SmsError` as `cause`. |
| `INVALID_CREDENTIALS` | activation | The provider would be active without credentials, or the credentials do not fit its type. In an `APIError` (422), with the `SmsError` as `cause`. |
| `PROVIDER_ERROR` | `sendNow` | Transient provider failure; the message was not sent. |
| `PROVIDER_TIMEOUT` | `sendNow` | The provider did not answer within `adapterTimeoutMs`. |
| `PROVIDER_ACCOUNT` | `sendNow` | The provider account has a problem: no credit, a wrong API key or username. Queued messages are held until an admin fixes it. |
| `INVALID_TRANSITION` | retry, activation | The message cannot be retried (for example a sensitive message, an expired message or an immediate send), or one update call would activate one of several providers. |
| `CLAIM_LIMIT` | stored as `lastError` | The worker claimed the message too often without a report, a sensitive one once. It may have been delivered. Never thrown. |
| `EXPIRED` | stored as `lastError` | The message passed its `expiresAt` (template `ttlMs`, 10 minutes for sensitive templates) and was not sent. Never thrown. |

## Logging Events

Structured logs use `@nexload-sdk/logger`. Receptors appear only masked; tokens, credentials, idempotency keys and provider payloads are never logged. Alert on the events of level `error`, on `sms.message.held` and on `sms.service_token.rejected`.

API, child `sms.server`:

| Event | Level | Meaning |
| --- | --- | --- |
| `sms.worker.started`, `sms.worker.stopped` | `info` | Start and end of the schedule. |
| `sms.messages.completed` | `info`; `debug` when nothing was claimed; `warn` when messages were given back because the lease was too short | One line for each pass: `claimed`, `sent`, `failed`, `retry`, `skipped`, `durationMs`, `outcome`. It counts what CMS stored. |
| `sms.messages.failed` | `error` | The pass failed, for example because CMS did not answer the claim. |
| `sms.message.report_failed` | `error` | CMS did not take a result. The worker keeps it. |
| `sms.report.repeat_failed` | `warn` | Kept results still fail; `pending` says how many. |
| `sms.report.dropped` | `error` | More than 100 results were kept; the message of the oldest may be sent again. |
| `sms.worker.reports_lost` | `error` | The worker stopped with results that CMS did not take. `messageIds` may be sent again. |
| `sms.messages.release_failed` | `warn` | CMS did not take unsent messages back; `messageIds` names all that wait for their lease. A sensitive one then ends as `CLAIM_LIMIT`. |
| `sms.message.report_retried` | `warn` | CMS refused the provider data; the result is reported without it. |
| `sms.message.report_gone` | `debug` | The message was deleted before its report. |
| `sms.worker.pass_slow` | `warn` | A pass runs longer than `leaseMs`. |
| `sms.worker.pass_failed` | `error` | `runPass` of the host threw. |
| `sms.worker.stop_timed_out` | `warn` | `stop()` gave up waiting for the pass. |
| `sms.immediate.record_failed` | `error` | The record of a `sendNow` is missing. The SMS itself is not affected. |
| `sms.provider.sent` | `debug` | The provider accepted a message. |
| `sms.provider.refused`, `sms.provider.send_failed`, `sms.provider.redact_failed` | `warn` | A permanent rejection, a failed send that is retried, an answer that is not stored. |
| `sms.delivery.crashed` | `error` | An unexpected error while a message was sent. |
| `sms.mock.recorded` | `debug` | The mock adapter recorded a message. |

CMS, child `sms.payload`:

| Event | Level | Meaning |
| --- | --- | --- |
| `sms.message.queued`, `sms.message.duplicate_skipped`, `sms.message.receptor_rejected` | `debug` | What `enqueueSms` did. |
| `sms.message.sent` | `info` | A result was stored. |
| `sms.message.failed` | `warn` | The message failed for good; `code` says why. |
| `sms.message.held` | `warn` | The provider setup needs an admin. |
| `sms.message.retry_scheduled`, `sms.message.released`, `sms.message.report_ignored` | `debug` | Queued for another try, given back unsent, or reported under an old lease. |
| `sms.message.expired`, `sms.message.claim_limit_reached` | `warn` | The message ended without a send in time, or without a report. |
| `sms.messages.end_failed` | `error` | Messages could not be ended, for example because a hook of the host threw. |
| `sms.messages.purged` | `info`; `debug` when nothing was deleted | `deleted`, `more`, `durationMs`. |
| `sms.message.retried` | `info` | An admin queued a failed message again. |
| `sms.message.retry_refused`, `sms.message.retry_forbidden` | `warn` | An admin retry was refused, or the caller is no SMS admin. |
| `sms.provider.activated` | `info` | Another provider became active. |
| `sms.service_token.rejected` | `warn` | An operation was called with a missing or wrong service token. |

Payload logs a refused provider write itself, at `error`. `loggingLevels: { APIError: "info" }` in the Payload config lowers it, for every `APIError`.
