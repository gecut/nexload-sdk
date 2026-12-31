---
"@nexload-sdk/payment": minor
---

Add a "Test connection" button for the credentials of a payment method. It works before the first save, for each type whose adapter can test: `zibal`, `snapppay`, and your own with `testConnection`. It is off until you turn it on.

```ts
// CMS: the address of the route on your API.
paymentPlugin({ /* ... */ connectionTest: { url: "http://api:3000/payment/connection-test" } });

// API: the token that CMS has.
const payment = createPaymentServer({ /* ... */ serviceToken: process.env.PAYMENT_SERVICE_TOKEN! });

// POST /payment/connection-test
return payment.handleConnectionTest(request);
```

Run `payload generate:importmap` after it. No database migration is needed.

- The result is `ok`, `failed` (the credentials cannot work) or `unknown` (nobody can say, for example because the provider did not answer).
- CMS still never talks to a provider. This is its only outbound request, it goes to your own API, and only with this option.
- The test of `zibal` leaves one unpaid session of 10,000 IRR with the order id `connection-test` in the Zibal panel, because Zibal has no call that only checks a merchant.
- An adapter gets it with `capabilities: { testConnection: true }` and a `testConnection(ctx)` method. `payment.testConnection(input)` runs it on API without the route.
