# `@nexload-sdk/seal` — design

Date: 2026-12-14 · Status: approved in conversation · Precedes `@nexload-sdk/sms`
(see `2026-12-14-sms-design.md`)

## Intent

`@nexload-sdk/payment` keeps provider credentials unreadable by CMS and its database: the admin's
browser seals them with a public key, CMS stores the sealed string, and only the API (which holds
the private key) opens it. The code that does this lives inside payment (`src/seal/*`,
`src/server/credentials-cache.ts`, `src/payload/client/credentials-field.tsx`, `helpers.ts`,
`collections/admin-components.ts`, the seal hook in `collections/methods.ts`, the
`nexload-payment-keygen` CLI) and is a hand-rolled X25519 + HKDF + XChaCha20-Poly1305 construction.

`@nexload-sdk/sms` needs the same thing, and more packages will. The goal is one small, shared
package that keeps the same security property while being simpler: a standard format from a
widely used library instead of custom crypto, no custom CLI, fewer env variables.

## Goals

1. Same property as today: only the private-key holder can read sealed values; CMS, its database,
   backups and MCP output see opaque strings.
2. Standard format: JWE compact serialization (RFC 7516) via `jose`, `alg: "ECDH-ES"`,
   `enc: "A256GCM"`, X25519 keys. No hand-written KDF, AEAD wiring or wire format.
3. One key pair per project, shared by every package in that project. A `purpose` per package
   (`nexload:payment`, `nexload:sms`) stops a value sealed for one package from opening in another.
4. Key rotation: the opener accepts several private keys; the token's `kid` picks the key.
5. Capability split: sealing and opening are separate entry points. The CMS bundle never imports
   the opener.
6. Reusable Payload pieces: a sealed-credentials field (server hook + admin component) that payment
   and sms configure with their own purpose and schemas.

## Non-goals

- Key management services, HSMs, envelope encryption with stored data keys.
- Symmetric "CMS can decrypt" mode.
- Backward compatibility with payment's `v1.<kid>.<epk>.<nonce>.<ct>` format. Payment is `0.0.0`
  and unpublished; this design assumes no sealed payment credentials exist in a production database.
  *(Assumption stated in conversation, not yet confirmed by the user. If it is wrong, add a v1
  opener to payment only; the seal package stays v1-free.)*
- A keygen CLI. `openssl` generates the keys.

## Anti-goals

- One key pair shared across projects, or any private key shipped inside an npm package.
- Plaintext in error messages, logs or `cause` chains (payment already avoids V8 `SyntaxError`
  quoting decrypted text; keep that).
- The CMS or browser bundle containing the open path.
- Schema knowledge in the seal package. It seals JSON values; consumers validate with zod.

## Constraints

- Monorepo rules (`AGENTS.md`): ESM, `src/` only, `tools/bundler`, `@nexload-sdk/logger` for any
  logging (load the `logger` skill), never `console.*`.
- Node `>=20.9` (WebCrypto X25519 available). Browser: the admin panel runs `seal` in the browser,
  which needs WebCrypto X25519 (Chrome 133+, Firefox 130+, Safari 17+). Document this.
- Peers like payment's: `payload >=3.85 <4`, `@payloadcms/ui >=3.85 <4`, `react ^19`, `zod >=4.2 <5`,
  all optional except where an entry needs them.

## Approaches considered

1. **Keep the custom `@noble` construction, move it to a shared package and parametrize it.**
   Smallest diff, but keeps custom crypto, a custom format and the CLI.
2. **`jose` JWE (chosen).** Zero-dependency, very widely used, Node and browser, standard format,
   `kid` header for rotation, protected header for `purpose`. Removes custom HKDF, base64url,
   format parsing and `deriveKeyId`.
3. **`libsodium-wrappers` sealed boxes.** Exactly the pattern, stable, but ~200 KB WASM in the admin
   bundle and no header for `kid`/`purpose`.
