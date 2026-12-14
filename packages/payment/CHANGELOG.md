# @nexload-sdk/payment

## 0.1.0

### Minor Changes

- f4199a5: Add `@nexload-sdk/payment`, the payment engine: core contracts and pricing, a Payload plugin (invoices, attempts, verifications, refunds, tasks, events, card-to-card review), an API server with a reconcile and task worker (`server.worker().start()`), sealed provider credentials, an adapter contract suite (`./testing`) and a deterministic `mock` adapter.

  Provider credentials are sealed with `@nexload-sdk/seal` as JWE under the purpose `nexload:payment` (`PAYMENT_SEAL_PURPOSE`): `paymentPlugin({ sealPublicKey })` takes an SPKI PEM string and `createPaymentServer({ sealPrivateKeys })` takes PKCS#8 PEM strings (or `{ pem, kid }`). The admin panel edits them with `SealedCredentialsField`. Generate keys with `openssl`, see `@nexload-sdk/seal`; the environment convention is `NEXLOAD_SEAL_PUBLIC_KEY` (CMS) and `NEXLOAD_SEAL_PRIVATE_KEY` (API).

  Requires SQL database adapters (MongoDB is not supported) and `zod >=4.2.0 <5.0.0` (the admin panel uses `z.fromJSONSchema`). Real gateway adapters are not included yet.

### Patch Changes

- Updated dependencies [59c22ef]
  - @nexload-sdk/seal@0.1.0
