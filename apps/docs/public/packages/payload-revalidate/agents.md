# payload-revalidate — Agent usage

Configure a coding agent for @nexload-sdk/payload-revalidate.

**Topic:** agents
**Package:** `@nexload-sdk/payload-revalidate` v2.0.0
**Canonical page:** https://gecut.github.io/nexload-sdk/packages/payload-revalidate/agents/
## Install matching skills

Install the skills whose triggers match the task.

### payload-revalidate

[Trigger](https://github.com/gecut/nexload-sdk/blob/main/skills/payload-revalidate/SKILL.md)

```text
Use when wiring, reviewing, testing or debugging Payload CMS to Next.js cache revalidation with @nexload-sdk/payload-revalidate: createRevalidator, hooks(), globalHooks(), enqueue(), send(), flush(), tag, path and expire rules, removed pages that stay visible, createRevalidateHandler, signed vs allowUnsigned, isPublic, createTestRevalidator.
```

```bash
npx skills add gecut/nexload-sdk --skill payload-revalidate
```

## Project AGENTS.md

```markdown
For @nexload-sdk/payload-revalidate, load payload-revalidate when its trigger matches. Read the package bundle and check public exports against the installed version before editing.
```

## Package context

[Scoped Markdown bundle](/nexload-sdk/packages/payload-revalidate/llms.txt).

## Prompts

```text
Wire @nexload-sdk/payload-revalidate for my products collection and Next.js /api/revalidate route using payload-revalidate. Inspect the installed version and show a minimal typed example.
```

```text
Review my @nexload-sdk/payload-revalidate integration against the optimization page. Identify the relevant source for each finding and one test using createTestRevalidator.
```

```text
Upgrade @nexload-sdk/payload-revalidate from version 1 to 2 using payload-revalidate. Check the rules for shared tags that hold a bare ID or slug, pages with generateStaticParams, runAfterCommit callbacks that call send(), and own fakes of Revalidator.
```
