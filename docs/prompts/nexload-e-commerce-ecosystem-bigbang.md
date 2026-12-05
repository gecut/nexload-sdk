# Prompt: nexload-e-commerce — full Nexload SDK ecosystem adoption + Big-Bang plan

Target model: Fable 5.5, effort **medium**. Run in Claude Code with working directory
`/Users/mm25zamanian/Codes/nexload-e-commerce`. Paste everything inside the fence.

---

````markdown
You are the lead engineer for `nexload-e-commerce`
(`/Users/mm25zamanian/Codes/nexload-e-commerce`). Its shared SDK lives in
`/Users/mm25zamanian/Codes/nexload-sdk` (GitHub: `gecut/nexload-sdk`, npm scope
`@nexload-sdk/*`). The e-commerce project adopted the SDK months ago and has drifted:
old majors, deprecated packages, missing new packages, skills installed only for
`.agents`, and docs that describe an older ecosystem.

Your job has five phases. Phases 1–4 change the repository. Phase 5 writes a plan
and changes no source code. Do them in order. Each phase ends with a gate; do not
start the next phase until the gate passes.

## Ground rules (apply to every phase)

- Work on `main`. No feature branches. Never push. Never publish.
- No destructive git (`reset --hard`, `clean -fd`, `checkout .`, force push).
- Before Phase 1 create a safety tag: `git tag pre-ecosystem-adoption`.
- Commit at the end of each phase with a Conventional Commit message. One phase = one
  or more focused commits. Never mix phases in one commit.
- Never edit generated output (`dist/`, `.next/`, `apps/cms/src/generated/`,
  `graphify-out/`, Payload `migrations/` you did not create).
- Never use `console.*` in source. Use `@nexload-sdk/logger` through
  `@repo/observability`.
- Do not describe in docs anything that is not implemented in source.
- Respect existing architecture invariants in `AGENTS.md` and
  `docs/architecture/SERVICE-BOUNDARIES.md`: no `apps/* → apps/*` imports; Payload and
  PostgreSQL only in `apps/cms`; `apps/* → packages/contracts → packages/schema`.
- Evidence before claims. Never say "done", "passing" or "fixed" without the command
  output that proves it. If a gate fails and you cannot fix it inside the phase scope,
  stop and report the exact failing command and its shortest decisive error line.
- Stop and ask the user before: deleting a workspace, removing a dependency that
  source still imports, changing a database schema or migration, or changing a public
  HTTP/RPC contract.

## Read first (mandatory, before Phase 1)

In `nexload-sdk`:

1. `AGENTS.md`
2. `docs/architecture/PROJECT-KNOWLEDGE-BASE.md`
3. `docs/README.md`, `docs/workflows/AGENT-GUIDELINES.md`
4. `docs/packages/OVERVIEW.md`, `PAYLOAD-SUITE.md`, `HEALTHCHECK-SUITE.md`,
   `CORE-PRIMITIVES.md`, `SHARED-TOOLS.md`
5. `docs/skills/DOMAIN-SKILLS.md`, `ENGINEERING-STANDARDS.md`, `REASONING-ECOSYSTEM.md`
6. Every `packages/**/CHANGELOG.md` for each major the e-commerce project must cross
   (see the table below). Extract every breaking change into a scratch list.
7. `skills/logger/SKILL.md` (mandatory before any logging, catch block or outbound
   call change).

In `nexload-e-commerce`:

1. `AGENTS.md`, `README.md`
2. All of `docs/` — especially `architecture/*`, `operations/HEALTH-AND-INVALIDATION.md`,
   `operations/MIZBANCLOUD-CACHE.md`, `migration/REFERENCE-KIT-CUTOVER.md`,
   `architecture/CURRENCY-AND-PRICING.md`
3. `docs/superpowers/plans/2026-09-24-bigbang-cleanup-and-data-migration.md` (the
   previous big-bang plan; Phase 5 must supersede or absorb it, never contradict it
   silently)
4. Every workspace `package.json`, `pnpm-workspace.yaml`, `turbo.json`
5. `scripts/check-*.mjs`

## Known state (verified 2026-12-03 — re-verify before acting)

Workspaces: `apps/api` (Bun + oRPC BFF), `apps/cms` (Payload 3.86 + Next 16 +
Postgres), `apps/web` (Next 16 storefront, HeroUI 3), `packages/contracts`,
`packages/schema`, `packages/observability`.

