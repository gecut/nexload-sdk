# Seal API

Source of truth: `packages/seal/README.md` and `packages/seal/src/` (in a consumer project: `node_modules/@nexload-sdk/seal/`). Check the installed version's exports before relying on a name.

## `createSealer(options)` — `@nexload-sdk/seal`

| Option | Required | Meaning |
| --- | --- | --- |
| `publicKey` | yes | SPKI PEM (X25519). Literal `\n` accepted. Bad shape: `SEAL_KEY_INVALID` at once. |
| `purpose` | yes | Non-empty, at most 128 characters. Otherwise `TypeError`. |

Returns `{ purpose, keyId(), seal(value), isSealed(token) }`, all async except `purpose`. Header: `{ alg: "ECDH-ES", enc: "A256GCM", kid, purpose }`.

## `createOpener(options)` — `@nexload-sdk/seal/open`

| Option | Required | Default | Meaning |
| --- | --- | --- | --- |
| `privateKeys` | yes | none | PKCS#8 PEM strings or `{ pem, kid }`. Non-empty; duplicates refused. |
| `purpose` | yes | none | Must equal the sealer's. |
| `cacheTtlMs` | no | 300000 | In-memory cache per token; `0` disables. An entry leaves memory at its end, also without another call. |

Returns `{ purpose, keyIds(), open(token) }`. Order of checks in `open`: header shape, purpose, key by `kid`, decrypt, JSON.

## `sealedCredentialsField(options)` — `@nexload-sdk/seal/payload`

| Option | Default |
| --- | --- |
| `publicKey`, `purpose`, `schemas` | required |
| `discriminatorField` | `type` |
| `inputField` | `credentialsInput` |
| `sealedField` | `sealedCredentials` |
| `flagField` | `hasCredentials` |
| `label` | `Credentials` |
| `description` | write-only hint |
| `clientComponent` | `@nexload-sdk/seal/payload/client#SealedCredentialsField`; wrappers pass their own re-export |
| `rejectInput` | Payload `APIError`, status 400, data `{ reason, discriminator, issues? }` |

Returns `{ fields, willHoldCredentials }`. The hooks sit on the fields; add none to the collection for them. `versions.drafts` is not supported: every write in such a collection or global throws an `APIError` with status 500.

`willHoldCredentials({ data, operation, originalDoc })`: whether the document has credentials once this write is stored. For the collection's `beforeChange` hook. `false` for a new document or a copy without input, and for a changed discriminator without input. Type `CredentialsChange`.

Rejection reasons: `unknown-discriminator`, `malformed-seal`, `schema`.

## `SealedCredentialsField` — `@nexload-sdk/seal/payload/client`

Admin component, referenced by path. Props come from the field: `publicKey`, `purpose`, `schemas` (JSON Schema), `discriminatorField`, `flagField`. Needs WebCrypto X25519 in the browser.
