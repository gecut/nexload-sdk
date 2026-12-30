# seo — Agent usage

Configure a coding agent for @nexload-sdk/seo.

**Topic:** agents
**Package:** `@nexload-sdk/seo` v1.1.0
**Canonical page:** https://gecut.github.io/nexload-sdk/packages/seo/agents/
## Install matching skills

Install the skills whose triggers match the task.

### seo

[Trigger](https://github.com/gecut/nexload-sdk/blob/main/skills/seo/SKILL.md)

```text
Use when adding or reviewing SEO in Payload CMS + Next.js App Router with @nexload-sdk/seo: metadata, canonical URLs, Open Graph, JSON-LD, sitemap.ts, robots.ts and AI crawler rules, Persian slugs, IRT/IRR prices, the seo-settings global, freshness dates, slug-change redirects, an empty sitemap or a doubled title template.
```

```bash
npx skills add gecut/nexload-sdk --skill seo
```

The `seo` skill covers the three-entry split (`.`, `./next`, `./payload`), CMS endpoints ownership (`overrideAccess: false` and published filters), `resolveMetadata` and `resolveJsonLd`, `createSitemap` and what a failed source does, `createRobots` AI crawler presets, `proxy.ts` 308 redirects with `toRedirectKey`, routes that work with `cacheComponents`, indexing vs crawling, Persian URL handling, startup errors, the migration from version 1 to 2, and HTTP verification checks.

## Project AGENTS.md

```markdown
For @nexload-sdk/seo, load seo when its trigger matches. Read the package bundle and check public exports against the installed version before editing.
```

## Package context

[Scoped Markdown bundle](/nexload-sdk/packages/seo/llms.txt).

## Prompts

```text
Wire @nexload-sdk/seo for my posts collection, Payload /api/seo/* endpoints, and Next.js metadata, sitemap, robots, and proxy.ts using the seo skill.
```

```text
Upgrade @nexload-sdk/seo from version 1 to 2 with the migration reference of the seo skill. Include the migration of the redirects table, the script for publishedAt and the script for older redirects.
```

```text
Review my @nexload-sdk/seo setup for Persian URLs, noindex vs robots.txt, and what a failed sitemap source does. Check against the startup errors and limits.
```
