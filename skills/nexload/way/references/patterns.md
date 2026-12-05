# Patterns (ts-pattern)

### PM-01 · Branch on a union only with match().exhaustive()

Any branch on a closed value (discriminated union, string union, status, Payload `blockType`, `kind`, result `ok`) uses `match(value).with(...).exhaustive()`. No `switch`, no `if/else` chain on one value, no nested ternary. A new member then fails compilation at every branch.

```ts
// bad: a later "refunded" silently returns undefined
switch (payment.status) { case "paid": return "Paid"; case "failed": return "Failed"; }
// good
const label = match(payment.status)
  .with("paid", () => "Paid")
  .with("failed", () => "Failed")
  .with("refunded", () => "Refunded")
  .exhaustive();
```

### PM-02 · .exhaustive() by default; .otherwise() only for open input

Use `.otherwise()` only for open input (free strings, third-party events) or a deliberate rejection (PM-04), with a comment saying why. Never to silence a closed union.

```ts
// bad: closed union, hides new statuses
match(order.status).with("paid", ship).otherwise(() => null);
// good: open input; unknown provider events are ignored on purpose
match(webhook.type).with("payment.succeeded", () => markPaid(webhook)).otherwise(() => undefined);
```

### PM-03 · Do not use match for a simple boolean condition

A single `if`, guard or early return stays an `if`.

```ts
// bad
match(isAdmin).with(true, () => renderPanel()).with(false, () => null).exhaustive();
// good
if (!isAdmin) return null;
```

### PM-04 · State transition tables use match on a tuple (recommended)

Write transitions as `match([state, event])` so the table reads in one place. Reject illegal moves with a throwing `.otherwise()`.

```ts
export const nextOrderStatus = (from: OrderStatus, event: OrderEvent) =>
  match([from, event.type])
    .returnType<OrderStatus>()
    .with(["pending", "pay"], () => "paid")
    .with([P.union("pending", "paid"), "cancel"], () => "cancelled")
    .otherwise(() => { throw new InvalidTransitionError(from, event.type); }); // rejects, not a default
```

### PM-05 · Render by status with match, not && chains (recommended)

Each state renders exactly one output; a forgotten state fails compilation.

```tsx
// bad
{s.status === "loading" && <OrdersSkeleton />}
// good
return match(s)
  .with({ status: "loading" }, () => <OrdersSkeleton />)
  .with({ status: "error" }, ({ message }) => <ErrorNotice message={message} />)
  .with({ status: "success" }, ({ items }) => <OrderTable rows={items} />)
  .exhaustive();
```

### PM-06 · Consume result unions with match (recommended)

Every declared error code gets an explicit branch.

```ts
// bad: if (!result.ok) return showGenericError(); // PRICE_CHANGED lost
// good
match(result)
  .with({ ok: true }, ({ value }) => goToPayment(value))
  .with({ ok: false, code: "OUT_OF_STOCK" }, () => showStock())
  .with({ ok: false, code: "PRICE_CHANGED" }, ({ newTotal }) => confirmPrice(newTotal))
  .exhaustive();
```

### PM-07 · ts-pattern does not replace Zod

Parse untrusted input with Zod first; use `isMatching` and `match` only on the parsed type.

```ts
// bad: isMatching({ type: "order.paid", id: P.string }, await req.json())
// good
const event = webhookSchema.parse(await req.json());
```

### PM-08 · Use P.union and P.select instead of repeated handlers (recommended)

Merge cases with identical behavior and take values with `P.select()`. Keep handlers short; move longer logic into a named function.

```ts
// bad: two .with calls that both run retryPayment(p.id)
// good
.with({ status: P.union("failed", "expired"), id: P.select() }, (id) => retryPayment(id))
```