| Package | e-commerce now | SDK latest | Note |
| --- | --- | --- | --- |
| `@nexload-sdk/logger` | 4.1.0 | 5.0.1 | major |
| `@nexload-sdk/healthcheck` | ^4.0.0 | 5.0.0 | major |
| `@nexload-sdk/healthcheck-bun` / `-next` / `-node` / `-payload` | ^2.0.0 | 3.x | major |
| `@nexload-sdk/healthcheck-otel` / `-prometheus` | — | 3.0.1 | evaluate |
| `@nexload-sdk/payload-fields` | 3.1.0 | 4.1.0 | major |
| `@nexload-sdk/payload-schema` | 1.1.0 | 3.0.0 | two majors |
| `@nexload-sdk/payload-editor` | 1.1.0 | 2.0.0 | major |
| `@nexload-sdk/payload-hooks` | 2.1.0 | 3.1.0 | major (`afterCommitPlugin`, `runAfterCommit`) |
| `@nexload-sdk/payload-operations` | 1.0.0 | 2.0.1 | major |
| `@nexload-sdk/payload-preset` | — | 1.1.0 | **not adopted** |
| `@nexload-sdk/payload-revalidate` | — | 1.0.0 | **not adopted** |
| `@nexload-sdk/seo` | — | 1.0.0 | **not adopted** |
| `@nexload-sdk/persian` | — | 1.1.0 | **not adopted** |
| `@nexload-sdk/eslint-config` | ^4.0.0 | 9.39.3 | version now tracks ESLint |
| `@nexload-sdk/typescript-config` | ^4.0.0 | 5.9.3 | version now tracks TypeScript |
| `@nexload-sdk/env` | 3.1.0 | deprecated | npm says: use `@t3-oss/env-core` / `@t3-oss/env-nextjs` |
| `@nexload-sdk/jwt` | 1.1.0 | removed from SDK repo | treat as unmaintained |

Other drift: `apps/web` pins `next@16.2.9` while `apps/cms` pins `16.2.12` (a root
override exists). Pre-scan found SDK-replaceable code: Persian digit handling in ~11
files, Jalali formatting in ~12, toman/rial logic in ~28, hand-written Next metadata in
~11, `revalidatePath/Tag` in 1, `console.*` in 4, `switch` in 2, `else if` chains in 6.
These counts are leads, not facts.

Agent tooling drift: skills live only in `.agents/skills` (no `.claude/`), some SDK
skills are missing or renamed, a `graphify` skill sourced from `gecut/nexload-sdk` no
longer exists there, and the SDK now uses **enola** for architecture maps instead of
Graphify.

---

## Phase 1 — Update every dependency

1. Run `pnpm outdated -r` and save the result.
2. Upgrade **all** `@nexload-sdk/*` packages to their latest version. For each major
   crossed, apply every breaking change from the CHANGELOG scratch list. Fix call
   sites; do not add compatibility shims.
3. Replace `@nexload-sdk/env` with `@t3-oss/env-core` (api, packages) and
   `@t3-oss/env-nextjs` (web, cms). Keep the same variable names and validation
   strictness. Keep `pnpm env:check` and `pnpm env:audit` passing.
4. `@nexload-sdk/jwt`: inspect its single usage. If a direct, maintained replacement
   (for example `jose`) is a drop-in, migrate. If not, leave it and record it in the
   Phase 5 plan. Ask before touching session/token semantics.
5. Upgrade all other dependencies to latest (Payload family together, Next aligned to
   one version across `web` and `cms`, React, oRPC, TanStack Query, HeroUI, Tailwind,
   Zod, TypeScript, ESLint, Prettier, Turbo, Bun types). Upgrade Payload packages in
   lockstep. Remove root `pnpm.overrides` entries the upgrade made obsolete.
6. If a non-SDK major needs a large migration (for example a HeroUI or Payload major
   with breaking UI changes), do **not** do it here. Pin to the latest compatible
   minor, and record the migration as a Phase 5 task.
7. If any workspace still runs `pnpm payload generate:types` or similar, regenerate.

**Gate 1** — all must pass, show the output:

```bash
pnpm install
pnpm check-types
pnpm lint
pnpm build:ci
pnpm check-boundaries
pnpm check-cycles
pnpm check-nexload-adoption
pnpm env:check
```

Commit: `chore(deps): upgrade nexload-sdk and all dependencies to latest`.

## Phase 2 — Install every skill for Claude Code

Skills come from skills.sh through the `skills` CLI. Verify flags first with
`npx skills --help` and `npx skills add --help`; do not guess flags.

