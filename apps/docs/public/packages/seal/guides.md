# Production Guides & Recipes

Keys, sealing and opening, key rotation, the Payload sealed-credentials field and reading tokens server-side.

**Topic:** guides
**Package:** `@nexload-sdk/seal` v0.2.0
**Canonical page:** https://gecut.github.io/nexload-sdk/packages/seal/guides/
## Keys and environment

Generate once per project:

```bash
openssl genpkey -algorithm X25519 -out seal-private.pem
```

```bash
openssl pkey -in seal-private.pem -pubout -out seal-public.pem
```

The package reads no env itself. Convention:

| Variable | Given to | Value |
| --- | --- | --- |
| `NEXLOAD_SEAL_PUBLIC_KEY` | CMS | SPKI PEM of the public key |
| `NEXLOAD_SEAL_PRIVATE_KEY` | API only | PKCS#8 PEM of the private key |

A PEM written on one line with literal `\n` sequences is accepted. Never give the private key to CMS, and never use one key pair across projects.

## Seal in CMS or the browser

```ts
import { createSealer } from "@nexload-sdk/seal";

const sealer = createSealer({ publicKey: process.env.NEXLOAD_SEAL_PUBLIC_KEY!, purpose: "nexload:sms" });

const token = await sealer.seal({ apiKey: "…" }); // JWE compact string
await sealer.isSealed(token); // true: header-only check of alg, enc, kid and purpose
await sealer.keyId(); // RFC 7638 thumbprint of the public key
```

`createSealer` is synchronous and checks the purpose (`TypeError`) and the PEM shape (`SEAL_KEY_INVALID`). The key is imported on first use; a key that does not import, or is not X25519, makes every call reject with `SEAL_KEY_INVALID`. `seal` rejects values `JSON.stringify` cannot represent (`undefined`, functions, `BigInt`, cycles) with `SEAL_INVALID`. `isSealed` cannot tell whether a token opens; only the opener can.

## Open in the API

```ts
import { createOpener } from "@nexload-sdk/seal/open";
import * as z from "zod";

const opener = createOpener({
  privateKeys: [process.env.NEXLOAD_SEAL_PRIVATE_KEY!],
  purpose: "nexload:sms",
  cacheTtlMs: 5 * 60_000, // default; 0 disables the cache
});

const credentials = z.object({ apiKey: z.string() }).parse(await opener.open(token));
```

`open` checks the header, refuses another purpose before decrypting (`SEAL_PURPOSE_MISMATCH`), picks the key by `kid` (`SEAL_KEY_UNKNOWN` when none matches) and decrypts (`SEAL_INVALID` when the token was tampered with). The header is authenticated: changing `purpose` or `kid` makes decryption fail.

Opened values are cached in memory per token, at most 256 of them (oldest evicted first). A re-sealed value is a new token, so new credentials are never served from a stale entry. Each entry leaves memory `cacheTtlMs` after it was opened, also when nobody calls `open` again; the timer for that does not keep the process alive. Each call returns a fresh value.

## Key rotation

1. Generate a new pair. Give API both private keys, new first: `privateKeys: [newKey, oldKey]`.
2. Give CMS the new public key. New values are sealed with it.
3. Re-enter (re-seal) every stored value.
4. Count the stored tokens by `readSealHeader(token).kid` (read each token through the database adapter) and remove the old private key only when none carries its id.

To pin a key to the id you expect, pass `{ pem, kid }` instead of a string; a mismatch is `SEAL_KEY_INVALID`. `await opener.keyIds()` lists the configured ids.

## Payload sealed-credentials field

`sealedCredentialsField(options)` returns `{ fields, willHoldCredentials }` for a collection whose documents carry credentials, with a schema per discriminator value (for example per provider type).

