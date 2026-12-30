# API Reference & Compatibility

Public exports, runtime constraints and error codes.

**Topic:** api
**Package:** `@nexload-sdk/seal` v0.1.0
**Canonical page:** https://gecut.github.io/nexload-sdk/packages/seal/api/
The inventory is generated from the package source exports across `.`, `./open`, `./payload` and `./payload/client`.

## Functions

### `SealedCredentialsField`

```ts
SealedCredentialsField({ path, field, publicKey, purpose, schemas, discriminatorField, flagField, readOnly }: SealedCredentialsFieldProps) => JSX.Element | null
```

**Exported from:** `@nexload-sdk/seal/payload/client`

Write-only credentials input. The typed values live only in this component's state. They are
checked against the selected schema and, only when they pass, sealed in the browser with the
project public key; only the token goes into the form, so neither Payload form state nor CMS ever
holds the plaintext.

[Source](https://github.com/gecut/nexload-sdk/blob/main/packages/seal/src/payload/client/sealed-credentials-field.tsx#L82)

### `createOpener`

```ts
createOpener(options: OpenerOptions) => Opener
```

**Exported from:** `@nexload-sdk/seal/open`

Opening side of the capability split (API only). Picks the key by the token's `kid`, refuses a
token sealed for another purpose before decrypting, and caches opened values in memory.

[Source](https://github.com/gecut/nexload-sdk/blob/main/packages/seal/src/open/opener.ts#L102)

### `createSealer`

```ts
createSealer(options: SealerOptions) => Sealer
```

**Exported from:** `@nexload-sdk/seal`

Sealing side of the capability split: holds only the public key, so it can run in CMS and in the
browser. Key import happens on first use and is memoized; a key that fails to import makes every
call reject with `SEAL_KEY_INVALID`.

[Source](https://github.com/gecut/nexload-sdk/blob/main/packages/seal/src/seal/sealer.ts#L60)

### `isSealError`

```ts
isSealError(value: unknown) => value is SealError
```

**Exported from:** `@nexload-sdk/seal`, `@nexload-sdk/seal/open`

Public function exported by @nexload-sdk/seal.

[Source](https://github.com/gecut/nexload-sdk/blob/main/packages/seal/src/core/errors.ts#L45)

### `readSealHeader`

```ts
readSealHeader(token: unknown) => SealHeader | undefined
```

**Exported from:** `@nexload-sdk/seal`

The `kid` and `purpose` of a token shaped like one this package seals: JWE compact with five
parts, an empty encrypted-key part (direct `ECDH-ES`), `alg` `ECDH-ES`, `enc` `A256GCM` and string
`kid` and `purpose`. `undefined` for anything else. Reads the header only; it cannot tell whether
the token opens.

[Source](https://github.com/gecut/nexload-sdk/blob/main/packages/seal/src/core/format.ts#L16)

### `sealedCredentialsField`

```ts
sealedCredentialsField(options: SealedCredentialsFieldOptions) => SealedCredentialsField
```

**Exported from:** `@nexload-sdk/seal/payload`

Payload pieces for credentials only the API can read. The admin panel validates input against the
discriminator's schema and seals it in the browser; the Local API may pass an object, which is
validated and sealed here. The hooks live on the fields, so spreading `fields` into a collection is
the whole wiring: only the input field's `beforeChange` writes the sealed and flag fields, and the
sealed field's `afterRead` hides its value on every Payload read. Read the token server-side
through the database adapter (`req.payload.db`). `versions.drafts` is not supported: a write then fails.

[Source](https://github.com/gecut/nexload-sdk/blob/main/packages/seal/src/payload/sealed-credentials-field.ts#L296)

## Classes

### `SealError`

```ts
class SealError
```

**Exported from:** `@nexload-sdk/seal`, `@nexload-sdk/seal/open`

Public classe exported by @nexload-sdk/seal.

[Source](https://github.com/gecut/nexload-sdk/blob/main/packages/seal/src/core/errors.ts#L29)

## Constants

### `sealErrorCodes`

```ts
sealErrorCodes: readonly ["SEAL_INVALID", "SEAL_KEY_INVALID", "SEAL_KEY_UNKNOWN", "SEAL_PURPOSE_MISMATCH"]
```

**Exported from:** `@nexload-sdk/seal`, `@nexload-sdk/seal/open`

Public constant exported by @nexload-sdk/seal.

[Source](https://github.com/gecut/nexload-sdk/blob/main/packages/seal/src/core/errors.ts#L1)

## Types

### `CredentialsChange`

```ts
type CredentialsChange = {
  data: Record<string, unknown> | undefined;
  operation: string;
  /** The stored document. Ignored on `create`, where a duplicate passes its source: a copy never holds credentials. */
  originalDoc?: Record<string, unknown> | undefined;
};
```

**Exported from:** `@nexload-sdk/seal/payload`

A write, as a collection's `beforeChange` hook sees it before the field hooks run.

[Source](https://github.com/gecut/nexload-sdk/blob/main/packages/seal/src/payload/sealed-credentials-field.ts#L55)

### `CredentialsInputRejection`

```ts
type CredentialsInputRejection = {
  reason: "malformed-seal" | "schema" | "unknown-discriminator";
  /** The discriminator value the input was checked against. */
  discriminator: string | undefined;
  /** Schema issue paths and codes only: issue messages and inputs may echo the secret. */
  issues?: { path: string[]; code: string }[];
};
```

**Exported from:** `@nexload-sdk/seal/payload`

Why the `beforeChange` hook refused the credentials input. Never holds the input itself.

[Source](https://github.com/gecut/nexload-sdk/blob/main/packages/seal/src/payload/sealed-credentials-field.ts#L14)

### `CredentialsJsonSchema`

```ts
type CredentialsJsonSchema = {
  type?: unknown;
  properties?: Record<string, CredentialPropertySchema>;
  required?: string[];
  [key: string]: unknown;
};
```

**Exported from:** `@nexload-sdk/seal/payload`

A credentials schema as JSON Schema (`z.toJSONSchema(schema, { io: "input" })`), built by
`sealedCredentialsField`. zod schemas cannot cross to the client; this can.

[Source](https://github.com/gecut/nexload-sdk/blob/main/packages/seal/src/payload/client/helpers.ts#L12)

### `Opener`

```ts
type Opener = {
  readonly purpose: string;
  /** The `kid` of every configured key, in `privateKeys` order. */
  keyIds(): Promise<string[]>;
  /** Opens a token sealed for this purpose. The value is unvalidated JSON; parse it with your schema. */
  open(token: unknown): Promise<unknown>;
};
```

**Exported from:** `@nexload-sdk/seal/open`

Public type exported by @nexload-sdk/seal.

[Source](https://github.com/gecut/nexload-sdk/blob/main/packages/seal/src/open/opener.ts#L21)

### `OpenerOptions`

```ts
type OpenerOptions = {
  /** Current key first; older keys stay until nothing sealed with them is left. */
  privateKeys: readonly PrivateKeyInput[];
  /** Must equal the sealer's purpose. */
  purpose: string;
  /** How long opened values stay in memory, keyed by token. Default 5 minutes; 0 disables the cache. */
  cacheTtlMs?: number;
};
```

**Exported from:** `@nexload-sdk/seal/open`

Public type exported by @nexload-sdk/seal.

[Source](https://github.com/gecut/nexload-sdk/blob/main/packages/seal/src/open/opener.ts#L12)

### `PrivateKeyInput`

```ts
type PrivateKeyInput = string | { pem: string; kid: string };
```

**Exported from:** `@nexload-sdk/seal/open`

A PKCS#8 PEM private key, or one pinned to its expected `kid` (RFC 7638 thumbprint).

[Source](https://github.com/gecut/nexload-sdk/blob/main/packages/seal/src/open/opener.ts#L10)

### `SealErrorCode`

```ts
type SealErrorCode = (typeof sealErrorCodes)[number];
```

**Exported from:** `@nexload-sdk/seal`, `@nexload-sdk/seal/open`

Public type exported by @nexload-sdk/seal.

[Source](https://github.com/gecut/nexload-sdk/blob/main/packages/seal/src/core/errors.ts#L3)

### `SealHeader`

```ts
type SealHeader = { kid: string; purpose: string };
```

**Exported from:** `@nexload-sdk/seal`

Public type exported by @nexload-sdk/seal.

[Source](https://github.com/gecut/nexload-sdk/blob/main/packages/seal/src/core/format.ts#L8)

### `SealedCredentialsField`

```ts
type SealedCredentialsField = {
  /** Spread into the collection's top-level `fields`. With `versions.drafts` every write is refused. */
  fields: Field[];
  /**
   * Whether the document has credentials once this write is stored. Call it from the collection's
   * `beforeChange` hook. It does not check the input itself: the field refuses the write when that is not valid.
   */
  willHoldCredentials(change: CredentialsChange): boolean;
};
```

**Exported from:** `@nexload-sdk/seal/payload`

Public type exported by @nexload-sdk/seal.

[Source](https://github.com/gecut/nexload-sdk/blob/main/packages/seal/src/payload/sealed-credentials-field.ts#L62)

### `SealedCredentialsFieldOptions`

```ts
type SealedCredentialsFieldOptions = {
  /** SPKI PEM of the project's public key (never the private one). */
  publicKey: string;
  /** For example `nexload:sms`. Must equal the API opener's purpose. */
  purpose: string;
  /** Credentials schema per discriminator value. Each must be representable as JSON Schema. */
  schemas: Readonly<Record<string, z.ZodType>>;
  /** Sibling field whose value selects the schema. Default `type`. */
  discriminatorField?: string;
  /** Write-only virtual input field. Default `credentialsInput`. */
  inputField?: string;
  /** Stored sealed token; never readable through Payload. Default `sealedCredentials`. */
  sealedField?: string;
  /** Read-only boolean telling whether credentials are stored. Default `hasCredentials`. */
  flagField?: string;
  /** Admin label of the input. Default `Credentials`. */
  label?: string;
  /** Admin description of the input. */
  description?: string;
  /**
   * Import-map path of the admin component. Default `@nexload-sdk/seal/payload/client#SealedCredentialsField`.
   * A package that wraps this field (and is the one the host installs) re-exports the component from its
   * own client entry and passes that path, because a strict package manager does not let the host
   * resolve `@nexload-sdk/seal` when it is only a transitive dependency.
   */
  clientComponent?: string;
  /** Builds the error thrown for a refused input. Default: Payload `APIError` with status 400. */
  rejectInput?: (rejection: CredentialsInputRejection) => Error;
};
```

**Exported from:** `@nexload-sdk/seal/payload`

Public type exported by @nexload-sdk/seal.

[Source](https://github.com/gecut/nexload-sdk/blob/main/packages/seal/src/payload/sealed-credentials-field.ts#L22)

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

**Exported from:** `@nexload-sdk/seal/payload/client`

Public type exported by @nexload-sdk/seal.

[Source](https://github.com/gecut/nexload-sdk/blob/main/packages/seal/src/payload/client/sealed-credentials-field.tsx#L21)

### `Sealer`

```ts
type Sealer = {
  readonly purpose: string;
  /** RFC 7638 thumbprint of the public key; the `kid` of every token this sealer makes. */
  keyId(): Promise<string>;
  /** Seals any JSON value into a JWE compact string. */
  seal(value: unknown): Promise<string>;
  /** Header-only check that `token` was sealed by this key for this purpose. Cannot tell whether it opens. */
  isSealed(token: unknown): Promise<boolean>;
};
```

**Exported from:** `@nexload-sdk/seal`

Public type exported by @nexload-sdk/seal.

[Source](https://github.com/gecut/nexload-sdk/blob/main/packages/seal/src/seal/sealer.ts#L15)

### `SealerOptions`

```ts
type SealerOptions = {
  /** SPKI PEM of the project's X25519 public key. Literal `\n` sequences are read as newlines. */
  publicKey: string;
  /** Binds every token to one consumer, for example `nexload:sms`. */
  purpose: string;
};
```

**Exported from:** `@nexload-sdk/seal`

Public type exported by @nexload-sdk/seal.

[Source](https://github.com/gecut/nexload-sdk/blob/main/packages/seal/src/seal/sealer.ts#L8)

## Entrypoints and Runtime Constraints

* **Module format:** ESM only (`"type": "module"`), Node `^22.23.5 || ^24.22.3 || >=26.13.1`.
* **`@nexload-sdk/seal`:** CMS, browser and API. Never imports `payload`, `zod`, React or `./open`.
* **`@nexload-sdk/seal/open`:** API only. Holds the private keys and the in-memory cache.
* **`@nexload-sdk/seal/payload`:** Payload server (`payload >=3.95.0 <4.0.0`, `zod >=4.6.0 <5.0.0`). Never imports `./open`.
* **`@nexload-sdk/seal/payload/client`:** Payload admin panel only (`@payloadcms/ui >=3.95.0 <4.0.0`, `react ~19.0.9 || ~19.1.10 || ~19.2.9 || ^19.3.1`, `zod`). Needs WebCrypto X25519.
* **Format:** JWE compact, protected header `{ alg: "ECDH-ES", enc: "A256GCM", kid, purpose }`; `kid` is the RFC 7638 thumbprint.

## Error Codes

| Code | Meaning |
| --- | --- |
| `SEAL_INVALID` | Malformed or tampered token, a value JSON cannot hold, or decrypted bytes that are not JSON. |
| `SEAL_KEY_INVALID` | Malformed PEM, not X25519, duplicate key, or pinned `kid` mismatch. |
| `SEAL_KEY_UNKNOWN` | No configured key has the token's `kid`. |
| `SEAL_PURPOSE_MISMATCH` | The token was sealed for another purpose. |

Messages are fixed texts; no message, `cause` or data holds plaintext. `isSealError(error)` and `instanceof SealError` work across entry points. `instanceof` a subclass of your own holds only for errors of that subclass.
