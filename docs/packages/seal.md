# @nexload-sdk/seal

Shared sealing for credentials CMS must store but never read. Source of truth: `packages/seal/src/`. Usage and options: [`packages/seal/README.md`](../../packages/seal/README.md). Design: [`docs/superpowers/specs/2026-12-14-seal-design.md`](../superpowers/specs/2026-12-14-seal-design.md).

## Problem and ownership

| Owns | Does not own |
| --- | --- |
| JWE compact sealing and opening (`ECDH-ES` + `A256GCM`, X25519) via `jose`. | Key storage, KMS or HSM. The host keeps the private key in API env. |
| `kid` (RFC 7638 thumbprint), `purpose` binding, rotation across several private keys. | Credential schemas. Consumers pass zod schemas and validate opened values. |
| The Payload sealed-credentials field (fields with their hooks, admin component). | Reading the token server-side. Consumers read it through `req.payload.db`. |

## Boundaries

```text
admin browser --seal(publicKey)--> CMS (stores token only) --token--> API --open(privateKeys)--> plaintext
```

- Entry points: `.` (sealer, `readSealHeader`, errors), `./open` (opener, cache), `./payload` (field with its hooks), `./payload/client` (admin component).
- `.` and `./payload*` never import `./open` (asserted by `test/unit/entry-isolation.test.mjs`). `.` and `./open` never import `payload`, `zod` or React.
- No logging and no env reads: errors propagate to the consumer's boundary.

## Invariants

- The protected header (`alg`, `enc`, `kid`, `purpose`) is authenticated; changing it fails decryption.
- `open` rejects another purpose before decrypting.
- An opened value leaves the cache `cacheTtlMs` after it was opened, by one unreferenced timer, also when nobody calls again.
- No error message, `cause` or data contains plaintext. JSON parse failures carry no `cause`.
- The input field's `beforeChange` hook is the only writer of the sealed and flag fields. It and `willHoldCredentials` share one rule (`effectOf`), so a consumer that guards a write cannot disagree with the field. A duplicate starts without credentials, although Payload passes its source as `originalDoc`.
- `versions.drafts` is refused on every write, in the same hook. When a draft is published, the hooks see neither its token nor its input, and the document would keep credentials of before, perhaps of another type. A field cannot see its collection when the config is built, so the refusal comes with the first write.
- The sealed field's `afterRead` hook removes the token from every Payload read. Both hooks live on the fields, so no collection hooks are needed.

## Change checklist

- New consumer: pick a `nexload:<package>` purpose, use `sealedCredentialsField` on CMS and `createOpener` on API with the same purpose.
- New error code: none without a spec change; consumers map the four codes.
- Import Zod as `import * as z from "zod"`: it halves the admin entry. `test/unit/entry-isolation.test.mjs` holds the size.
- Peer floor: `zod >=4.6.0`. The full ranges are in the README.

## Verification

```bash
pnpm exec turbo run build lint test --filter=@nexload-sdk/seal
```
