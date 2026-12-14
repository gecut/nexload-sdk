---
"@nexload-sdk/payment": minor
---

Seal provider credentials with `@nexload-sdk/seal` (breaking).

- `paymentPlugin({ sealPublicKey })` is now an SPKI PEM string instead of `{ keyId, publicKey }`. A value that is not one throws `TypeError`.
- `createPaymentServer({ sealPrivateKeys })` now takes PKCS#8 PEM strings (or `{ pem, kid }`), type `PrivateKeyInput`.
- Credentials are sealed as JWE under the purpose `nexload:payment`, exported as `PAYMENT_SEAL_PURPOSE`. Values sealed with the old `v1.` format do not open; admins re-enter credentials.
- The methods collection uses `sealedCredentialsField`. The admin component is `SealedCredentialsField` (re-exported from `@nexload-sdk/seal/payload/client`) and replaces `CredentialsField`.
- A seal failure while opening credentials is `SEAL_KEY_UNKNOWN` (no key matches) or `SEAL_INVALID` (anything else).
- Removed: `generateSealKeyPair`, `sealCredentials`, `SealKeyPair`, `openCredentials`, `SealPrivateKey`, the `nexload-payment-keygen` binary and the `@noble/*` dependencies. Generate keys with `openssl`, see `@nexload-sdk/seal`.
- The environment convention is now `NEXLOAD_SEAL_PUBLIC_KEY` (CMS) and `NEXLOAD_SEAL_PRIVATE_KEY` (API), shared with other nexload packages.
