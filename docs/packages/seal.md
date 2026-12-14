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
- No error message, `cause` or data contains plaintext. JSON parse failures carry no `cause`.
- The input field's `beforeChange` hook is the only writer of the sealed and flag fields; the sealed field's `afterRead` hook removes the token from every Payload read. Both live on the fields, so no collection hooks are needed.

## Change checklist

- New consumer: pick a `nexload:<package>` purpose, use `sealedCredentialsField` on CMS and `createOpener` on API with the same purpose.
- New error code: none without a spec change; consumers map the four codes.
- Peer floor: `zod >=4.2.0` (admin panel uses `z.fromJSONSchema`).

## Verification

```bash
pnpm -C packages/seal build
pnpm -C packages/seal lint
pnpm -C packages/seal test
```
