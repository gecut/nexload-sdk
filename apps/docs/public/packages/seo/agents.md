# seo — Agent usage

Configure a coding agent for @nexload-sdk/seo.

**Topic:** agents
**Package:** `@nexload-sdk/seo` v1.0.0
**Canonical page:** https://gecut.github.io/nexload-sdk/packages/seo/agents/
## Install matching skills

Install the skills whose triggers match the task.

### seo

[Trigger](https://github.com/gecut/nexload-sdk/blob/main/skills/seo/SKILL.md)

```text
Use when adding or reviewing SEO in a Payload CMS + Next.js App Router project with @nexload-sdk/seo: page metadata, canonical URLs, Open Graph, JSON-LD (Product, Article, Organization, BreadcrumbList), sitemap.ts, robots.ts, AI crawler rules (GPTBot, ClaudeBot, OAI-SearchBot, PerplexityBot), noindex vs robots.txt, Persian or percent-encoded slugs, IRT/IRR prices in schema, a seo-settings admin screen, publishedAt/contentUpdatedAt freshness, or automatic redirects when a slug changes. Also use when a sitemap is empty because one source failed, a title template applies twice, or old URLs 404 after a rename. Do not use for cache revalidation (use payload-revalidate), Persian text normalization (use persian), or logging (use logger).
```

```bash
npx skills add gecut/nexload-sdk --skill seo
```

The `seo` skill covers the three-entry split (`.`, `./next`, `./payload`), CMS endpoints ownership (`overrideAccess: false` and published filters), `resolveSeo` metadata and JSON-LD rules, `createSitemap` fault isolation and pagination, `createRobots` AI crawler presets, `proxy.ts` 308 redirects with `toRedirectKey`, indexing vs crawling, Persian URL handling, v1 startup errors, and HTTP verification checks.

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
Review my @nexload-sdk/seo setup for Persian URLs, noindex vs robots.txt, and sitemap fault isolation. Check against the v1 startup errors and limits.
```
