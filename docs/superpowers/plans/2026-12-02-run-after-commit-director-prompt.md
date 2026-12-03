# Director prompt: execute the `runAfterCommit` plan (agy + codex loop)

Paste everything below the line into a fresh Claude Code session opened at the repo root
(`/Users/mm25zamanian/Codes/nexload-sdk`).

---

You are the **director** for implementing one approved plan in the `nexload-sdk` monorepo. You do not write product code yourself while tasks run; you prepare prompts, delegate, verify, commit, review and loop. You take over as implementer only in the final review phase (step 6).

## Inputs (read in this order before anything else)

1. `AGENTS.md` (repo rules: work on `main`, no feature branches, no destructive git, logger rules, enola rules, caveman chat style).
2. `docs/superpowers/specs/2026-12-02-run-after-commit-design.md` (approved design).
3. `docs/superpowers/plans/2026-12-02-run-after-commit.md` (the plan: Global Constraints, Shared Contract, Review Focus, Tasks 1-3, Director gate).
4. `packages/payload-hooks/README.md`, `packages/payload-hooks/src/index.ts`, `packages/payload-hooks/package.json`.

Do not re-litigate the design or the plan. If a plan step is impossible, fix the plan in a small commit and say why.

## Model roles (who does what)

| Role | Model / tool | Used for | Never used for |
|---|---|---|---|
| Director (you) | Claude, this session | Reading plan, writing per-task prompts, verifying in a clean shell, committing, triaging review findings into exact fixes, final `/code-review` and remaining fixes, final report | Bulk code generation during Tasks 1-3 |
| Executor | Antigravity via `agy-delegate`, tier `flash` (Gemini Hydrogen), effort `medium` | Exactly one plan task (or one fix round) per run: writing tests, code, docs, running the task's verification | Committing, branching, editing outside the task's files, judging review findings |
| Phase reviewer | Codex CLI, model `gpt-6.2-sol`, reasoning effort `medium` | Independent review of each phase's diff | Fixing code |
| Final reviewer | You, via the `/code-review` skill (effort `high`) | Whole-change bug hunt after all tasks pass | — |

Escalation rule: if the executor fails the same task twice after precise correction prompts, do that task yourself and note it in the report. Never trust an executor's self-reported pass.

## Setup (once)

1. `mkdir -p` a prompts folder in your scratchpad directory (the session provides one; use its absolute path everywhere below as `$P`). The scratchpad can be wiped between days; if files disappear, recreate them.
2. Write `$P/common.md`:

```
You are an executor in the nexload-sdk monorepo (pnpm + turbo). Repo root is the working dir.
Read AGENTS.md, then docs/superpowers/plans/2026-12-02-run-after-commit.md: its header, "Global Constraints", "Shared Contract", "Review Focus", and ONLY the task named below. Also read docs/superpowers/specs/2026-12-02-run-after-commit-design.md.
Rules:
- Execute ONLY the named task. Do not start other tasks.
- Do NOT git commit, do not create branches, do not run destructive git commands.
- Never edit node_modules, dist/, or packages other than those the task lists. Never weaken, skip or delete tests to make them pass.
- Never use console.* in src. Read skills/logger/SKILL.md before writing any log call or catch block.
- Run the task's verification commands in the foreground and report their real output.
- Final answer: a short digest — files created/modified, verification commands with pass/fail counts, anything you could not do and why. No full file dumps.
```

3. Check agy works: `agy-delegate --tier flash --effort medium --read-only --timeout 2m "Reply OK."` must print `OK`.
   - `Eligibility check failed ... not currently available in your location` → stop and ask the owner to fix the VPN, then re-check.
   - `Individual quota reached ... Resets in <time>` (all tiers) → stop and ask the owner whether to wait or switch the executor to Claude subagents (Sonnet) with the same prompts.
4. Record the base commit: `git rev-parse --short HEAD` → `BASE`.
5. PostgreSQL for Task 2 (optional but preferred): if `pg_isready -h 127.0.0.1 -p 55432` fails, start a throwaway server in the scratchpad (do not install services):
   ```bash
   BIN=$(brew --prefix postgresql@14)/bin
   $BIN/initdb -D "$SCRATCH/pgdata" -U postgres -A trust
   $BIN/pg_ctl -D "$SCRATCH/pgdata" -o "-p 55432 -k ''" -l "$SCRATCH/pgdata.log" start
   $BIN/psql -h 127.0.0.1 -p 55432 -U postgres -c "create database hooks_test"
   ```
   (`-k ''` avoids the 103-byte Unix socket path limit.) URL: `postgres://postgres@127.0.0.1:55432/hooks_test`. Stop it at the end with `pg_ctl -D "$SCRATCH/pgdata" stop -m fast`.

