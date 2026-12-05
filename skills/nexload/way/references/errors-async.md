# Errors and async

### ER-01 · Catch errors only where you can act; never swallow them

Catch only where you can recover, translate or enrich; otherwise let it rise with its `cause`. Never fake success.
Bad: `try { await mailer.send(msg); } catch {}`. Good: `throw new OrderLoadError(id, { cause: error })`.

### ER-02 · Return expected outcomes as values, not exceptions (recommended)

Expected absence or a declared failure returns `null` or a result union with a stable code. Throw only when unexpected.
Bad: `if (!row) throw new NotFoundError(id)`. Good: `return row ?? null`.

### ER-03 · Fail fast on invalid configuration

Reject empty secrets, unknown keys, bad URLs and non-finite numbers at startup; never warn and continue.
Bad: `opts.timeoutMs || 3000`. Good: `envSchema.parse(process.env)` at boot.

### ER-04 · Error contract: stable code and bounded body

Declared errors have an UPPER_SNAKE_CASE code, a fixed status and a public message. Bodies never carry raw messages, stacks or causes; unknown errors become a generic 500.
Bad: `{ message: err.message, stack: err.stack }`. Good: `{ code: "INTERNAL_SERVER_ERROR" }` with status 500.

### ER-05 · External calls: timeout, cancellation and bounded retry

Every network, database or RPC call has a timeout and forwards the caller's `AbortSignal`. Retry only when needed: transient 408/429/5xx on idempotent work, capped attempts, jittered backoff, one layer.
Bad: `await fetch(url)`; retry any error. Good: `fetch(url, { signal: AbortSignal.any([ctx.signal, AbortSignal.timeout(5000)]) })`; max 2 retries on 408/429/5xx.

### ER-06 · Side effects after commit; side failures never break the write

Run SMS, email and webhook effects after commit, never in a transaction or `beforeChange`; an outbox survives crashes. A failed side task never fails the committed write.
Bad: `sms.send` inside `beforeChange`. Good: schedule it from `afterChange` after commit.

### AS-01 · Every async task has an owner

Await every task whose outcome is part of the contract; a detached task documents its error handling. Parallelize only independent work.
Bad: `void flush()`. Good: `queue.enqueue(flush).catch(reportFlushError)`.

### AS-02 · Timeouts, cancellation and stale results

A timeout is not cancellation; pass a signal too. Ignore stale results so a slow answer never overwrites newer state.
Bad: `useEffect(() => { search(q).then(setResults); }, [q])`. Good: abort in the effect cleanup.

### AS-03 · One owner and one writer for each state

Each state has one owner; others change it only through the owner's public command. Never mutate caller input.
Bad: `options.retries ??= 3`. Good: `const settings = { ...defaults, ...options }`.

### AS-04 · Minimal state; lifecycle as a state machine

Store canonical facts and compute derived values. Model lifecycles as a status union with a transition table (PM-04) that rejects illegal moves.
Bad: `order.status = input.status`. Good: `const next = nextOrderStatus(order.status, event)`.

### AS-05 · Resource lifecycle and cache invalidation

Timers, subscriptions, connections and caches have an owner, cleanup in `finally` and a size cap. Caches need explicit invalidation.
Bad: an unbounded module-level `Map`. Good: `try { … } finally { conn.release(); }`.

### AS-06 · Durable changes are atomic and safe against races and retries

Make multi-step writes atomic and enforce invariants in the database (unique, foreign key, check). Retried mutations need an idempotency key backed by a unique constraint.
Bad: debit and mark paid as two writes. Good: both in one `db.transaction`.