1. Install **every** skill published by `gecut/nexload-sdk` for the Claude Code agent
   (target directory `.claude/skills`). List them with
   `npx skills add gecut/nexload-sdk --list`. Expected set (40):
   `logger persian seo payload-preset payload-revalidate payload-hooks
   payload-collection-design payload-fields-core payload-fields-slug
   payload-fields-money payload-fields-jalali-date payload-fields-iranian-fields
   payload-schema-use payload-schema-develop payload-operations-core
   payload-operations-server payload-operations-client payload-editor-core
   payload-editor-extensions payload-editor-presets healthcheck-core
   healthcheck-payload healthcheck-nextjs-routes healthcheck-custom-checks
   healthcheck-container-resources healthcheck-monitoring-exporters
   healthcheck-diagnostics-security nexload-code nexload-package nexload-react
   nexload-design nexload-design-context nexload-cto-review nexload-reasoning
   nexload-reasoning-discovery nexload-reasoning-investigation
   nexload-reasoning-ideation nexload-reasoning-design nexload-reasoning-evaluation
   nexload-reasoning-execution`.
   Skip `payload-schema-develop` and `payload-*-develop`-style skills only if their
   SKILL.md says they are for SDK maintainers.
2. Install the third-party skills the SDK itself relies on (from
   `/Users/mm25zamanian/Codes/nexload-sdk/skills-lock.json`), for Claude Code:
   `payloadcms/skills` (payload), `anivar/zod-skill` (zod), `obra/superpowers`
   (writing-plans, executing-plans, subagent-driven-development,
   dispatching-parallel-agents, systematic-debugging, verification-before-completion,
   using-git-worktrees, writing-skills), `mattpocock/skills` (tdd, code-review,
   codebase-design, diagnosing-bugs, domain-modeling, grill-me, grill-with-docs,
   implement, improve-codebase-architecture, research, to-spec, triage, wayfinder,
   writing-for-agents, writing-great-skills), `pproenca/dot-skills` (clean-architecture,
   clean-code, implementation-design-patterns, humanize), `github/awesome-copilot`
   (git-commit), `anthropics/skills` (skill-creator).
3. Re-install every skill already in the e-commerce `skills-lock.json` for Claude Code
   too, so `.claude/skills` and `.agents/skills` hold the same set.
4. Remove skills that no longer exist upstream (for example `graphify` from
   `gecut/nexload-sdk`) and old names replaced by new ones. Confirm each removal with
   `--list` output before deleting.
5. ts-pattern skill: run `npx skills find ts-pattern`. Install one only if it is from a
   reputable source and its SKILL.md is accurate against ts-pattern v5. Otherwise
   write a project-local skill `.claude/skills/ts-pattern/SKILL.md` (see Phase 3).
6. Create `CLAUDE.md` containing exactly `@AGENTS.md` (so Claude Code and other agents
   read one contract).
7. Commit `skills-lock.json`, `.claude/skills/**`, `.agents/skills/**`, `CLAUDE.md`.

**Gate 2** — `ls .claude/skills | wc -l` and `ls .agents/skills | wc -l` match the
intended set; every SDK skill in step 1 is present; `skills-lock.json` is valid JSON.

Commit: `chore(skills): install nexload-sdk and shared skills for claude code`.

## Phase 3 — Make ts-pattern a permanent tool

1. Add `ts-pattern` (latest v5) to every workspace whose source has branching on
   discriminated unions, statuses, or variants: at least `packages/contracts`,
   `packages/schema`, `apps/api`, `apps/cms`, `apps/web`. Use a pnpm catalog entry
   if the repo uses catalogs; otherwise pin the same version everywhere.
2. Define the rule (goes into `AGENTS.md` and `docs/architecture/CODING-STANDARDS.md`):
   - Use `match(value).with(...).exhaustive()` for any branch over a discriminated
     union, enum-like string union, order/payment/cart status, or Payload `blockType`.
   - `.exhaustive()` is the default. `.otherwise()` only with a comment saying why the
     input is open.
   - Use `P.union`, `P.string`, `P.select()` instead of nested `if`.
   - Use `isMatching(pattern)` for type guards at trust boundaries only after Zod has
     parsed the input. ts-pattern does not replace Zod validation.
   - Do not use ts-pattern for a single boolean `if`.
3. Write the project-local skill `.claude/skills/ts-pattern/SKILL.md` (and mirror to
   `.agents/skills/ts-pattern/`) if Phase 2 found none: trigger = "writing or
   reviewing branching over unions, statuses, variants or `switch`/`else if` chains";
   body = the rule above + 3 short real examples from this repo.
