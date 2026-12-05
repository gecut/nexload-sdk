# Principles

Duplicate rules share one body.

### TH-01 · Make the smallest correct change, only within the requested scope

No unrequested pages, renames or abstractions. Re-scope before a new dependency or a contract break.
Bad: fix an off-by-one and rename `paginate`. Good: fix only that line.

### TH-02 · Read before editing and pin current behavior

Read the file, callers, types and tests. Pin behavior with a test before a refactor.
Bad: a refactor turns `null` into a throw. Good: a test pins `null` first.

### TH-03 · Code and runtime are the source of truth, not memory or docs

Read the installed version from the lockfile; say when unsure.
Bad: framework semantics from memory. Good: the locked version's docs.

### TH-04 · Existing code is evidence, not a template
### CD-07 · Legacy code is evidence of behavior, not a design pattern

New code follows the rules; report the conflict. Never copy the legacy pattern or migrate silently.
Bad: copy legacy globals "for consistency". Good: `createClient(options)`, plus a note.

### TH-05 · Change the real owner through its existing seam (recommended)

Change the owner of the state, type or policy; do not copy it into the consumer.
Bad: a hand-written `Order` type. Good: `z.infer<typeof orderSchema>`.

### TH-06 · Complexity must pay for itself
### CD-01 · Every abstraction must pay for itself now (Now+1)

Add a layer, interface, factory, cache or dependency only for today's need plus the nearest likely extension. Simplicity never drops validation.
Bad: `SmsProviderFactory` for one provider. Good: `sendSms(to, text)`.

### TH-07 · Fix the root cause, not the symptom

Reproduce first; fix where the contract breaks. No speculative `try/catch` or null checks.
Bad: `order?.items?.reduce(…) ?? 0`. Good: reject the bad input in the parser.

### TH-08 · Investigate and decide yourself; ask only about policy

Decide routine details yourself. Ask only about business policy, breaking changes or destructive migrations, with a proposed default.
Bad: pick a rounding policy silently. Good: ask, proposing "no rounding".

### TH-09 · Never invent data or pass inference off as fact

Keep fact, assumption and unknown apart.
Bad: `rating: 4.8` with no source. Good: omit it and mark it unknown.

### TH-10 · Match rigor to reversibility

Decide reversible choices fast; for one-way doors (public API, migration, vendor lock) compare options and name a rollback.
Bad: add Redis on request. Good: compare an index and Redis; name a rollback.

### CD-02 · One-way dependencies; policy separate from transport

Core and policy never import framework, transport, UI or persistence; handlers only translate.
Bad: core imports `payload`. Good: core takes an `OrderStore`.

### CD-03 · One source of truth for each fact

Each rule, config value, schema and type has one source; derive the rest.
Bad: `price > 0` in the form, `>= 100` in the API. Good: one exported `minPrice`.

### CD-04 · Explicit dependencies and config, no mutable globals

Pass dependencies and config through parameters or a factory.
Bad: a module-level `configure(next)`. Good: `createClient({ baseUrl, timeoutMs })`.

### CD-05 · Reuse first; change behavior only through public seams

Prefer the platform, the owner's seam, the framework, then SDK helpers; never patch internals.
Bad: `import { v4 } from "uuid"`. Good: `crypto.randomUUID()`.

### CD-06 · Deep modules with one responsibility

Small interface, hidden complexity; extract for understanding or reuse.
Bad: `interface.ts`, `impl.ts`, `factory.ts` for 30 lines. Good: one `createRevalidator(options)`.
