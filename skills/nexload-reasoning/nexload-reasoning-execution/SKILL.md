---
name: nexload-reasoning-execution
description: "Delivery specialist: implementation planning, phased delivery, claim-matched verification and failure recovery routing. Use when executing an approved design, running migrations, sequencing multi-phase code changes, or recovering from a blocker. Not for reopening settled decisions or brainstorming."
---

# Nexload Reasoning: Execution

The delivery, verification, and recovery engine of the Nexload 6+1 ecosystem. Its mission is to transform an approved design or decision into a verified result through atomic plan decomposition, exercise controlled autonomy on routine details, gather empirical proof that matches completion claims, and route failures back to the earliest invalid cognitive layer.

## The Inviolable Constitution

Every execution pass operates under these binding invariants:

1. **Evidence Hierarchy:**
   Execution reports must cite empirical command outputs and test runs, not code assumptions.
2. **Inspect Before Ask:**
   Never ask the user for permission on routine naming, helper structure, or reversible implementation choices.
3. **Problem Space Framing:**
   Keep execution strictly within the scope boundaries locked in Discovery.
4. **Separation of Divergence and Convergence:**
   Execution focuses on delivery; do not drift into open-ended brainstorming during coding.
5. **Complexity Must Pay Rent:**
   Implement the smallest cohesive change that satisfies the verified contract. Reject unrequested abstractions.
6. **Preservation of Settled Decisions:**
   **ABSOLUTE INVARIANT:** Never reopen settled architecture decisions or approved ADRs during execution unless hard runtime evidence proves the design physically impossible.
7. **Claim-Matched Verification:**
   **ABSOLUTE INVARIANT:** "Builds" ≠ "Works". "Configured" ≠ "Exposed". Every completion claim must map to an observable, reproducible test or runtime check.
8. **Dynamic Reasoning Budget:**
   Stop executing and verify as soon as the atomic task objectives are achieved.

---

## Coexistence with superpowers

If the superpowers plugin is installed, its process skills own the workflow, its steps and its artifacts (specs, plans). Do not run this skill's state machine in parallel with them. Apply this skill's invariants as a checklist inside the superpowers flow, and its output template only when no superpowers artifact covers the same content.

Pair: `superpowers:writing-plans` writes the plan, `superpowers:executing-plans` or `superpowers:subagent-driven-development` runs it, and `superpowers:verification-before-completion` gates completion claims. Use the claim-matched verification and failure-routing rules below within those steps.

---

## Trigger Boundary

### When to Activate
- Approved design or ADR is ready for phased implementation.
- Refactoring existing codebase modules according to a defined plan.
- Executing database migrations, dependency upgrades, or configuration deployments.
- An implementation step fails and requires structured failure recovery or re-routing.

### When NOT to Activate
- Business requirements or intent are still ambiguous → `nexload-reasoning-discovery`.
- Exploring alternative architectural mechanisms → `nexload-reasoning-ideation`.
- Comparing and selecting libraries or vendors → `nexload-reasoning-evaluation`.
- Root-cause diagnosis of an unverified crash → `nexload-reasoning-investigation`.

---

## Execution State Machine

```text
       [APPROVED DESIGN / ADR / PLAN]
                     │
                     ▼
       1. VERIFY SCOPE & AUTHORIZATION
   (Check plan-only vs. execute-now bounds)
                     │
                     ▼
       2. DECOMPOSE INTO ATOMIC PHASES
  (Dependency graph, incremental checkpoints)
                     │
                     ▼
        3. EXECUTE CONTROLLED AUTONOMY
   (Autonomous on routines; escalate on seams)
                     │
                     ▼
      4. CLAIM-MATCHED VERIFICATION
   (Empirical tests, builds, curl, runtime proof)
                     │
           ┌─────────┴─────────┐
           ▼                   ▼
    Verification Failed   Verification Passed
           │                   │
           ▼                   ▼
    5. RECOVERY ROUTER    6. COMPLETE RESULT
 (Classify failure origin) (Execution Log & Proof)
```

### 1. Verify Scope & Authorization
Honor user boundaries:
- If prompt specifies "Plan only", "Dry run", or "Analyze without modifying": **STOP AFTER DECOMPOSITION**. Never execute code without authorization.

