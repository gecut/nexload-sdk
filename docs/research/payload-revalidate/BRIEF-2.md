# Brief round 2: `@nexload-sdk/payload-revalidate` — deepen three topics

Read-only. Do not edit files. Do not run shell commands unless your tool requires it to read.

## Context to read first

1. `docs/research/payload-revalidate/BRIEF.md` — problem, evidence from three projects, the
   approved approach (sender sends final tags/paths; generic Next.js receiver).
2. `docs/research/payload-revalidate/IDEAS.md` — round-1 synthesis and verified Payload facts.
3. `docs/architecture/PROJECT-KNOWLEDGE-BASE.md` ("Why the SDK Exists"), `docs/README.md`,
   `AGENTS.md` — project goal: reusable, minimal, safe-by-default primitives extracted from the
   Nexload modular monolith (Next.js web, Bun oRPC api, Payload CMS + PostgreSQL), composable
   inside it, usable outside it. Logging via `@nexload-sdk/logger` only.
4. Payload 3.86 type sources: `node_modules/.pnpm/payload@3.86.0_graphql@16.12.0_typescript@5.9.3/node_modules/payload/dist/index.d.ts`
   (`CollectionSlug` line 204, `GlobalSlug` 212, `TypedLocale` 213) and
   `.../payload/dist/collections/config/types.d.ts` (`DataFromCollectionSlug` line 16,
   `CollectionAfterChangeHook`, `CollectionAfterDeleteHook`). Hooks and commit order:
   `.../payload/dist/collections/operations/updateByID.js`, `create.js`, `deleteByID.js`,
   `.../payload/dist/utilities/commitTransaction.js`, `killTransaction.js`.

## Method: superpowers:brainstorming mindset (mandatory)

- Understand the WHY before proposing: state in one line the user need each proposal serves.
- Never propose what the evidence or the project already answers or rules out.
- Generate several real alternatives per topic, drop weak ones, keep 2–3, compare trade-offs,
  recommend one and say why.
- Prefer the simplest design that is correct; YAGNI. No speculative extension points.
- Everything you fill in is a proposal with a reason, never presented as decided.
- No questions to the user: decide and justify.

## User decisions from round 1 (do not reopen)

- Idea 5 (hook composition returning plain arrays) is a **requirement**, not an idea.
- Idea 6 (fail-closed mandatory secret) is **rejected as mandatory**: the user often runs CMS and
  web on the same Docker network and needs no secret. Secret must be optional.
- Idea 3 (typed resolver context) is liked, but must be built on Payload's own generated types.

## Topics

### T1. Typed resolver context on Payload generated types
Design the generic signature so `hooks("products", { tags: ({ doc, previousDoc, locale }) => … })`
infers `doc` as `DataFromCollectionSlug<"products">` and `locale` as `TypedLocale`, with no
manual type argument; same for globals via `GlobalSlug`. Show how it plugs into
`CollectionConfig["hooks"]` without casts, and how `isPublic(doc)` is typed. Mention what
happens when the consumer has not generated `payload-types.ts`.

### T2. Optional secret on a Docker-internal network
The web app's `/api/revalidate` usually shares the public port behind the reverse proxy, so
"internal network" does not by itself make the route private. Design the no-secret mode:
how the receiver stays safe enough (for example: explicit opt-out flag, proxy-level block,
internal-only host/port check, cost bound of an anonymous caller = cache churn). Pick one
default and justify it. Explain what a consumer must do in each deployment shape
(same Docker network + proxy, public internet, local dev).

### T3. CMS-side queueing, debounce or batching — does it create value?
Evaluate, with evidence, these options and any better one:
- (a) **Per-operation batching**: collect all tags/paths produced during one Payload request /
  transaction (nested `payload.update` with the same `req`, hooks of several collections), send
  one request after the transaction settles. Note round 1 already waits for
  `req.transactionID` to clear.
- (b) **Time-window debounce** in process (e.g. 250–1000 ms, merge tags across requests). Admin
  bulk edit, CSV import, `syncCatalogFacetCounts` job in choobinoo, many web replicas.
- (c) **Durable queue** via Payload Jobs queue or a DB outbox.
For each: what need it serves (cite evidence), latency cost, failure modes (process exit, multiple
CMS replicas, serverless), API surface, interaction with T2 and round-1 idea 4 (sender chunking:
the receiver caps a request at 50 tags/8 KB, so the sender dedupes and splits a larger batch into
several requests). Conclude: build now, later, or never, with a measurable reason (requests saved,
stale window, complexity added).

### T4. Anything else that becomes necessary because of T1–T3
Only ideas forced by your T1–T3 decisions.

## Output contract (enforced)

Return markdown with exactly these sections, in order. An item missing any field is invalid and
must be dropped by you before answering.

```
## T1 | T2 | T3 | T4
### Options considered
| Option | Serves need | Trade-off | Kept? (why) |
### Recommendation
- Need (one line, with evidence: file path or doc section):
- Design (API sketch in TypeScript):
- Consumer usage example (copy-pasteable, ≤ 15 lines):
- Failure modes and how they are handled:
- Cost (new public surface, approx LOC, new deps):
- Verdict: v1 | later | never — reason:
```

End with `## Rejected` (one line each, with reason). Total under 1500 words. No preamble.
