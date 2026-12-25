# FaraList: Adopt the nexload Way and nexload-sdk

Agent prompt for the coding agent running in `~/Codes/faralist.com`. It installs the nexload skills, rewrites the docs, installs and configures enola, then runs an orchestrator + subagent loop that restructures every workspace to the `nexload-way` doctrine and adopts only the `@nexload-sdk/*` packages that pay for themselves. It runs until the completion criteria in Phase 8 hold.

Context the prompt relies on (checked 2026-12-14):

- FaraList: pnpm + turbo; `apps/{api,worker}` on Bun + oRPC + BullMQ; `apps/catalog` Next.js; `apps/{admin,app}` Vite + React + TanStack; `packages/{domain,contracts,db,billing,auth,config,media,ui}`; PostgreSQL + Drizzle. No Payload.
- It already has `.enola/` snapshots and old nexload skills (`nexload-code`, `nexload-react`) that `nexload-way` replaced.
- 250 `console.*` calls in 38 files; Persian digit, Toman, date and phone helpers duplicated in `apps/admin/src/lib/utils.ts` and `apps/app/src/lib/utils.ts`; hand-written health routes in api, worker and catalog.

---

```text
You are the orchestrator for adopting the nexload way in FaraList. Work in this repository only. Do not edit ~/Codes/nexload-sdk. Run every phase in order and keep going until Phase 8 passes. Stop only at the marked APPROVAL gates or when a stop condition below fires.

## Ground rules

- Work on main. No feature branches, no worktrees. One commit per unit of work, Conventional Commits.
- AGENTS.md of this repository wins over this prompt when they conflict; tell me about the conflict.
- Restructuring changes structure only, never behavior. A behavior change needs its own unit and my approval.
- Never suppress a lint or doctrine rule (no eslint-disable, no rule overrides). Fix the code.
- Never touch .env, secrets, migrations already applied, or deploy/ infrastructure unless a unit says so.
- No destructive git commands. Never push, never publish.
- Run every gate yourself and read its output. Never trust a subagent's "green". A gate that did not run is reported as "not run", never as passed.
- Keep a ledger at docs/superpowers/nexload-adoption-ledger.md: phase, unit, status (todo/doing/done/blocked), commit, gate results, open questions. Update it after every unit and commit it with the unit. After a context reset, read the ledger first and resume from the first unit that is not done.

Stop conditions (stop, report, ask): a file's role is not in the nexload-way role table; a unit fails its gates 3 times; a change would alter behavior, a public URL, an oRPC contract shape or a DB schema; an @nexload-sdk package is not published on npm or fails on Bun or Node 24; enola baseline is not comparable.

## Phase 0: Preflight

1. Read AGENTS.md, docs/PROJECT.md, docs/ARCHITECTURE.md, docs/STACK.md, docs/DECISIONS.md, docs/SECURITY.md.
2. Confirm git status is clean. Record HEAD as <start-commit> in the ledger.
3. Run pnpm install, pnpm lint, pnpm typecheck, pnpm build and the test suite. Record the baseline result of each in the ledger. Pre-existing failures are recorded, not fixed here.
4. Run npm view for each candidate package and record the latest version: @nexload-sdk/eslint-config, @nexload-sdk/typescript-config, @nexload-sdk/logger, @nexload-sdk/persian, @nexload-sdk/healthcheck, @nexload-sdk/healthcheck-bun, @nexload-sdk/healthcheck-next, @nexload-sdk/seo, @nexload-sdk/seal.

## Phase 1: Value gate (APPROVAL)

A package is adopted only if it removes real code or real risk in this repository today. For each candidate write one row: package, subpath used, FaraList files it replaces (paths and line counts), what it removes, runtime check (Bun / Node / browser / Next), risk. Evidence comes from enola and the code, not from the package README.

Known candidates and the check each needs:

- @nexload-sdk/eslint-config with doctrine: true, plus the nexload-way skill: the file structure doctrine. This is the main value. Always adopt.
- @nexload-sdk/logger: replaces console.* in package and app source. Check pino works under Bun in apps/api and apps/worker, and the browser build in admin/app.
- @nexload-sdk/persian: replaces duplicated helpers in apps/admin/src/lib/utils.ts, apps/app/src/lib/utils.ts and mobile normalization in packages/auth. FaraList keeps money as bigint minor units: check persian/money supports bigint. If it does not, keep a thin local util over it and record the gap in the ledger for nexload-sdk.
- @nexload-sdk/healthcheck + healthcheck-bun (api, worker) and healthcheck-next (catalog): replace hand-written live/ready routes. Keep the current URLs and status codes.
- @nexload-sdk/seo, root and ./next subpaths only: catalog metadata, sitemap, robots. Check ./next imports nothing from payload.
- @nexload-sdk/seal, root and ./open only: adopt only if provider credentials (Zibal, Kavenegar) are stored in the DB or settings. If they come only from env, reject it.

Rejected up front, do not install: every @nexload-sdk/payload-* package, @nexload-sdk/payment (its server uses Payload as state authority; FaraList uses Drizzle), seal/payload, seo/payload, healthcheck-payload. Porting packages/billing ZibalGateway into a nexload payment adapter is a nexload-sdk task: note it in the ledger, do not do it.

Show me the table. WAIT for approval. Adopt only the approved rows.

## Phase 2: Skills

1. Remove the skills nexload-way supersedes: nexload-code, nexload-react. Remove them from .agents/skills and skills-lock.json with the skills CLI, not by hand.
2. Install or update from gecut/nexload-sdk, each with npx skills add gecut/nexload-sdk --skill <name>:
   - always: nexload-sdk, nexload-way, logger, nexload-package, nexload-cto-review, nexload-design, nexload-design-context, nexload-reasoning and its six nexload-reasoning-* skills.
   - per approved row: persian; healthcheck-core, healthcheck-bun, healthcheck-nextjs-routes, healthcheck-container-resources, healthcheck-custom-checks, healthcheck-diagnostics-security; seo; seal.
   - never: payload-*, payment-*, healthcheck-payload.
3. Confirm skills-lock.json lists each installed skill with source gecut/nexload-sdk, and that no skill from this list is installed twice.
4. Commit: chore(skills): install nexload skills.

## Phase 3: enola

1. Run enola install, then enola install --hooks. Confirm .claude/settings.json and .codex/hooks.json carry enola hooks; do not hand-edit them.
2. Register MCP if missing: claude mcp add-json enola '{"command":"enola","alwaysLoad":true}' (project scope).
3. Run enola doctor and fix what it reports.
4. Declare the intended architecture with the enola intent skill, from docs/ARCHITECTURE.md:
   - packages/domain imports no workspace package.
   - packages/contracts imports only domain.
   - packages/db imports only domain and config.
   - packages/billing, auth, media import no app.
   - packages/ui imports no server-only package (db, billing, auth, media).
   - apps never import another app.
   - Inside a workspace, no module imports another module's _-prefixed file; cross-module imports go through that module's index.ts.
5. Run enola --generate, then enola baseline pin. Record the baseline in the ledger.
6. Propose a --fail-on policy (cycles, layer violations, the constraints above). Show it. WAIT for approval before setting it.
7. Commit: chore(enola): install hooks and declare architecture.

## Phase 4: Docs rewrite (target state first)

Follow the Documentation Consistency Gate in AGENTS.md. Do not describe anything that is not implemented; mark target-state text as target until its unit lands.

1. AGENTS.md: add a "Code conventions — MANDATORY" section (load nexload-way before creating, naming, moving or splitting a file; file name [_]<what>.<role>[.server|.client].<ext>; no export default outside framework mounts and config files; match().exhaustive() instead of switch; lint and doctrine messages start with a rule ID, fix them, never suppress; before done run pnpm lint and pnpm exec nexload-doctrine verify). Add a "Logging — MANDATORY" section (load the logger skill; never console.* in source; use @nexload-sdk/logger). Add a short "nexload-sdk packages" section listing the adopted packages and the rejected ones with one-line reasons.
2. docs/ARCHITECTURE.md: add the module layout. Per workspace: src/modules/<feature>/ holds pages, components, services, routers, schemas; src/shared/{ui,lib}/ only with a real second consumer; Next app/ and TanStack routes/ only mount from a module index.ts; package src/index.ts is server-safe, client code behind its own subpath.
3. docs/STACK.md: add rows for @nexload-sdk/eslint-config (doctrine), ts-pattern, and each adopted package with its runtime.
4. docs/DECISIONS.md: add one decision entry for adopting the nexload way and the approved packages, with the rejected packages and why.
5. Leave path references in docs/app, docs/admin, UI.md, JOBS.md, MEDIA.md for the units that move those files; each unit updates them.
6. Commit: docs: adopt the nexload way.

## Phase 5: Tooling

1. Rebuild packages/eslint-config as a thin wrapper over nexloadConfig from @nexload-sdk/eslint-config, one export per framework: next (catalog), react (admin, app), node (api, worker, packages). Keep the import name @faralist/eslint-config so workspace configs do not change.
2. Do not enable doctrine globally yet. Each workspace enables doctrine: true in the unit that restructures it.
3. Point packages/typescript-config presets at @nexload-sdk/typescript-config where they match; keep FaraList-specific options.
4. pnpm add ts-pattern where a unit needs it, not before.
5. Gates: pnpm lint, pnpm typecheck. Commit: chore(lint): base eslint config on @nexload-sdk/eslint-config.

## Phase 6: Mapping (APPROVAL)

For every workspace build a table: current path, new path, export symbol, role, unit id. Use pnpm exec nexload-doctrine suggest <path> --kind <role> for every file. Use enola (explore, query_facts) to find each file's importers so every move lists the imports it must update.

Known shapes to map:
- apps/admin/src/pages/<feature>/ to src/modules/<feature>/*.page.tsx and _*.comp.tsx; components/ui to shared/ui only if two modules use it.
- apps/admin/src/lib/utils.ts and apps/app/src/lib/utils.ts: split into focused <what>.util.ts, replaced by @nexload-sdk/persian where approved.
- apps/catalog/src/app/** becomes mounts only (export { X as default } from "@/modules/..."); logic moves into src/modules/.
- apps/api/src/modules/<x>/: rename files to roles (router, service, schema, adapter, errors, job); core/http stays infrastructure in a module named for its concept.
- packages/contracts/src/modules/<x>/ to <what>.contract.ts; packages/domain/src/index.ts (one large file) split into modules by concept with index.ts as the public door.
- apps/app is being rebuilt per docs/STACK.md. Ask me whether to restructure it or leave it for the rebuild.

Group rows into units: one unit is one module or at most about 25 files, and never spans two workspaces. Order units by dependency: domain, config, contracts, db, billing, auth, media, ui, api, worker, catalog, admin, app. Then the package-adoption units (logger, persian, healthcheck, seo, seal), each per workspace.

Write the table into the ledger. Show me a summary per workspace and every row with an unclear role. WAIT for approval.

## Phase 7: The subagent loop

Repeat for each unit in ledger order until every unit is done or blocked.

1. Brief. Write a self-contained brief for the unit: its rows from the mapping table, the files it may touch (nothing else), skills to load (nexload-way always; logger, persian, healthcheck-*, seo, seal per unit), the rule that behavior must not change, and the gates you will run.
2. Implement. Dispatch one implementer subagent with the brief. Writers run one at a time; never two writers on the tree at once. Read-only subagents (mapping checks, reviews) may run in parallel.
3. Gate. Run yourself, in this order, and record results in the ledger:
   - pnpm -C <workspace> lint (doctrine: true enabled for that workspace in this unit)
   - pnpm typecheck (whole repo: dependents must still compile)
   - tests of the workspace and of every workspace that imports it
   - pnpm exec nexload-doctrine verify --base <unit-start-commit>
   - enola --generate, then enola check; read diff_snapshot focused on the unit
   - for package-adoption units: rg "console\." in the unit's source returns nothing (logger); no local duplicate of an adopted helper remains (persian); health URLs and status codes unchanged (healthcheck)
4. Review. Dispatch a fresh reviewer subagent that did not implement the unit. Give it the diff and the brief, not your conclusions. It checks: behavior preserved, every rename has all imports updated, roles and names match nexload-way, no new layer or shared/ code without a second consumer, no rule suppression, docs references updated.
5. Fix. On any gate failure or confirmed review finding, dispatch a fix subagent with the exact failing output and findings. Then go back to step 3. After 3 failed rounds mark the unit blocked, write why in the ledger, and stop to ask me.
6. Land. Update path references in docs for moved files. Commit the unit with the ledger update. enola findings no policy enforced are listed in the ledger and in your next report; do not revert work over them on your own.

After each workspace finishes, run pnpm build and the full test suite once, and post me a two-line status: workspace done, gates, open findings.

## Phase 8: Completion criteria

Done only when all of these hold. Check each yourself and paste the decisive output line into the final report.

- Every ledger unit is done; no unit is blocked or skipped without my written decision.
- pnpm lint, pnpm typecheck, pnpm build, pnpm format:check and the full test suite pass, or fail only where Phase 0 recorded the same pre-existing failure.
- doctrine: true is on in every restructured workspace, and pnpm exec nexload-doctrine verify --base <start-commit> is clean on the whole repo.
- enola check exits 0 against the Phase 3 baseline, or every remaining finding is listed with my decision.
- rg "console\." over apps/*/src and packages/*/src returns no source hits (tests and scripts listed separately).
- No duplicated Persian, money, date or phone helper remains outside the adopted package or one local util.
- AGENTS.md, docs/ARCHITECTURE.md, docs/STACK.md, docs/DECISIONS.md and every doc that names a file path match the code.
- The ledger shows final state and lists follow-ups for nexload-sdk (for example the Zibal adapter and any persian/money gap).

Final report: commits from <start-commit> to HEAD, adopted packages with what each removed (files, lines), gates with results, enola delta, follow-ups. Do not call the work done if any criterion is unmet; name the unmet criterion instead.
```