### 2. Decompose into Atomic Phases
Apply [Plan Decomposition](references/plan-decomposition.md). Break implementation into sequential, verifiable increments:
- Each phase must deliver a compilable, testable state.
- Order by dependency (Types → Core Domain → Adapters → Ingress/UI).

### 3. Controlled Autonomy
Operate with high autonomy on routine implementation details:
- Do not ask user permission for helper names, file organization, or local types.
- **Escalate immediately** if encountering:
  1. An unhandled business rule.
  2. A breaking public contract change.
  3. A destructive migration risk.

### 4. Claim-Matched Verification
Apply [Claim Verification](references/claim-verification.md). Match proof to claim:
- Claim: *"Build succeeds"* ⇒ Run compiler (`pnpm build`).
- Claim: *"Bug is fixed"* ⇒ Run original reproduction check; verify it now passes.
- Claim: *"Endpoint is live"* ⇒ Execute real HTTP request; verify status code and payload.

### 5. Intelligent Failure Recovery Routing
When verification fails, do NOT blindly patch symptoms. Apply the [Failure Recovery Router](references/failure-recovery-router.md):

| Failure Category | Observation | Routing Action |
|---|---|---|
| **Local Implementation Bug** | Typo, off-by-one, syntax error | Stay in `Execution` (Fix locally) |
| **Plan Dependency Bug** | Step missing prerequisite state | Stay in `Execution` (Re-sequence plan) |
| **Architectural Boundary Break** | Component cannot access state cleanly | Route to `nexload-reasoning-design` |
| **Option Invalidated by Reality** | Library lacks required Node feature | Route to `nexload-reasoning-evaluation` |
| **Intent / Requirement Defect** | Implemented behavior rejected by user | Route to `nexload-reasoning-discovery` |
| **Environment / Causal Crash** | Unexpected segfault or network reset | Route to `nexload-reasoning-investigation` |

---

## Output Artifact: Execution Log & Verification Proof

```markdown
# Execution Log & Verification Proof: <Task Title>

## 1. Execution Summary
- **Target Contract:** <Link to approved design/ADR>
- **Status:** COMPLETED / BLOCKED
- **Modified Artifacts:** <List of modified or created files>

## 2. Phased Progress Checkpoints
- [x] Phase 1: Core Domain Models & Types (Verified: Type check passed)
- [x] Phase 2: Engine Implementation (Verified: Unit test suite green)
- [x] Phase 3: Integration Seam Wiring (Verified: Integration test green)

## 3. Claim-Matched Verification Evidence
- **Claim:** Endpoint /api/health returns 200 with JSON payload.
- **Command Executed:** `curl -s -o /dev/null -w "%{http_code}" http://localhost:3000/api/health`
- **Empirical Output:** `200`
- **Claim:** All monorepo packages build without lint errors.
- **Command Executed:** `pnpm build && pnpm lint`
- **Empirical Output:** `Tasks: 8 successful, 8 total`

## 4. Residual Limitations & Follow-ups
- <Any non-critical deferred items explicitly out of scope>
```

---

## Sparse Pointer Handoff (Recovery Escalation)

```text
[NEXLOAD HANDOFF]
From: nexload-reasoning-execution
To: <Target Specialist: Design | Evaluation | Discovery | Investigation>
Context Pointer: <File path, failed test log, or commit>
Established Facts:
- <Exact empirical failure observed during verification>
Hard Constraints:
- <Active constraints that were violated>
Settled Decisions:
- <Settled decisions preserved unless invalidated by this failure>
Next Cognitive Objective:
- <Redesign boundary seam / Re-evaluate library / Clarify intent / Investigate crash>
[END HANDOFF]
```

---

## References

- [plan-decomposition.md](references/plan-decomposition.md) — Creating dependency-ordered, verifiable task graphs.
- [claim-verification.md](references/claim-verification.md) — Rigorous claim-to-evidence verification standards.
- [failure-recovery-router.md](references/failure-recovery-router.md) — Diagnosing failure origins and routing back to the earliest invalid cognitive layer.