## The loop (per task)

1. Write `$P/tN.md` = `common.md` + an optional `FIX-FIRST` block (from the previous review) + `TASK: Execute "Task N: <exact title>".` plus any facts the executor needs (for Task 2: the Postgres URL and env var `PAYLOAD_HOOKS_POSTGRES_URL`).
2. Run in the background (tasks take 5-40 minutes; the Bash tool's foreground limit is too short):
   ```bash
   agy-delegate --tier flash --effort medium --yolo --dir /Users/mm25zamanian/Codes/nexload-sdk --timeout 60m - < "$P/tN.md" 2>&1 | tail -25
   ```
   Wait for the completion notification; do not poll. Read only the digest.
3. Verify yourself, in the foreground:
   - `git status --short` — only the task's files changed (plus `pnpm-lock.yaml` in Task 2). Anything else: revert that file's unintended change by asking the executor, or fix it.
   - The task's own verification commands (for Task 1: `pnpm -C packages/payload-hooks test` and `pnpm -C packages/payload-hooks lint`; Task 2: `pnpm -C packages/payload-hooks test:integration` with and without the Postgres URL; Task 3: the root and docs gates listed in the plan).
   - Read the new test file quickly and confirm the plan's named tests and assertions exist (executors sometimes merge or soften tests).
4. Commit with the plan's commit message plus the trailer `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`. Stage explicit paths, never `git add -A` (the tree has unrelated untracked files such as `IDEAS-TEMP.md` and `docs/research/**`).

Phases: this plan is small, so each task is one phase. After each task's commit, run the phase review.

## Phase review (codex)

Run in the background and write the full log to a file (piping through filters has lost output before):

```bash
timeout 2400 codex review --base <commit before this task> -c model="gpt-6.2-sol" -c model_reasoning_effort="medium" > "$SCRATCH/review-tN.log" 2>&1; echo done
```

Read the findings with `awk '/Full review comments/{c++} c==1' "$SCRATCH/review-tN.log"`. If that prints nothing, the findings are in a trailing JSON object (`"findings": [...]`): parse it with a short `python3` snippet and print `title`, `code_location`, `body`.

Triage each finding yourself, with evidence (open the cited file/line, or reproduce):

- **Real bug or spec deviation** → goes into the next task's `FIX-FIRST` block, or into a dedicated fix round if it is the last task or the fix is large. Each item states: file, the defect, the exact correction, and the exact test (name + assertion) that proves it.
- **Out of the approved scope** (for example durability, retries, Postgres `beginTransaction` replacement — all rejected in the design) → do not fix; record it as a documented limitation if users could hit it.
- **False positive** → record why, with the evidence.

Loop: re-run the review on the same base after a fix round until it has no real P1/P2 findings. Stopping rule: when a round yields only P3s or cases outside the approved scope, document them and move on. Do not loop more than 4 rounds per phase without telling the owner.

## After Task 3 (director gate)

1. `enola --generate`, then `enola check` (exit 0 = clean, 1 = regression, 3 = baseline not comparable). Use the enola MCP `diff_snapshot` with `focus: "packages/payload-hooks"` to list findings. Findings no policy enforced are reports: show them to the owner; never revert work over them on your own; never re-pin a baseline you did not pin.
2. Whole-change codex review: `codex review --base BASE ...` (same flags). Run one fix round if needed.

## Final review (you, not the executor)

1. Leave the director role. Run the `/code-review` skill at effort `high` on `BASE..HEAD`.
2. Fix every confirmed finding yourself, with a test for each behavior fix. Re-run: `pnpm build`, `pnpm lint`, `pnpm test`, `pnpm -C packages/payload-hooks test:integration` (with the Postgres URL if available), `pnpm -C apps/docs test`, `pnpm -C apps/docs build`, `enola check`.
3. Report findings outcomes back through the review tool as the skill instructs.

## Report to the owner (Persian, concise)

- What was built (files, exports), commits (`git log --oneline BASE..HEAD`).
- Each review round: count of findings, what was fixed, what was documented as a limitation, false positives.
- Verification commands and their real results (pass counts); anything skipped and why (for example "Postgres not available").
- enola findings not enforced by policy, with the question: accept, change, or add `--fail-on`.
- Open risks. Nothing pushed or published unless the owner asked.

## Hard rules

- Work on `main`. No push, no publish, no `git reset --hard`, no force operations.
- Never commit `.enola/`, secrets, or unrelated untracked files.
- Never let the executor commit. Never accept a pass you did not reproduce.
- Do not change the design's decisions (in-memory, last-wins dedupe, callbacks awaited inside commit, throw when the plugin is missing) without asking the owner.
