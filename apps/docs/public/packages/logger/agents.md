# logger — Agent usage

Configure a coding agent for @nexload-sdk/logger.

**Topic:** agents
**Package:** `@nexload-sdk/logger` v6.0.0
**Canonical page:** https://gecut.github.io/nexload-sdk/packages/logger/agents/
## Install matching skills

Install the skills whose triggers match the task.

### logger

[Trigger](https://github.com/gecut/nexload-sdk/blob/main/skills/logger/SKILL.md)

```text
MUST load before writing, changing or reviewing any log call, console.* call, catch block, job/worker, outbound HTTP call, route handler or observability code in a project using @nexload-sdk/logger. Decides if a log is needed, its level, event name and fields, and what never to log. Not for health or metrics endpoints.
```

```bash
npx skills add gecut/nexload-sdk --skill logger
```

## Project AGENTS.md

```markdown
Before adding, changing or reviewing any log call, console call, catch block, job/worker or outbound call, load the installed logger skill and follow its Decision flow. Use @nexload-sdk/logger for application and package logging. Never use console.* in package or app source.
```

## Package context

[Scoped Markdown bundle](/nexload-sdk/packages/logger/llms.txt).

## Prompts

```text
Correlate a request with its log events. Use @nexload-sdk/logger and logger. Inspect the installed version and show a minimal typed example for my project.
```

```text
Upgrade @nexload-sdk/logger from v5 to v6 in this project. Read references/migration-v5-v6.md of the logger skill, list the changes that apply here, and delete the workarounds that v6 no longer needs.
```

```text
Review my @nexload-sdk/logger integration against the optimization page. Identify the relevant source for each finding and one test for the highest-risk behavior.
```