```ts
import type { CollectionConfig } from "payload";
import { sealedCredentialsField } from "@nexload-sdk/seal/payload";
import * as z from "zod";

const credentials = sealedCredentialsField({
  publicKey: process.env.NEXLOAD_SEAL_PUBLIC_KEY!,
  purpose: "nexload:sms",
  schemas: {
    kavenegar: z.object({ apiKey: z.string().min(10), sender: z.string().optional() }),
  },
  discriminatorField: "provider",
});

export const SmsProviders: CollectionConfig = {
  slug: "sms-providers",
  fields: [{ name: "provider", type: "select", required: true, options: ["kavenegar"] }, ...credentials.fields],
};
```

Run `payload generate:importmap` afterwards so the admin panel finds `@nexload-sdk/seal/payload/client#SealedCredentialsField`.

| Option | Default | Meaning |
| --- | --- | --- |
| `publicKey`, `purpose` | required | Sealer key and purpose; also passed to the admin component. |
| `schemas` | required | zod schema per discriminator value. Each must convert to JSON Schema (`z.toJSONSchema`), or the config build throws `TypeError`. |
| `discriminatorField` | `type` | Sibling field that selects the schema. |
| `inputField` | `credentialsInput` | Write-only virtual JSON input. |
| `sealedField` | `sealedCredentials` | Stored token. No Payload read returns it. |
| `flagField` | `hasCredentials` | Read-only boolean. |
| `label`, `description` | `Credentials`, a write-only hint | Admin texts. |
| `rejectInput` | Payload `APIError` (400) | Builds the error for a refused input from `{ reason, discriminator, issues? }`. |

What the field hooks do. They sit on the fields, so spreading `credentials.fields` is the whole wiring:

* The input field's `beforeChange` drops any client-sent sealed value and flag. Without input it keeps the stored token, or clears it when the discriminator changed. A string input must be a token this key and purpose made (`isSealed`); an object input (Local API) is validated with the selected schema and sealed on the server. Issues carry paths and codes only, never values.
* The sealed field's `afterRead` removes the token from every read, whatever `overrideAccess` says. Read the token on the server through the database adapter, for example `req.payload.db.findOne(...)`, and send it to the API.
* The admin component rebuilds the schema in the browser (`z.fromJSONSchema`), shows one input per property, seals in the browser and submits only the token.

Put the fields at the document's top level, with the input field before the sealed and flag fields (the returned order). Do not add the hooks to the collection. The input and flag show only when the discriminator value has a schema.

Drafts are not supported. In a collection or global with `versions.drafts`, every write fails with a 500 that names it, also a write without credentials. `versions` without drafts works. Publish or copy the pending drafts before you turn drafts off: their changes are only in the versions table. When you restore a version, the document keeps its current credentials, or loses them when the version has another discriminator value.

`willHoldCredentials({ data, operation, originalDoc })` says whether the document has credentials once a write is stored, by the same rules as the field: an input replaces them, a changed discriminator clears them, a new document or a copy starts without any. Call it from the collection's `beforeChange` hook to refuse a state that needs credentials:

```ts
hooks: {
  beforeChange: [
    ({ data, operation, originalDoc }) => {
      const isActive = data.isActive ?? originalDoc?.isActive;

      if (isActive && !credentials.willHoldCredentials({ data, operation, originalDoc })) {
        throw new APIError("Enter the credentials before you activate this provider.", 422, undefined, true);
      }

      return data;
    },
  ],
},
```

It does not check the input: the field refuses the write when that is not valid. A copy matters here. Payload passes the source as `originalDoc` when a document is duplicated, so `originalDoc.hasCredentials` is true although the copy holds none.

## Reading the token server-side

Every Payload read strips the sealed field, also with `overrideAccess`. Read it through the database adapter and pass it to the API:

```ts
const doc = await req.payload.db.findOne({ collection: "sms-providers", where: { id: { equals: id } }, req });
const token = (doc as { sealedCredentials?: string | null } | null)?.sealedCredentials ?? null;
```
