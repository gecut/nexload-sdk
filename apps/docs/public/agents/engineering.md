# Engineering Standards (Tier 2) | Nexload SDK

Enforce rigorous TypeScript narrowing, package export integrity, React render purity, layout design preservation, and CTO review.

**Topic:** agents
**Canonical page:** https://gecut.github.io/nexload-sdk/agents/engineering/
Tier 2 skills serve as the **Engineering Hands** of the ecosystem. While Tier 1 decides *what* problem to tackle, Tier 2 enforces *how* code is implemented, structured, and reviewed across TypeScript and web codebases.

***

## The Foundational Engineering Skills

### 1. File Roles, Module Layout & Components (`nexload-way`)

The primary standard for placing, naming and structuring TypeScript and React code. Ships inside `@nexload-sdk/eslint-config` together with the `nexload-doctrine` CLI.

* **Core Engineering Mission**: Gives every file a role, a name and a place; keeps helpers, exports and branching predictable; keeps React components pure with explicit state and effect ownership. Mechanical rules fail in lint with a rule ID such as `ST-12`; this requires opting in with `nexloadConfig({ doctrine: true })` or `doctrineConfig`.
* **Mandatory Configuration & Standards**: Requires strict adherence to [`@nexload-sdk/eslint-config`](/nexload-sdk/packages/eslint-config/) and [`@nexload-sdk/typescript-config`](/nexload-sdk/packages/typescript-config/). Enforces canonical folder layouts defined in the [Canonical File & Directory Structure Standard](/nexload-sdk/standards/file-structure/). Can be initialized across any project using the [Universal Agent Setup Prompt](/nexload-sdk/standards/agent-setup-prompt/).
* **When to Use**: Creating, naming, moving or splitting files, components and helpers; React component and hook behavior; local bug fixes.
* **When NOT to Use**: Package release publishing; high-level CTO architecture approval.

```bash
npx skills add gecut/nexload-sdk --skill nexload-way
```

***

### 2. Publishable Package Integrity (`nexload-package`)

Governs packages intended for npm publication or monorepo sharing.

* **Core Engineering Mission**: Enforces dual ESM/CJS compatibility, clean `package.json` `exports` subpaths, external dependency restraint, and bundle size discipline.
* **When to Use**: Designing or refactoring packages in `packages/*`, editing package exports, managing peer dependencies, preparing releases, and diagnosing bundling issues.
* **When NOT to Use**: Internal non-exported application code, feature styling, or database schemas.

```bash
npx skills add gecut/nexload-sdk --skill nexload-package
```

***

### 3. Layout & Design System Preservation (`nexload-design`)

Governs user interface presentation and design token systems.

* **Core Engineering Mission**: Expresses visual intent through shared semantic design tokens, layout geometry, responsive constraints, RTL safety, and approved UI preservation during refactoring.
* **When to Use**: Design tokens, CSS layout architecture, spacing systems, accessible surfaces, and UI-locked refactoring.
* **When NOT to Use**: Component state management; backend business logic; build tooling.

```bash
npx skills add gecut/nexload-sdk --skill nexload-design
```

***

### 4. Principal CTO Architectural Review (`nexload-cto-review`)

A **reviewer-only** skill that acts as an architectural gate before merging.

* **Core Engineering Mission**: Combines all foundational standards into a scored audit, approval verdict, and small set of high-leverage findings without writing code directly.
* **When to Use**: Pre-merge pull request reviews, architectural audits, evaluating overengineering, and production-readiness signoff.
* **When NOT to Use**: Writing code fixes directly; initial brainstorming; routine single-line formatting.

```bash
npx skills add gecut/nexload-sdk --skill nexload-cto-review
```

***

## Standards Capability Matrix

| Skill Name | CLI Identifier | Primary Engineering Focus | Boundary Rule |
|---|---|---|---|
| **nexload-way** | `nexload-way` | File roles, module layout, helper placement, React components | Code structure only |
| **nexload-package** | `nexload-package` | Clean dual exports, zero bundle bloat | Package boundaries only |
| **nexload-design** | `nexload-design` | Semantic tokens, responsive/RTL safety | Styling and layout only |
| **nexload-cto-review** | `nexload-cto-review` | Principal audit, approval verdicts | Reviewer only — never writes code |
