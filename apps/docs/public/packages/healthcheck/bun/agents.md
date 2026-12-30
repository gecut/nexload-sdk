# healthcheck-bun — Agent usage

Configure a coding agent for @nexload-sdk/healthcheck-bun.

**Topic:** agents
**Package:** `@nexload-sdk/healthcheck-bun` v3.1.0
**Canonical page:** https://gecut.github.io/nexload-sdk/packages/healthcheck/bun/agents/
## Install matching skills

Install the skills whose triggers match the task.

### healthcheck-bun

[Trigger](https://github.com/gecut/nexload-sdk/blob/main/skills/healthcheck/bun/SKILL.md)

```text
Use when wiring @nexload-sdk/healthcheck into a Bun service with @nexload-sdk/healthcheck-bun: bunRuntimeAdapter, bunRuntimeInfoCheck, bunServerMetricsCheck, createHealthRoute in Bun.serve, scope choice, shutdown, and what the Bun adapter knows of memory limits. Not for Node containers (healthcheck-container-resources) or Next.js routes.
```

```bash
npx skills add gecut/nexload-sdk --skill healthcheck-bun
```

### healthcheck-core

[Trigger](https://github.com/gecut/nexload-sdk/blob/main/skills/healthcheck/core/SKILL.md)

```text
Use when integrating or changing the runtime-neutral @nexload-sdk/healthcheck manager, scopes, aggregation, serialization, built-in checks, collectors, retries, timeouts, shutdown, or report contracts, or its /http routes on a server other than Next.js or Bun. Not for Next.js or Bun routes, exporter formatting, or one custom check in isolation.
```

```bash
npx skills add gecut/nexload-sdk --skill healthcheck-core
```

## Project AGENTS.md

```markdown
For @nexload-sdk/healthcheck-bun, load healthcheck-bun when its trigger matches. Read the package bundle and check public exports against the installed version before editing.
```

## Package context

[Scoped Markdown bundle](/nexload-sdk/packages/healthcheck/bun/llms.txt).

## Prompts

```text
Inspect a Bun server. Use @nexload-sdk/healthcheck-bun and healthcheck-bun. Inspect the installed version and show a minimal typed example for my project.
```

```text
Review my @nexload-sdk/healthcheck-bun integration against the optimization page. Identify the relevant source for each finding and one test for the highest-risk behavior.
```
