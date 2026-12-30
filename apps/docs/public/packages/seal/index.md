# Overview & Quick Start

Seal JSON values to a project public key so only the API opens them; JWE with purpose binding, key rotation and a Payload sealed-credentials field.

**Topic:** overview
**Package:** `@nexload-sdk/seal` v0.1.0
**Canonical page:** https://gecut.github.io/nexload-sdk/packages/seal/
**Package:** `@nexload-sdk/seal`

**Workspace version:** `0.1.0`

Seal JSON values to a project public key (JWE, X25519) so only the private-key holder can open them, with a Payload sealed-credentials field.

[npm](https://www.npmjs.com/package/@nexload-sdk/seal) · [Source](https://github.com/gecut/nexload-sdk/tree/main/packages/seal)

`@nexload-sdk/seal` keeps secrets that CMS must store but never read. The admin browser and CMS seal with the project **public** key; only the API, which holds the **private** key, opens. The format is standard JWE compact (`ECDH-ES` + `A256GCM`, X25519) via `jose`. A `purpose` per consumer stops a value sealed for one package from opening in another.

## Entries

| Entry | Runtime | Purpose |
| --- | --- | --- |
| `@nexload-sdk/seal` | CMS, browser, API | `createSealer`, `SealError`, `isSealError` |
| `@nexload-sdk/seal/open` | API only | `createOpener` (with cache and rotation) |
| `@nexload-sdk/seal/payload` | Payload server | `sealedCredentialsField` |
| `@nexload-sdk/seal/payload/client` | Payload admin panel only | `SealedCredentialsField` |

## Installation

```bash
pnpm add @nexload-sdk/seal
```

ESM only, Node `^22.23.5 || ^24.22.3 || >=26.13.1`. Browsers that seal need WebCrypto X25519 (Chrome 133+, Firefox 130+, Safari 17+).

## Quick Start

### 1. Keys

```bash
openssl genpkey -algorithm X25519 -out seal-private.pem
```

```bash
openssl pkey -in seal-private.pem -pubout -out seal-public.pem
```

Give CMS `NEXLOAD_SEAL_PUBLIC_KEY` (the public PEM). Give only API `NEXLOAD_SEAL_PRIVATE_KEY`. One pair per project.

### 2. Seal

```ts
import { createSealer } from "@nexload-sdk/seal";

const sealer = createSealer({ publicKey: process.env.NEXLOAD_SEAL_PUBLIC_KEY!, purpose: "nexload:sms" });
const token = await sealer.seal({ apiKey: "…" });
```

### 3. Open

```ts
import { createOpener } from "@nexload-sdk/seal/open";

const opener = createOpener({ privateKeys: [process.env.NEXLOAD_SEAL_PRIVATE_KEY!], purpose: "nexload:sms" });
const value = await opener.open(token); // parse with your zod schema
```

## What it does not do

* **No key management:** no KMS, HSM or keygen CLI; `openssl` makes the keys.
* **No schemas:** it seals any JSON value; consumers validate.
* **No CMS decryption:** there is no mode where CMS can read a sealed value.
* **No logging and no env reads.**

## Next steps

[Production Guides & Recipes](./guides/)

[API Reference & Compatibility](./api/)

[Optimization](./optimization/)

[Agent usage](./agents/)
