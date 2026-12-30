---
name: seal
description: "Use when credentials or secrets must be stored by Payload CMS but read only by an API service with @nexload-sdk/seal: createSealer, createOpener, purpose, X25519 keys from openssl, key rotation, SEAL_* errors, or sealedCredentialsField and its admin component. Not for payment-specific setup (payment-cms, payment-api)."
metadata:
  package: "@nexload-sdk/seal"
  audience: consumer
---

# Seal

## Purpose

Keep a secret unreadable by CMS, its database and backups: CMS (and the admin browser) seal with the project public key; only the API, which holds the private key, opens.

## Source of truth

Outside the nexload-sdk repository the `packages/` paths in this skill do not exist. Read the installed package instead: `node_modules/@nexload-sdk/seal/README.md` for behavior and `node_modules/@nexload-sdk/seal/dist/**/*.d.ts` for the exported API. Inside nexload-sdk, `packages/seal/src` is authoritative.

## Decision flow

```
1. Keys      openssl genpkey -algorithm X25519 -out seal-private.pem
             openssl pkey -in seal-private.pem -pubout -out seal-public.pem
             NEXLOAD_SEAL_PUBLIC_KEY → CMS. NEXLOAD_SEAL_PRIVATE_KEY → API only. One pair per project.
2. Purpose   One per consumer: "nexload:<package>". Same string on sealer and opener.
3. CMS       Payload collection → sealedCredentialsField from "@nexload-sdk/seal/payload".
             Plain code → createSealer from "@nexload-sdk/seal".
4. Import map  Run payload generate:importmap after adding the field.
5. Read      Server side, read the token through req.payload.db (every Payload read strips it).
6. API       createOpener from "@nexload-sdk/seal/open"; parse open() result with zod.
7. Rotate    privateKeys: [newKey, oldKey]; CMS gets the new public key; re-seal; drop oldKey.
```

```ts
import { createSealer } from "@nexload-sdk/seal";
import { createOpener } from "@nexload-sdk/seal/open";
import { sealedCredentialsField } from "@nexload-sdk/seal/payload";
```

## Rules that fix the usual mistakes

| Mistake | Do this instead |
| --- | --- |
| Private key in CMS env or a client bundle | CMS and browser get only the public key. Import `./open` only in API code. |
| One key pair for several projects | Generate a pair per project. |
| Same purpose for two packages | `nexload:payment`, `nexload:sms`: a token opens only for its own purpose. |
| Trusting `isSealed` as proof the token opens | It checks the header only. Only `open` proves it. |
| Using `open()` output directly | Parse it with the consumer's zod schema. |
| Reading `sealedCredentials` with `payload.find` | Every Payload read strips it. Use `req.payload.db`. |
| Logging or echoing a token, PEM or opened value | Never. Map `SealError.code` to your own error and log the code. |
| Nesting the field in a group | Keep the fields at the document's top level. |
| The field in a collection or global with `versions.drafts` | Turn drafts off: every write is refused with a 500. First publish or copy the pending drafts, with drafts still on and the old package version, since their changes are only in the versions table. `versions` without drafts works. |
| A schema with `z.date()` or a transform | Use JSON-Schema-representable schemas; the config build throws otherwise. |
| Trusting `originalDoc.hasCredentials` in a hook | Payload passes the source as `originalDoc` when a document is duplicated, and the copy holds no credentials. Call `credentials.willHoldCredentials({ data, operation, originalDoc })` in the collection's `beforeChange`. |
| Letting a document without credentials replace the working one | Refuse the activation with `willHoldCredentials` before other documents are switched off. |
| Removing the old private key right after rotating | Keep it until every stored value is re-sealed. |

## Errors

`SEAL_INVALID` (malformed, tampered, not JSON), `SEAL_KEY_INVALID` (bad PEM, not X25519, duplicate, pinned `kid` mismatch), `SEAL_KEY_UNKNOWN` (no key for the token's `kid`), `SEAL_PURPOSE_MISMATCH`. Use `isSealError(error)` or `instanceof SealError`.

## Reference routing

- [API reference](references/api.md): every option, default, hook behavior and error.

## Verification

Seal a value with `createSealer`, open it with `createOpener` using the same purpose, and confirm the round trip. Then open it with another purpose and confirm `SEAL_PURPOSE_MISMATCH`. For the field, save a document with credentials in the admin panel and confirm the REST response holds `hasCredentials: true` and no `sealedCredentials`.
