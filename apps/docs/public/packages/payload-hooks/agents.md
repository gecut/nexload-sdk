# payload-hooks — Agent usage

Configure a coding agent for @nexload-sdk/payload-hooks.

**Topic:** agents
**Package:** `@nexload-sdk/payload-hooks` v3.2.0
**Canonical page:** https://gecut.github.io/nexload-sdk/packages/payload-hooks/agents/
## Install matching skills

Use the hooks skill for after-commit side effects and standalone audit logging, the preset skill for the composed setup, and collection design for Payload boundaries.

### payload-hooks

[Trigger](https://github.com/gecut/nexload-sdk/blob/main/skills/payload-hooks/SKILL.md)

```text
Use when adding, reviewing or debugging transaction-safe side effects or audit logging with @nexload-sdk/payload-hooks: runAfterCommit, background callbacks, flushAfterCommit, transactionValue, withTransaction, auditPlugin. Decides where SMS, webhook or cache calls run relative to the DB commit, keys, and rollback. Preset options: payload-preset.
```

```bash
npx skills add gecut/nexload-sdk --skill payload-hooks
```

### payload-preset

[Trigger](https://github.com/gecut/nexload-sdk/blob/main/skills/payload-preset/SKILL.md)

```text
Use when configuring or reviewing Payload config with @nexload-sdk/payload-preset: Persian admin defaults, logger bridge, the afterCommit option, field hooks, or audit logging. Decides preset versus standalone plugins, validates options and plugin order, or migrates from logOperation. Field schemas: payload-schema-use; one field: payload-fields.
```

```bash
npx skills add gecut/nexload-sdk --skill payload-preset
```

### payload-collection-design

[Trigger](https://github.com/gecut/nexload-sdk/blob/main/skills/payload/collection-design/SKILL.md)

```text
Design, name, review, and refactor Payload CMS collections and PostgreSQL-backed data relationships. Use whenever choosing embedded fields versus Globals or collections, modeling cardinality and ownership, defining junction collections, naming resources and fields, selecting indexes and constraints, setting deletion behavior, preserving historical snapshots, or auditing a Payload schema for data-model correctness.
```

```bash
npx skills add gecut/nexload-sdk --skill payload-collection-design
```

## Project AGENTS.md

```markdown
For @nexload-sdk/payload-hooks, load payload-hooks when its trigger matches. Read the package bundle and check public exports against the installed version before editing.
```

## Package context

[Scoped Markdown bundle](/nexload-sdk/packages/payload-hooks/llms.txt).

## Prompts

```text
Send a notification only after the order transaction commits, and audit writes to an explicit collection. Use @nexload-sdk/payload-hooks and the payload-hooks skill. Inspect the installed version and show a minimal typed example for my project.
```

```text
Review my @nexload-sdk/payload-hooks integration against the optimization page. Identify the relevant source for each finding and one test for the highest-risk behavior.
```
