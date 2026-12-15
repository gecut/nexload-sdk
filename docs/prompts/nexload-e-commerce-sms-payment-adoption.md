# Prompt: nexload-e-commerce — rebuild SMS and payment on `@nexload-sdk/sms`, `@nexload-sdk/payment` and `@nexload-sdk/seal`

Target: Claude Code, working directory `/Users/mm25zamanian/Codes/nexload-e-commerce`.
Paste everything inside the fence.

---

````markdown
You are the lead engineer for `nexload-e-commerce`
(`/Users/mm25zamanian/Codes/nexload-e-commerce`). Its shared SDK lives in
`/Users/mm25zamanian/Codes/nexload-sdk` (npm scope `@nexload-sdk/*`). Three new SDK
packages were just published at `0.1.0`:

- `@nexload-sdk/seal` — JWE sealing of provider credentials. CMS seals with the API's
  public key; only the API can open them.
- `@nexload-sdk/sms` — typed templates, a Payload plugin that owns providers, the queue
  and the log (`sms-providers`, `sms-messages`), an API server with a queue worker and
  immediate sends (OTP), Kavenegar and Melipayamak adapters, and a `mock` adapter.
- `@nexload-sdk/payment` — invoices, attempts, a Payload plugin, an API server with
  gateway routes and a task worker, card-to-card, delivery events, and a `mock`
  adapter. Real gateways are custom adapters built with `defineAdapter`.

Goal: replace the shop's hand-written SMS and payment stacks with these packages,
without losing any behavior the shop relies on, and without losing production data.

## Read first (mandatory, in this order)

1. This repo: `AGENTS.md`, `CLAUDE.md`, `docs/architecture/SERVICE-BOUNDARIES.md`,
   `docs/operations/SMS.md`, `docs/operations/PAYMENTS.md`.
2. SDK package docs (read the source of truth, not memory):
   - `/Users/mm25zamanian/Codes/nexload-sdk/packages/seal/README.md`
   - `/Users/mm25zamanian/Codes/nexload-sdk/packages/sms/README.md`
   - `/Users/mm25zamanian/Codes/nexload-sdk/packages/payment/README.md`
   - `/Users/mm25zamanian/Codes/nexload-sdk/docs/packages/{seal,sms,payment}.md`
   - Each package's `CHANGELOG.md`, `package.json` `exports`, and `src/index.ts`.
3. Current shop code:
   - SMS: `apps/cms/src/modules/sms/*`, `apps/cms/src/admin/sms-settings/*`,
     `apps/api/src/modules/notifications/*`, and every caller of the SMS send service.
   - Payment: `apps/api/src/modules/payments/*` (Zibal adapter, callback endpoint,
     verification job), `apps/cms/src/modules/payments/*`,
     `apps/cms/src/modules/refunds/*`, `apps/cms/src/admin/order-actions/*`,
     `apps/web/src/modules/checkout/*`, `apps/web/src/app/(storefront)/payment/*`,
     `apps/web/src/modules/custom-orders/_pay-trigger.comp.client.tsx`.

## Known design differences (verify each against source before relying on it)

- **Who calls the provider.** The shop sends SMS from `apps/cms` today. The SDK puts all
  provider traffic in `apps/api`; CMS makes no outbound call and only owns state. The
  SDK's API worker claims messages from CMS through `smsContract` with a service
  token.
- **Credentials.** The shop uses its own `secret-box.util.ts`. The SDK uses seal
  (purposes `nexload:sms` and `nexload:payment`). Existing secrets cannot be moved
  as-is; an admin re-enters them in the new sealed field.
- **Zibal.** The payment package ships only `mockAdapter`. Write a Zibal adapter in
  `apps/api` with `defineAdapter` / `defineAdapterDescriptor`, and prove it with
  `runAdapterContract` from `@nexload-sdk/payment/testing`. Port the facts in
  `docs/operations/PAYMENTS.md`, not memory.
- **Refunds.** The payment package does not refund attempts; refunds stay a host
  responsibility by design. Keep `apps/cms/src/modules/refunds` and rewire it to the
  package's invoice and attempt data.
- **Shop-only SMS features.** The shop has a daily limit, a per-phone count, a failing
  alert, a queue-backlog check, a credit view and a test send. Find for each one
  whether the package covers it. Anything the package lacks stays in the shop, built
  on the package's public API. Do not edit `node_modules` or fork the package.
- **Message expiry.** The package supports per-template `ttlMs`; sensitive templates
  (OTP) default to 10 minutes and expire with `EXPIRED`.
- **Workers.** Both API workers need an explicit `.start()`
  (`createSmsServer(...).worker(...).start()`, `createPaymentServer(...).worker(...).start()`).

## Ground rules