4. Convert the existing `switch` statements (≈2 files) now, as proof. Leave
   `else if` chains for the Phase 5 plan.

**Gate 3** — `pnpm check-types && pnpm lint && pnpm build:ci` pass.

Commit: `feat: adopt ts-pattern for exhaustive branching`.

## Phase 4 — Rewrite the docs for one integrated ecosystem

Goal: an agent or human reading the docs uses the Nexload SDK, its skills, and its
tooling consistently, with no stale references.

1. `AGENTS.md` — rewrite, keep it compact:
   - Source-of-truth order, now pointing to `.claude/skills` and `.agents/skills`.
   - A routing table: task domain → skill(s) to load. Cover every installed SDK skill
     (logger, persian, seo, payload-*, healthcheck-*, nexload-*, nexload-reasoning-*),
     plus ts-pattern, zod, payload, tdd, writing-plans, systematic-debugging,
     verification-before-completion.
   - Mandatory rules: logging (copy the "Logging — MANDATORY" block from
     `nexload-sdk/AGENTS.md`), ts-pattern rule, Persian/RTL via `@nexload-sdk/persian`,
     revalidation via `@nexload-sdk/payload-revalidate`, SEO via `@nexload-sdk/seo`,
     after-commit side effects via `@nexload-sdk/payload-hooks`, Payload config via
     `@nexload-sdk/payload-preset`.
   - Architecture invariants (keep the current ones).
   - Verification commands.
   - Architecture-map tool: the SDK uses **enola**. Document enola if the `enola` CLI
     is installed (`enola doctor`); keep Graphify documented only until the Phase 5
     plan removes it. Do not delete `graphify-out/` or Graphify scripts in this phase.
2. `README.md` — stack, workspaces, SDK packages used (with versions), quick start,
   where docs live.
3. `docs/architecture/PROJECT-KNOWLEDGE-BASE.md` — update the map: which SDK package
   owns which concern in which workspace.
4. `docs/architecture/SERVICE-BOUNDARIES.md` — keep boundaries; add where each SDK
   package is allowed (for example `payload-*` only in `apps/cms` and
   `packages/schema`; `seo/next` only in `apps/web`; `payload-revalidate/next` route
   only in `apps/web`).
5. `docs/operations/HEALTH-AND-INVALIDATION.md` — healthcheck v5 API, and the planned
   `payload-revalidate` flow (mark planned parts as "Planned — see plan X").
6. New `docs/architecture/NEXLOAD-SDK-ADOPTION.md` — matrix: SDK package × workspace ×
   status (`adopted` / `planned` / `not applicable`) × owner file. Link each row to
   the SDK guide in `nexload-sdk/docs/packages/`.
7. New `docs/architecture/CODING-STANDARDS.md` — ts-pattern rule, Zod at trust
   boundaries, logger rule, no `console.*`, Persian helpers, money helpers.
8. Extend `scripts/check-nexload-adoption.mjs` so it fails on: `console.` in source,
   `@nexload-sdk/env` import, hand-rolled Persian digit maps (`۰`–`۹` literal tables
   outside `@nexload-sdk/persian`), and direct `revalidatePath`/`revalidateTag` in
   `apps/cms`. Mark checks for not-yet-migrated code as warnings, not failures, and
   list them so Phase 5 can flip them to errors.

**Gate 4** — every relative link in changed docs resolves (write a quick check or use
an existing one); `pnpm check-nexload-adoption` passes; no doc mentions a feature that
`grep` cannot find in source.

Commit: `docs: align docs and agent contract with the nexload-sdk ecosystem`.

## Phase 5 — Write the Big-Bang rebuild plan (no source changes)

Load and follow the `writing-plans` skill and `nexload-reasoning` (depth: full). Use
`grill-with-docs` on yourself before finalizing. Write the plan to
`docs/superpowers/plans/2026-12-03-nexload-ecosystem-bigbang.md` and a short design
spec to `docs/superpowers/specs/2026-12-03-nexload-ecosystem-bigbang-design.md`.

"Big-bang" here means: one coordinated rebuild that leaves **zero** hand-rolled code
where an SDK package owns the concern, every workspace on the canonical SDK patterns,
and all agent tooling unified. It is executed later in one stream on `main`, phase by
phase, with a gate per phase; it is not executed now.

The plan must contain:

1. **Inventory** — per workspace, every module and the concern it implements. Build
   it from source, not from file names. Use enola (or Graphify if enola is absent) for
   dependents and call paths.
