# GEO and AEO: what a Payload + Next.js SEO layer should support

Research date: 2026-11-28. GEO (generative engine optimization) = being retrieved and cited by
AI answer systems (Google AI Overviews/AI Mode, ChatGPT search, Claude, Perplexity, Copilot).
AEO (answer engine optimization) = content shaped so an engine can lift a direct answer. Most
GEO/AEO material online is vendor marketing; this note separates first-party statements from
practitioner advice. Companion to [the SEO stack synthesis](2026-11-28-seo-stack-synthesis.md).

## First-party facts

| Source | Statement | Consequence for us |
|---|---|---|
| Google, [AI features and your website](https://developers.google.com/search/docs/appearance/ai-features) | A page needs only to be indexed and snippet-eligible. No extra technical requirement, no special schema, no AI text file | Classic SEO correctness is the GEO base for Google |
| Google, [generative AI controls](https://developers.google.com/search/docs/fundamentals/gen-ai-controls) | Controls are `Google-Extended` (training/grounding in Gemini), robots meta `nosnippet`, `data-nosnippet`, `max-snippet`, `noindex`, and a Search Console setting | Per-document snippet controls are the GEO lever on Google |
| Google, [optimization guide](https://developers.google.com/search/docs/fundamentals/ai-optimization-guide.md.txt) | SEO practice still applies; mass pages for fan-out queries fall under scaled content abuse | No "AI landing page" generator |
| Google, [updates](https://developers.google.com/search/updates) | FAQ rich results no longer shown; AI feature clicks counted under the "Web" search type | FAQ schema is not a display feature any more |
| OpenAI, [crawlers](https://developers.openai.com/api/docs/bots) | `OAI-SearchBot` = ChatGPT search inclusion; `GPTBot` = training; `ChatGPT-User` = user-triggered fetch (robots.txt may not apply); `OAI-AdsBot` = ad landing pages. Independent settings; published IP ranges | Robots policy must split search from training |
| OpenAI, [product discovery](https://openai.com/chatgpt/search-product-discovery/) | Merchants can help ChatGPT discover products | Product data quality (and later feeds) matters for shops |
| Anthropic, [crawler controls](https://support.claude.com/en/articles/8896518) | `ClaudeBot` = training; `Claude-SearchBot` = search index; `Claude-User` = user fetch. Blocking one does not block others. Honors `Crawl-delay`. No published IPs. Recognizes a machine-readable "no AI training" preference (dated 2026-10-30, still evolving) | Same split; watch the AI-preference standard |
| Bing, [grounding post](https://blogs.bing.com/search/February-2026/Elevating-the-Role-of-Grounding-on-the-AI-Web), [sitemaps + IndexNow](https://blogs.bing.com/webmaster/July-2025/Keeping-Content-Discoverable-with-Sitemaps-in-AI-Powered-Search), [AI Performance](https://blogs.bing.com/webmaster/February-2026/Introducing-AI-Performance-in-Bing-Webmaster-Tools-Public-Preview) | Webmaster guidelines now cover Copilot grounding and citations; sitemaps plus IndexNow keep content fresh; AI Performance report shows citations (no clicks) | IndexNow is a real freshness lever for Bing/Copilot (Google does not participate) |

## Practitioner consensus (not first-party, treat as hypotheses)

- Content must be in the initial HTML (AI crawlers often do not run JavaScript). Next.js server
  rendering covers this; tabs/accordions that load on click do not.
- Structured data must match the visible page and be in the initial HTML.
- Answer-first sections: a heading phrased as a question, a short direct answer right below it,
  tables for specs and comparisons.
- Entity consistency: one Organization with stable `@id` and `sameAs`, named authors with
  bylines, visible published and modified dates.
- Freshness: citations reportedly drop on stale content (vendor data, unverified). Real
  `dateModified` and `lastmod` matter; fake "updated today" dates are harmful.
- `llms.txt`: adoption about 8-10% of top domains; large log studies show it is almost never read
  by AI search bots ([Ahrefs](https://ahrefs.com/blog/llmstxt-study/),
  [SEOmator](https://seomator.com/blog/llms-txt-adoption)); Google says Search does not use it.
  Read mainly by coding agents, so useful only for developer/docs sites.

## Features this implies

Take:
1. **AI crawler policy in `robots.ts`**: named presets (`allow-all`, `search-only` = allow
   `OAI-SearchBot`, `Claude-SearchBot`, `PerplexityBot`, block `GPTBot`, `ClaudeBot`,
   `Google-Extended`, `Applebot-Extended`, `CCBot`; `block-all-ai`), editable in a site global.
2. **Snippet controls per document**: `nosnippet`, `max-snippet`, `max-image-preview`, and a way
   to mark `data-nosnippet` regions in rich text.
3. **Entity graph**: Organization/WebSite/Person (author) with stable `@id` and `sameAs`,
   `datePublished`/`dateModified` from real timestamps; Article `author` and `publisher` by `@id`.
4. **Truthful freshness**: `lastmod`, `dateModified` and visible "updated" dates from the same
   substantive-change timestamp, not from every save.
5. **IndexNow ping** after commit for published, indexable URL changes (Bing, Yandex, Naver,
   Seznam). Optional, key from env, off by default.
6. **Editorial AEO checks** (structural, language-neutral): question headings without an answer
   paragraph, missing summary, spec content not in a table, images without alt. Explainable
   issues, not a score.

Watch:
- Machine-readable AI-usage preference signals (Anthropic recognizes one; standard evolving).
- Product feeds for AI shopping surfaces (OpenAI product discovery, Merchant Center).
- Bing AI Performance / Search Console data sync (measurement phase).

Drop:
- `llms.txt` for shops and content sites (no measured effect; Google ignores it). Optional
  generator only if a docs-site consumer appears.
- "AI visibility score", AI-specific landing pages, FAQ schema as a display feature.