- Work on `main`. No feature branches. Never push. Never publish.
- No destructive git (`reset --hard`, `clean -fd`, `checkout .`, force push).
- Before Phase 2 create a safety tag: `git tag pre-sms-payment-sdk`.
- One concern per commit, Conventional Commits. Never edit generated output
  (`dist/`, `.next/`, `apps/cms/src/generated/`, `graphify-out/`, migrations you did
  not create).
- Never use `console.*` in source. Log through `@repo/observability`
  (`@nexload-sdk/logger`). Follow the repo's logger skill for every catch block, job
  and outbound call.
- Respect service boundaries: no `apps/* → apps/*` imports; Payload and PostgreSQL only
  in `apps/cms`; shared shapes go through `packages/contracts` → `packages/schema`.
- Do not describe in docs anything not implemented in source.
- Evidence before claims. Never say "done", "passing" or "fixed" without the command
  output that proves it.
- **Stop and ask the user before:** any database migration, dropping or renaming a
  collection or column, deleting existing payment, attempt, verification, refund or
  SMS log data, changing a public HTTP/RPC route or its response shape, changing an
  env var name, or removing a workspace dependency that source still imports.
- If the SDK has a real bug or a missing seam, do not work around it silently. Write it
  down in the gap report (Phase 1) with the file and line, and keep going on the rest.

## Phase 1 — Inventory and gap map (no source changes)

Write `docs/superpowers/specs/<today>-sms-payment-sdk-adoption-design.md` with:

1. Every current SMS and payment behavior, each with its file:line: send paths,
   templates and token rules, retry and backoff, queue states, admin actions, OTP
   flow, Zibal request/start/callback/verify/inquiry, verification job, amount and
   Rial rules, wrong-amount and late-callback handling, refunds, order status
   transitions, card-to-card if present, web result page states.
2. For each behavior: the SDK feature that replaces it (with README section), or
   "stays in shop" with the reason, or "SDK gap" with what is missing.
3. Data mapping: current collections and fields → package collections and fields.
   State what happens to in-flight attempts and queued messages at cut-over, and how
   historical rows stay readable (keep old collections read-only, migrate, or archive).
   Offer 2–3 options with trade-offs and your recommendation.
4. Env and secrets: new vars (seal key pair, service token, etc.), which app gets which,
   and updates to `.env.example` files and `scripts/check-env-*.mjs`.
5. Route changes: old vs new paths for the gateway callback and web result page.
   Zibal's registered callback domain must still match.
6. Cut-over and rollback plan.

Gate: present the design to the user and stop. Do not start Phase 2 until the user
approves it and picks the data option.

## Phase 2 — Plan

Write an implementation plan in `docs/superpowers/plans/` from the approved design:
small tasks, each with files, interfaces, tests and the command that proves it. SMS and
payment are separate task groups; seal setup comes first. Gate: user approves the plan.

## Phase 3 — Seal and SMS

- Generate and wire the seal key pair (private key only in `apps/api`).
- Define templates once in a module both `apps/cms` and `apps/api` can import
  (put it in `packages/contracts` or a new package that respects boundaries), using
  descriptors only, never adapter implementations.
- CMS: add `smsPlugin`, the admin client components, and `enqueueSms` at every
  current send site. Port shop-only features on top.
- API: `createSmsServer` with Kavenegar (and Melipayamak if the design says so),
  worker `.start()`, immediate send for OTP.
- Remove the old SMS module, adapter and secret-box only after every caller moved and
  tests pass.
- Gate: `pnpm build`, `pnpm lint`, `pnpm check-types`, tests for touched apps,
  `pnpm check-boundaries`, `pnpm env:check`, `pnpm env:audit` all exit 0. Run
  `runSmsAdapterContract` against every adapter you use.

## Phase 4 — Payment

- CMS: `paymentPlugin`, `createInvoice` from checkout and custom orders,
  `markDelivered` / events wired to order status, refunds rewired.
- API: Zibal adapter + `runAdapterContract` test, `createPaymentServer` routes,
  worker `.start()`, scheduling per the README.
- Web: checkout redirect via the package's redirect form, result page states.
- Remove the old payment modules only after every caller moved and tests pass.
- Gate: same commands as Phase 3, plus the shop's payment integration tests and a
  manual sandbox run against Zibal's test merchant (`merchant: "zibal"`): start,
  callback, verify, a cancelled payment and a wrong-amount case. Report each result.

## Phase 5 — Docs and report

- Rewrite `docs/operations/SMS.md` and `docs/operations/PAYMENTS.md` to describe the
  new setup; keep the provider facts sections.
- Final report to the user: what moved, what stays in the shop and why, SDK gaps found
  (file:line in the SDK), migrations waiting for approval, manual steps an operator must
  do (re-enter provider credentials in the sealed fields, set new env vars, update the
  Zibal callback URL if it changed), and the exact commands run with their results.
````
