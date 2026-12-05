# React

Component file contract: RE-07 in [ladder.md](ladder.md). Status rendering: PM-05 in [patterns.md](patterns.md).

### RE-01 · Pure render; memo only for performance

Render and hooks never mutate non-local values or run external work (tracking, fetching, storage). Add `useMemo` or `useCallback` only with profiling evidence; correctness never depends on them.

```tsx
// bad
items.sort(byPrice); // mutates parent data during render
analytics.track("cart-view");
// good
const sorted = [...items].sort(byPrice);
```

### RE-02 · Do each job where its cause lives

Derive values in render, run user commands in event handlers, and use effects only to sync with an external system. Reset state on identity change with `key`.

```tsx
// bad
useEffect(() => setActive(items.filter((i) => i.active)), [items]);
useEffect(() => { if (clicked) submitOrder(cartId); }, [clicked]);
// good
const active = items.filter((i) => i.active);
const onPay = () => submitOrder(cartId);
<ProfileForm key={user.id} user={user} />
```

### RE-03 · Minimal state, one owner, one status

Keep only minimal canonical facts in state; derive labels and booleans. Shared values have one owner in the nearest common parent. Model flows with transitions as one union on `status`, not several booleans.

```ts
// bad: saving and error can both be true
const [isSaving, setIsSaving] = useState(false);
const [error, setError] = useState<string | null>(null);
// good
type Save = { status: "idle" | "saving" | "saved" } | { status: "error"; message: string };
const [save, setSave] = useState<Save>({ status: "idle" });
```

### RE-04 · Complete effects and no unowned promises

List every reactive dependency, clean up every subscription, timer and imperative setup, and abort or ignore stale async results. Setup must survive development remounts. Never drop a promise in a handler; catch it and render the error state.

```tsx
// bad: no cleanup, query missing from deps
useEffect(() => { setInterval(() => poll(query), 5000); }, []);
// good
useEffect(() => {
  const ctrl = new AbortController();
  search(query, { signal: ctrl.signal }).then(setResults, (e: unknown) => {
    if (!ctrl.signal.aborted) setError(e);
  });
  return () => ctrl.abort();
}, [query]);
```

### RE-05 · A small and safe client boundary

Put `"use client"` on the smallest interactive leaf. Pass only serializable props from server to client: no callbacks, no secrets. Export client components only from a separate subpath, never the server-safe root.

Payload Admin: custom components are Server Components by default. Add `"use client"` only for state, effects, handlers, browser APIs or client-only Payload hooks. Keep `readOnly`, path and validation semantics; reference the component by path without importing it into the root.

```ts
// bad
clientProps: { generate: slugify, apiKey: process.env.SLUG_API_KEY }
// good: the server resolves the generator from its key
clientProps: { generatorKey: "product-slug" }
```

### RE-06 · Every capability state with an actionable message

Implement each state the component meets: async data (loading, error, empty), mutation (pending, error, success, disabled), form, access, and confirmation of destructive actions. Messages say what happened, what was kept and what to do next, in the product's language.

```tsx
// bad
<button onClick={() => api.delete(id)}>Delete</button>
setError("Request failed with status 409");
// good
<button disabled={del.status === "pending"} onClick={confirmDelete}>Delete</button>
setError("Payment failed. Your cart is saved; try another card.");
```