4. **`@hpke/core` (RFC 9180).** Modern standard, less widely adopted; no compact header format.

## Keys and environment

Generate once per project:

```bash
openssl genpkey -algorithm X25519 -out seal-private.pem
```

```bash
openssl pkey -in seal-private.pem -pubout -out seal-public.pem
```

The package reads no env itself. Convention used in docs and examples:

| Variable | Given to | Value |
| --- | --- | --- |
| `NEXLOAD_SEAL_PUBLIC_KEY` | CMS | SPKI PEM of the public key |
| `NEXLOAD_SEAL_PRIVATE_KEY` | API only | PKCS#8 PEM of the private key |

Key inputs accept a PEM string; a literal `\n` sequence (common in one-line env values) is
normalized to a newline. `kid` is the RFC 7638 JWK thumbprint of the public key, computed by the
package, so there is no separate key-id variable.

## Design pattern

**Scoped factories with a capability split.** Each side receives only the capability it needs, with
key and purpose bound once at construction, so no call site can pass the wrong purpose or key.

```ts
// @nexload-sdk/seal  (CMS and browser)
const sealer = createSealer({ publicKey: env.NEXLOAD_SEAL_PUBLIC_KEY, purpose: "nexload:sms" });
const token = await sealer.seal({ apiKey: "…" });   // JWE compact string
await sealer.isSealed(token);                         // header-only check: alg, enc, kid, purpose

// @nexload-sdk/seal/open  (API only)
const opener = createOpener({
  privateKeys: [env.NEXLOAD_SEAL_PRIVATE_KEY],        // several for rotation
  purpose: "nexload:sms",
  cacheTtlMs: 5 * 60_000,                             // 0 disables the cache
});
const value: unknown = await opener.open(token);      // consumer validates with zod
```

Rules:

- Factories are synchronous and validate their options eagerly where possible (non-empty purpose,
  PEM shape). Key import is async in `jose`; it happens lazily on first use and is memoized.
  A key that fails to import rejects every call with `SEAL_KEY_INVALID`.
- `purpose` is a custom protected-header parameter (and `kid` the standard one). JWE authenticates
  the protected header, so altering either fails decryption. `open` also checks the header purpose
  before decrypting and rejects a mismatch with `SEAL_PURPOSE_MISMATCH`.
- `isSealed(token)` decodes the protected header only (`decodeProtectedHeader`) and checks shape,
  `alg`, `enc`, `kid` and `purpose`. It cannot tell whether the token opens; only the opener can.
  It is async because the `kid` thumbprint is computed with WebCrypto.
- `createOpener` checks each private key against its derived `kid` and rejects duplicates.
  `open` picks the key by the token's `kid`; unknown `kid` → `SEAL_KEY_UNKNOWN`.
- The opener's cache is keyed by the token string (a re-sealed value is a new token, so a stale
  entry is never served for new credentials) and holds plaintext only in memory, pruned on access.
  This replaces payment's `createCredentialsCache`.
- Errors: one `SealError` class with a `code`: `SEAL_INVALID`, `SEAL_KEY_INVALID`,
  `SEAL_KEY_UNKNOWN`, `SEAL_PURPOSE_MISMATCH`. Messages and `cause` never contain plaintext. JSON
  parse failures after decryption throw without `cause`. Consumers map codes to their own errors.
- Values: any JSON-serializable value. `seal` throws `SEAL_INVALID` for values `JSON.stringify`
  cannot represent (`undefined`, functions).

## Entry points

| Entry | Contents | Runs in |
| --- | --- | --- |
| `@nexload-sdk/seal` | `createSealer`, `SealError`, `SealErrorCode`, types | CMS, browser, API |
| `@nexload-sdk/seal/open` | `createOpener` (with cache) | API only |
| `@nexload-sdk/seal/payload` | `sealedCredentialsField(options)` | CMS (Payload config) |
| `@nexload-sdk/seal/payload/client` | `SealedCredentialsField` React component | Payload admin |

