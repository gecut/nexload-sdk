# @nexload-sdk/seal

## 0.1.0

### Minor Changes

- 59c22ef: Add `@nexload-sdk/seal`: seal JSON values to a project public key so only the private-key holder can open them. JWE compact (`ECDH-ES` + `A256GCM`, X25519) via `jose`, with a `purpose` per consumer, RFC 7638 key ids and rotation across several private keys. Entry points: `createSealer` (`.`), `createOpener` with an in-memory cache (`./open`, API only), `sealedCredentialsField` (`./payload`) and the `SealedCredentialsField` admin component (`./payload/client`).

  Requires Node `>=20.9.0`; browsers that seal need WebCrypto X25519. The Payload entries need `zod >=4.2.0 <5.0.0`.
