# API Reference & Compatibility

Public exports, runtime constraints, error codes and logging events.

**Topic:** api
**Package:** `@nexload-sdk/sms` v0.1.0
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

[Source](https://github.com/gecut/nexload-sdk/blob/main/packages/sms/src/server/create-server.ts#L64)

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
enqueueSms<T extends AnySmsTemplates = Readonly<{ descriptors: readonly AnySmsAdapterDescriptor[]; definitions: any; names: readonly string[]; get(name: string): ResolvedSmsTemplate | undefined; unmappedFor(type: string): string[]; }>>(req: PayloadRequest, input: SmsMessageInput<T>) => Promise<EnqueueSmsResult>
```

**Exported from:** `@nexload-sdk/sms/payload`

Queues an SMS on `req`'s transaction, like payment's `queueTask`: when the surrounding write rolls back, the row never
exists, so no SMS goes out for it. API's worker sends it. Throws `TEMPLATE_UNKNOWN` / `INVALID_TOKENS`; a receptor
that is not an Iranian mobile number is returned as `{ queued: false }`.

[Source](https://github.com/gecut/nexload-sdk/blob/main/packages/sms/src/payload/messages/enqueue.ts#L16)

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

[Source](https://github.com/gecut/nexload-sdk/blob/main/packages/sms/src/core/errors.ts#L82)

### `isSmsErrorCode`

```ts
isSmsErrorCode(value: unknown) => value is SmsErrorCode
```

**Exported from:** `@nexload-sdk/sms`

True for a string that is one of the package's error codes (a provider's own failure code is not).

[Source](https://github.com/gecut/nexload-sdk/blob/main/packages/sms/src/core/errors.ts#L87)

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

[Source](https://github.com/gecut/nexload-sdk/blob/main/packages/sms/src/core/errors.ts#L63)

## Constants

### `ClaimedMessageSchema`

```ts
ClaimedMessageSchema: z.ZodObject<{ messageId: z.ZodString; template: z.ZodString; receptor: z.ZodString; tokens: z.ZodRecord<z.ZodString, z.ZodString>; claimedAt: z.ZodISODateTime; }, z.core.$strip>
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

[Source](https://github.com/gecut/nexload-sdk/blob/main/packages/sms/src/contract/schemas.ts#L30)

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
ReportResultSchema: z.ZodDiscriminatedUnion<[z.ZodObject<{ outcome: z.ZodLiteral<"sent">; providerMessageId: z.ZodOptional<z.ZodString>; providerData: z.ZodOptional<z.ZodUnknown>; }, z.core.$strip>, z.ZodObject<{ outcome: z.ZodLiteral<"failed">; code: z.ZodString; }, z.core.$strip>, z.ZodObject<{ outcome: z.ZodLiteral<"retry">; code: z.ZodString; }, z.core.$strip>], "outcome">
```

**Exported from:** `@nexload-sdk/sms`

Public constant exported by @nexload-sdk/sms.

[Source](https://github.com/gecut/nexload-sdk/blob/main/packages/sms/src/contract/schemas.ts#L28)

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

[Source](https://github.com/gecut/nexload-sdk/blob/main/packages/sms/src/server/adapters/kavenegar.ts#L72)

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
smsContract: { readonly sms: { readonly claimMessages: import("@nexload-sdk/payload-operations").CMSOperation<z.ZodObject<{ limit: z.ZodNumber; leaseMs: z.ZodNumber; }, z.core.$strip>, z.ZodObject<{ provider: z.ZodNullable<z.ZodObject<{ providerId: z.ZodString; providerType: z.ZodString; sender: z.ZodOptional<z.ZodString>; sealedCredentials: z.ZodNullable<z.ZodString>; }, z.core.$strip>>; messages: z.ZodArray<z.ZodObject<{ messageId: z.ZodString; template: z.ZodString; receptor: z.ZodString; tokens: z.ZodRecord<z.ZodString, z.ZodString>; claimedAt: z.ZodISODateTime; }, z.core.$strip>>; }, z.core.$strip>, Readonly<Record<string, Readonly<{ data?: z.ZodType<unknown, unknown, z.core.$ZodTypeInternals<unknown, unknown>> | undefined; message: string; status: number; }>>>>; readonly reportMessage: import("@nexload-sdk/payload-operations").CMSOperation<z.ZodObject<{ messageId: z.ZodString; claimedAt: z.ZodISODateTime; providerId: z.ZodString; providerType: z.ZodString; result: z.ZodDiscriminatedUnion<[z.ZodObject<{ outcome: z.ZodLiteral<"sent">; providerMessageId: z.ZodOptional<z.ZodString>; providerData: z.ZodOptional<z.ZodUnknown>; }, z.core.$strip>, z.ZodObject<{ outcome: z.ZodLiteral<"failed">; code: z.ZodString; }, z.core.$strip>, z.ZodObject<{ outcome: z.ZodLiteral<"retry">; code: z.ZodString; }, z.core.$strip>], "outcome">; }, z.core.$strip>, z.ZodObject<{ status: z.ZodEnum<{ failed: "failed"; sent: "sent"; queued: "queued"; claimed: "claimed"; }>; }, z.core.$strip>, { MESSAGE_NOT_FOUND: ErrorDefinition; }>; readonly getActiveProvider: import("@nexload-sdk/payload-operations").CMSOperation<z.ZodObject<{}, z.core.$strip>, z.ZodObject<{ providerId: z.ZodString; providerType: z.ZodString; sender: z.ZodOptional<z.ZodString>; sealedCredentials: z.ZodNullable<z.ZodString>; }, z.core.$strip>, { NO_ACTIVE_PROVIDER: ErrorDefinition; }>; readonly recordImmediate: import("@nexload-sdk/payload-operations").CMSOperation<z.ZodObject<{ template: z.ZodString; receptor: z.ZodString; tokens: z.ZodRecord<z.ZodString, z.ZodString>; providerId: z.ZodString; providerType: z.ZodString; result: z.ZodDiscriminatedUnion<[z.ZodObject<{ outcome: z.ZodLiteral<"sent">; providerMessageId: z.ZodOptional<z.ZodString>; providerData: z.ZodOptional<z.ZodUnknown>; }, z.core.$strip>, z.ZodObject<{ outcome: z.ZodLiteral<"failed">; code: z.ZodString; }, z.core.$strip>], "outcome">; }, z.core.$strip>, z.ZodObject<{ messageId: z.ZodString; }, z.core.$strip>, { INVALID_RECEPTOR: ErrorDefinition; TEMPLATE_UNKNOWN: ErrorDefinition; }>; }; }
```

**Exported from:** `@nexload-sdk/sms`

Public constant exported by @nexload-sdk/sms.

[Source](https://github.com/gecut/nexload-sdk/blob/main/packages/sms/src/contract/index.ts#L40)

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

### `EnqueueSmsResult`

```ts
type EnqueueSmsResult = { queued: true; id: string } | { queued: false; reason: "invalid-receptor" };
```

**Exported from:** `@nexload-sdk/sms/payload`

Public type exported by @nexload-sdk/sms.

[Source](https://github.com/gecut/nexload-sdk/blob/main/packages/sms/src/payload/messages/enqueue.ts#L9)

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

[Source](https://github.com/gecut/nexload-sdk/blob/main/packages/sms/src/server/create-server.ts#L33)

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
  logger?: Logger;
};
```

**Exported from:** `@nexload-sdk/sms/payload`

Public type exported by @nexload-sdk/sms.

[Source](https://github.com/gecut/nexload-sdk/blob/main/packages/sms/src/payload/options.ts#L11)

### `SmsServer`

```ts
type SmsServer<T extends AnySmsTemplates = AnySmsTemplates> = {
  worker(options?: SmsWorkerOptions): SmsWorker;
  /** Sends now (OTP) and records the result. Throws `SmsError` when the message was not sent. */
  sendNow(input: SmsMessageInput<T>): Promise<SendNowResult>;
};
```

**Exported from:** `@nexload-sdk/sms/server`

Public type exported by @nexload-sdk/sms.

[Source](https://github.com/gecut/nexload-sdk/blob/main/packages/sms/src/server/create-server.ts#L35)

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
};
```

**Exported from:** `@nexload-sdk/sms/server`

Public type exported by @nexload-sdk/sms.

[Source](https://github.com/gecut/nexload-sdk/blob/main/packages/sms/src/server/create-server.ts#L16)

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
  /** Schedules a pass every `intervalMs`. Calling it twice does nothing. */
  start(): void;
  /** Runs one pass now (after any running pass). For tests and cron-style hosts. */
  tick(): Promise<void>;
  /** Stops scheduling and waits for the running pass. */
  stop(): Promise<void>;
};
```

**Exported from:** `@nexload-sdk/sms/server`

Public type exported by @nexload-sdk/sms.

[Source](https://github.com/gecut/nexload-sdk/blob/main/packages/sms/src/server/worker.ts#L8)

### `SmsWorkerOptions`

```ts
type SmsWorkerOptions = { intervalMs?: number; leaseMs?: number };
```

**Exported from:** `@nexload-sdk/sms/server`

Public type exported by @nexload-sdk/sms.

[Source](https://github.com/gecut/nexload-sdk/blob/main/packages/sms/src/server/worker.ts#L6)

## Entrypoints and Runtime Constraints

* **Module format:** ESM only (`"type": "module"`), Node `^22.23.5 || ^24.22.3 || >=26.13.1`. Needs `zod >=4.6.0 <5.0.0`.
* **`@nexload-sdk/sms`, `./server`, `./server/adapters`, `./testing`:** never import `payload`.
* **`@nexload-sdk/sms/payload`:** Payload server only (`payload >=3.95.0 <4.0.0`). Never imports `./server` and never calls `fetch`.
* **`@nexload-sdk/sms/payload/client`:** Payload admin panel only (`@payloadcms/ui >=3.95.0 <4.0.0`, `react ~19.0.9 || ~19.1.10 || ~19.2.9 || ^19.3.1`).
* **Database:** SQL adapters only. MongoDB is not supported.
* **Seal:** credentials are sealed and opened by `@nexload-sdk/seal` (purpose `nexload:sms`, exported as `SMS_SEAL_PURPOSE`).
* **Errors:** `SmsError` with `code` and Persian `messageFa`. `isSmsError(error)` and `error instanceof SmsError` both work across entry points.

## Error Codes Hosts Usually Map

| Code | Where | Meaning |
| --- | --- | --- |
| `INVALID_RECEPTOR` | `sendNow`, provider | The number is not an Iranian mobile number. |
| `INVALID_TOKENS` | `enqueueSms`, `sendNow` | Missing or unknown token names for the template. |
| `TEMPLATE_UNKNOWN` | `enqueueSms`, `sendNow` | The template is not in the shared module. |
| `NO_ACTIVE_PROVIDER` | `sendNow` | No provider is active in CMS. |
| `PROVIDER_UNMAPPED` | activation | Some template has no mapping for the provider type. |
| `PROVIDER_ERROR` | `sendNow` | Transient provider failure; the message was not sent. |
| `PROVIDER_TIMEOUT` | `sendNow` | The provider did not answer within `adapterTimeoutMs`. |
| `PROVIDER_ACCOUNT` | `sendNow` | The provider account has a problem: no credit, a wrong API key or username. Queued messages are held until an admin fixes it. |
| `INVALID_TRANSITION` | retry | The message cannot be retried (for example a sensitive message, an expired message or an immediate send). |
| `EXPIRED` | stored as `lastError` | The message passed its `expiresAt` (template `ttlMs`, 10 minutes for sensitive templates) and was not sent. Never thrown. |

## Logging Events Worth Alerting On

Structured logs use `@nexload-sdk/logger` (children `sms.payload` on CMS and `sms.server` on API). Receptors appear only masked; tokens, credentials and provider payloads are never logged.

| Event | Level | Meaning |
| --- | --- | --- |
| `sms.service_token.rejected` | `warn` | An operations call arrived with a wrong service token. |
| `sms.message.report_failed` | `error` | The worker could not report a result to CMS. |
| `sms.immediate.record_failed` | `warn` | `sendNow` could not record its result; the SMS itself was sent. |
| `sms.delivery.crashed` | `error` | Unexpected error while delivering a message. |