A test (or bundle check) asserts that `@nexload-sdk/seal` and `@nexload-sdk/seal/payload*` do not
import `@nexload-sdk/seal/open`.

### `sealedCredentialsField(options)`

Generalizes what payment does in `collections/methods.ts`, `admin-components.ts` and
`client/credentials-field.tsx` + `helpers.ts`.

Options (names are the builder's call; semantics are fixed):

- `publicKey`, `purpose` — used for the sealer and passed to the admin component.
- `schemas: Record<string, z.ZodObject>` — credential schema per discriminator value (payment: per
  method type; sms: per provider type).
- `discriminatorField` — sibling field whose value selects the schema (payment: `type`).
- Field names for the write-only input and the stored sealed value.

Returns the Payload field configs plus the hooks the collection must register:

- `beforeChange`: drop any client-sent sealed value; if the discriminator changed, clear the sealed
  value; accept the input as either a string (sealed in the browser — must pass `isSealed`) or an
  object (Local API — validated with the selected schema, then sealed on the server); write the
  sealed value and drop the input.
- `afterRead`: strip the sealed value from API responses, as payment's `stripSealedCredentials`
  does, exposing only a `hasCredentials`-style boolean.
- Admin component: receives JSON Schemas (`z.toJSONSchema`) per discriminator value plus public
  key and purpose as client props, rebuilds the zod schema in the browser (`z.fromJSONSchema`),
  validates input, seals in the browser, and submits only the token.

## Consumer migration (payment, done after the package is built)

- Delete `src/seal/*`, `src/server/credentials-cache.ts`, `src/cli/keygen.ts`, the
  `nexload-payment-keygen` bin and the `@noble/*` dependencies.
- Root exports `generateSealKeyPair`, `sealCredentials`, `SealKeyPair` are removed (breaking; the
  package is `0.0.0`).
- `paymentPlugin({ sealPublicKey: { keyId, publicKey } })` becomes `sealPublicKey: string` (PEM);
  API side takes `sealPrivateKeys: string[]`. Purpose `nexload:payment`.
- Methods collection uses `sealedCredentialsField`; the API worker and callback use `createOpener`.
- `PaymentError` codes `SEAL_INVALID` / `SEAL_KEY_UNKNOWN` stay in payment's public error set and
  are mapped from `SealError`.
- Env convention moves from `PAYMENT_SEAL_*` (3 vars) to `NEXLOAD_SEAL_*` (2 vars). README, docs
  guide, docs site pages and payment skills updated.

## Testing

`node:test`, like payment:

- round trip for objects, arrays, strings, numbers, Persian text;
- wrong purpose, tampered header, tampered ciphertext, truncated token → correct `SealError` code;
- rotation: token sealed with old key opens when both keys are configured; unknown `kid` fails;
- private key not matching its expected `kid`, duplicate keys, malformed PEM, `\n`-escaped PEM;
- cache: hit within TTL, miss after TTL, `cacheTtlMs: 0`;
- no plaintext in any error message or `cause`;
- `isSealed` accepts own tokens, rejects other purpose/kid and garbage;
- Payload field hooks: string input, object input, discriminator change, `afterRead` stripping;
- entry isolation: sealer/payload entries do not import the opener.

## Documentation and skill

- `packages/seal/README.md` in the repo's package README style (see payment's).
- `docs/packages/` guide if that folder holds per-package guides.
- `apps/docs` site pages for the package, following how `@nexload-sdk/payment` pages were added
  (commit `7e528a9`).
- A skill under `skills/` for the package, following the existing skills' structure and passing
  `skills:check` (see commit `d97e77a` for its limits).
- A changeset.

## Left to the builder

Exact option and field names, file layout inside `src/`, cache pruning details, whether the admin
component reuses payment's helper code verbatim or is rewritten, test file organization.