2. **Replacement map** — table: local file/function → SDK package + subpath export →
   migration notes → risk. Must cover at least:
   - Persian digits/text/mobile/postal/national-code/bank/Sheba → `@nexload-sdk/persian`
     (`/digits`, `/text`, `/mobile`, `/identity`, `/bank`, `/geo`, `/zod`).
   - Toman/Rial formatting and parsing → `@nexload-sdk/persian/money` +
     `@nexload-sdk/payload-fields/money`; reconcile with
     `docs/architecture/CURRENCY-AND-PRICING.md`.
   - Jalali dates → `@nexload-sdk/persian/date`, `/relative`;
     `@nexload-sdk/payload-fields/date` + admin jalali field/cell.
   - Payload field definitions → `@nexload-sdk/payload-fields` +
     `@nexload-sdk/payload-schema` (Zod schemas shared with `packages/contracts`).
   - Payload config defaults, Persian admin, logger bridge → `@nexload-sdk/payload-preset`.
   - Side effects after transaction commit (notifications, SMS, payment callbacks,
     integration pushes) → `afterCommitPlugin` / `runAfterCommit` from
     `@nexload-sdk/payload-hooks`.
   - Cache invalidation (`afterChange` hooks, `revalidatePath/Tag`, the web
     revalidate route, MizbanCloud purge) → `@nexload-sdk/payload-revalidate`
     (`createRevalidator`, `hooks()`, `globalHooks()`, `/next` route handler).
   - Metadata, canonical, Open Graph, JSON-LD (Product, Breadcrumb, Organization,
     Article), sitemap, robots → `@nexload-sdk/seo` (`/next`, `/payload` plugin).
   - Custom operations and CMS service RPC → `@nexload-sdk/payload-operations` v2
     (`/server`, `/client`, `/contract`, `/errors`, `/plugins/timeout`); decide how
     oRPC contracts in `packages/contracts` coexist, and document the boundary.
   - Rich text → `@nexload-sdk/payload-editor` v2 presets.
   - Health endpoints → healthcheck v5 (+ decide on `-otel` / `-prometheus`).
   - Logging in all three apps, jobs and workers → `@nexload-sdk/logger` v5 via
     `@repo/observability`; remove every `console.*`.
   - Env validation → `@t3-oss/env-*` (if Phase 1 did not finish it).
   - JWT/session → decision record for `@nexload-sdk/jwt`.
   - Every `switch` / `else if` chain over a union → ts-pattern.
   - ESLint/TS config → latest `@nexload-sdk/eslint-config` /
     `@nexload-sdk/typescript-config` presets per workspace type.
3. **Agent tooling unification** — Graphify → enola migration (install, hooks, baseline
   pin, remove `graphify-out/`, `.graphifyignore`, `graphify:*` scripts, update docs).
   Mark this step "requires user approval".
4. **Deferred non-SDK majors** recorded in Phase 1 (HeroUI, Payload, etc.).
5. **Absorb the old plan** — map each task of
   `2026-09-24-bigbang-cleanup-and-data-migration.md` to done / superseded / still
   needed.
6. **Ordering** — dependency-ordered phases: `packages/schema` → `packages/contracts`
   → `packages/observability` → `apps/cms` → `apps/api` → `apps/web` → tooling → docs.
   Each phase has: tasks (bite-sized, file-level), TDD steps where behavior changes,
   exact verification commands, expected output, commit message.
7. **Data safety** — every Payload schema change listed with its migration, a backup
   step before running it, and a rollback step. No phase drops a column without a
   prior data-copy migration.
8. **Contract safety** — list every public HTTP/RPC route whose shape changes, and the
   client call sites that must change with it (use enola `endpoint_impact` if
   available).
9. **Done definition** — `check-nexload-adoption` with all warnings flipped to errors
   passes; all gates green; no hand-rolled code in the replacement map remains;
   docs match source.
10. **Risks and open questions** — each with the decision the user must make.

**Gate 5** — the plan has no placeholder text ("TBD", "similar to above", "etc." in a
task); every task names exact files; every SDK subpath it cites exists in that
package's `package.json` `exports`.

Commit: `docs(plan): add nexload ecosystem big-bang rebuild plan`.

## Final report

Reply with:

- Per phase: what changed, the gate command output summary (pass/fail), commit SHAs.
- Anything skipped and why.
- Open decisions for the user (jwt, Graphify → enola, deferred majors).
- The path to the plan file.

Keep the report short. Do not restate the plan.
````
