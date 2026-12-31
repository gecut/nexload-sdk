---
"@nexload-sdk/payment": minor
---

Add adapters for Zibal and SnappPay.

```ts
// CMS
import { snapppayDescriptor, zibalDescriptor } from "@nexload-sdk/payment";

paymentPlugin({ /* ... */ methodTypes: [zibalDescriptor, snapppayDescriptor] });

// API
import { snapppayAdapter, zibalAdapter } from "@nexload-sdk/payment/server/adapters";

createPaymentServer({ /* ... */ adapters: [zibalAdapter, snapppayAdapter()], adapterTimeoutMs: 30_000 });
```

- **`zibal`** has request, verify and inquiry. It has no provider refund: record a manual one. The test merchant `zibal` works in `sandbox` mode only.
- **`snapppay`** has eligibility, request, verify with settle, full and partial refund. It needs invoice `items` and `customer: { mobile }` in `listMethods` and `start`. A positive `adjustmentPercent` is refused, because SnappPay forbids a fee for its own method.
- Both were tested against simulated providers, not against the live services. Make a test payment with your own account before you open the shop.

For your own adapters and checkout:

- `listMethods` gives `eligibility: { title?, description?, reason? }` for a method whose provider said something. Show the texts as text, not as HTML.
- `eligibility` of an adapter can return `title` and `description`.
- `forbidsSurcharge: true` on a descriptor makes CMS refuse a positive `adjustmentPercent` for that type.

If you have an adapter of your own with the type `zibal` or `snapppay`, keep it out of the same list: one type twice throws.
