# seal — Optimization

Production choices for @nexload-sdk/seal.

**Topic:** optimization
**Package:** `@nexload-sdk/seal` v0.1.0
**Canonical page:** https://gecut.github.io/nexload-sdk/packages/seal/optimization/
## Opener cache

`createOpener` keeps opened values in API memory per token for `cacheTtlMs` (default 5 minutes), so a hot path does not run X25519 and AES-GCM on every call. A re-sealed value is a new token, so new credentials are never served from a stale entry. Each entry leaves memory when its time is over, also when nobody calls `open` again. Set `cacheTtlMs: 0` when plaintext must not stay in memory.

## Create factories once

Create one sealer and one opener per purpose at module load. Key import runs once, on first use, and is memoized; creating a factory per request repeats it.

## Rotation without downtime

Put the new private key first and keep the old one in `privateKeys` until every stored value is re-sealed. Removing it early turns every old token into `SEAL_KEY_UNKNOWN`.

## Browser support

The admin panel seals in the browser with WebCrypto X25519 (Chrome 133+, Firefox 130+, Safari 17+). An older browser shows a sealing error and saves nothing; the Local API path seals on the server instead.

## Size of the admin entry

The browser entry is about 52 kB (minified and gzipped, without React and `@payloadcms/ui`), most of it Zod and `jose`. Import Zod in your own admin code as `import * as z from "zod"`: then a bundler leaves out the parts that nobody uses. `import { z }` keeps all of them.

## Sources

[Package guidance](https://github.com/gecut/nexload-sdk/blob/main/packages/seal/README.md) · [Integration guide](https://github.com/gecut/nexload-sdk/blob/main/docs/packages/seal.md) · [Matching skill](https://github.com/gecut/nexload-sdk/blob/main/skills/seal/SKILL.md).
