# WordPress SEO plugin capabilities: evidence for Nexload

Research date: 2026-11-28. Scope: popular general-purpose SEO suites, their practical capabilities, and lessons for a Payload/Next.js product. This is research, not an implementation or an entitlement audit of every license. Sources are WordPress.org and first-party vendor/Google documentation. Vendor performance and ranking promises are not independently validated.

## Popularity: use the same metric

| Plugin | Active installation band observed | Primary source |
| --- | ---: | --- |
| Yoast SEO | 10+ million | [WordPress.org](https://wordpress.org/plugins/wordpress-seo/) |
| Rank Math | 4+ million | [WordPress.org](https://wordpress.org/plugins/seo-by-rank-math/) |
| All in One SEO / AIOSEO | 2+ million | [WordPress.org](https://wordpress.org/plugins/all-in-one-seo-pack/) |
| SEOPress | 300,000+ | [WordPress.org](https://wordpress.org/plugins/wp-seopress/) |
| The SEO Framework / TSF | 200,000+ | [WordPress.org](https://wordpress.org/plugins/autodescription/) |

These are displayed bands, not exact counts, market shares, or proof of quality. This is a selected comparison, not an exhaustive ranking of every SEO-tagged plugin. In particular, AIOSEO's own marketing says 3M+ owners while its directory field says 2M+ active installations; do not substitute the former for the latter. SEOPress likewise advertises 380k+ websites, a different figure from its directory band. [AIOSEO listing](https://wordpress.org/plugins/all-in-one-seo-pack/), [SEOPress product page](https://www.seopress.org/wordpress-seo-plugins/free/).

## Capability matrix

Legend: **F** = included in free baseline; **P** = paid tier or extension; **I** = external integration; **U** = not established in reviewed sources. U does not mean impossible or absent. Bundles and pricing change; see the qualifications below.

| Capability | Yoast | Rank Math | AIOSEO | SEOPress | TSF |
| --- | --- | --- | --- | --- | --- |
| Titles/descriptions, templates and overrides | F | F | F | F | F |
| Canonical and robots controls | F | F | F | F | F |
| Open Graph / social metadata | F | F | F | F | F |
| XML sitemap | F | F | F | F | F |
| Structured data | F; more P | F; advanced builder P | Basic F; advanced P | Advanced P | Core F; Articles/Local P |
| Search-result preview / editorial feedback | F | F | F TruSEO | F content analysis | F SEO Bar; Focus P |
| Internal link suggestions / orphan tooling | P | Basic F; advanced AI product | P Link Assistant | P suggestions | U |
| Redirects / 404 operations | P manager | F modules; advanced options P | Basic automatic redirects F; advanced manager/404 P | Basic per-document redirect; manager/404 P | Per-document redirect; central 404 manager U |
| Ecommerce | Separate WooCommerce product | Basic F; enhanced P | P advanced WooCommerce | P | Product-specific parity U |
| Local businesses / multiple locations | P bundled Local extension | Basic F; multiple locations P | P Local | P | P Local |
| News/video sitemaps | P bundled extensions | P | P | P | Articles P includes News; video U |
| Multilingual site integration | I | I | I | I | I |
| Analytics / Search Console | I Site Kit/Wincher | Integration; deeper reporting P | P Search Statistics | Tracking F; Search Console P; Insights separate | Cord/Monitor P |
| Generative AI tools | P | Separate AI offering/trial | Credit-based; plan-dependent | P with own key or credits | Not established |

Matrix sources, grouped by product:

- **Yoast:** automated metadata, canonical, sitemap, schema and editor checks are documented in its [directory description](https://wordpress.org/plugins/wordpress-seo/). Premium adds redirect management, internal-link suggestions, orphan workouts and AI drafts. Its current bundle includes Local, Video and News; WooCommerce is a distinct product. These are newer bundle facts, not the historical assumption that each extension must always be purchased separately. [Premium product](https://yoast.com/product/yoast-seo-premium-wordpress/).
- **Rank Math:** the [free plugin listing](https://wordpress.org/plugins/seo-by-rank-math/) documents schema, redirects, 404 monitoring, internal links, analytics integration, WooCommerce and translation integrations. Advanced schema, multiple locations, news/video sitemaps and expanded reporting are compared on the [Free versus Pro page](https://rankmath.com/free-vs-pro/). AI is marketed as separate Content AI, AI Link Genius and AI Visibility offerings; do not assume buying the SEO plugin grants unlimited AI usage. [Current offer](https://rankmath.com/offer/).
- **AIOSEO:** Lite covers core metadata/sitemaps; paid modules add advanced schema, Link Assistant, local SEO and richer operational tools. Current upgrade copy explicitly distinguishes Lite automatic redirects from paid advanced management/404 tracking. [Lite upgrade](https://aioseo.com/lite-upgrade/). Paid plans differ; availability is not a single Pro switch. [Plan matrix](https://aioseo.com/pricing/). Its listing also documents multilingual integrations, social metadata, canonical controls and TruSEO. [Directory description](https://wordpress.org/plugins/all-in-one-seo-pack/).
- **SEOPress:** Free supplies metadata/robots, XML/image/HTML sitemaps, social tags, keyword analysis and Analytics/Matomo tracking. [Free product](https://www.seopress.org/wordpress-seo-plugins/free/). PRO supplies richer schemas, local/WooCommerce support, breadcrumbs, redirects, 404/broken-link tooling, audits and Search Console. AI needs provider credentials or credits; it is not intrinsically cost-free. [PRO product](https://www.seopress.org/wordpress-seo-plugins/pro/). Internal suggestions use TF-IDF and are PRO. [Content-analysis feature](https://www.seopress.org/features/content-analysis/). Individual redirects are distinct from the PRO redirect manager; avoid treating both as identical capabilities. [REST metadata fields](https://www.seopress.org/support/guides/get-started-with-the-seopress-rest-api/), [redirect manager](https://www.seopress.org/features/301-redirects/).
- **TSF:** automatic metadata, canonical rules, social tags, sitemap and SEO Bar are core features. Current changelog documents per-author canonical/robots/301 controls and translation sitemap integrations. [Directory description/changelog](https://wordpress.org/plugins/autodescription/). Focus, Articles, Local, Monitor and Cord are paid extensions; Transport, AMP and Origin are free extensions. [Extension catalog](https://theseoframework.com/extensions/). Focus's documented inflection/synonym services cover selected languages, not arbitrary Persian NLP. [Plan/service details](https://theseoframework.com/pricing/).

## Headless/API findings

| Product | Verified integration surface | Qualification |
| --- | --- | --- |
| Yoast | REST output includes rendered head and structured JSON | Official API is read-only; frontend still renders the result. [API docs](https://developer.yoast.com/customization/apis/rest-api/) |
| Rank Math | `GET /wp-json/rankmath/v1/getHead?url=...` | Enable headless support. Returns complete head HTML, not individual canonical/title endpoints. [Headless guide](https://rankmath.com/kb/headless-cms-support/) |
| AIOSEO | `aioseo_head`, `aioseo_head_json`, `aioseo_meta_data` on WP REST routes; SEO data updates | Current docs explicitly say Lite and Pro. [REST docs](https://aioseo.com/docs/fetching-updating-aioseo-data-via-the-wordpress-rest-api/) |
| SEOPress | REST endpoints for metadata and content analysis | Endpoints document version/tier and capabilities; writes require appropriate post permissions. [REST guide](https://www.seopress.org/support/guides/get-started-with-the-seopress-rest-api/) |
| TSF | PHP/developer API advertised | Comparable standalone headless REST parity was not established; do not invent it. [Directory API link](https://wordpress.org/plugins/autodescription/) |

**AIOSEO source conflict:** its pricing page still lists REST under Plus, but current technical documentation says Lite and Pro. Its [official June 2026 announcement](https://www.youtube.com/watch?v=sLYQBnxFAnQ) dates free REST availability to 4.9.8. Prefer current technical documentation and verify installed version before integration. Do not repeat an outdated “REST requires Plus” comparison.

## Persian and multilingual are different requirements

Translated admin labels, localized SEO fields, hreflang and linguistic analysis are separate capabilities. A plugin supporting WPML does not imply a full Persian readability engine. Conversely, claiming Yoast has no Persian support would be wrong: its official language page lists Persian keyphrase recognition, word forms, readability and internal linking; individual checks differ by language. Any proposed Nexload advantage must be demonstrated against real Persian texts and specific checks, not assumed from English-centric marketing. [Yoast language support](https://yoast.com/features/languages/), [per-check availability](https://yoast.com/help/features-per-language/).

## Separate mechanisms, assistance and measurement

The following classification is a research synthesis, not a vendor guarantee:

1. **Search delivery:** final HTML metadata, canonical/robots, status codes, redirects, sitemap, localized URLs and accurate structured data. These need correct frontend execution, regardless of which CMS stores the settings.
2. **Editorial assistance:** previews, missing-field checks, keyphrase/readability heuristics, internal-link recommendations and AI drafts. A green score proves the tool's rules passed; it does not prove ranking improvement.
3. **Operations/measurement:** 404 triage, broken-link crawl, bulk edits, revisions, Search Console trends and conversion analytics. These need bounded data processing and actual site observation.

## Current search-engine limits vendors do not override

- Google documents that FAQ rich results are no longer shown and removed the feature documentation in 2026. A plugin still offering FAQ schema is not proof Google will display FAQ rich results. [Google documentation updates](https://developers.google.com/search/updates).
- Google's Indexing API only accepts eligible JobPosting or BroadcastEvent-in-VideoObject pages. A successful submission is not proof of indexing; its notification-status endpoint is not index-status inspection. Do not apply “instant indexing” marketing to every product/blog URL. [Indexing API guide](https://developers.google.com/search/apis/indexing-api/v3/using-api).
- Google says AI Overviews/AI Mode require no special AI file or new schema. `llms.txt`, AI-visibility products and AI-generated schema should not become a mandatory foundation or a promised ranking benefit. [Google AI guidance](https://developers.google.com/search/docs/appearance/ai-features).
- Not every 404 needs a redirect. Google's current guidance warns against redirecting removed URLs to the homepage. [November 2026 documentation update](https://developers.google.com/search/updates).

## Transferable product ideas

These are proposed directions, not existing Nexload APIs:

- Borrow TSF's automatic sane defaults, Yoast's actionable editor UX, Rank Math's redirect/404 workflow, AIOSEO's bulk operations/revisions, and SEOPress's composable developer surfaces.
- Build one correct publishing path first: CMS settings → normalized SEO document → rendered frontend output → inspection of the published URL.
- Prioritize ecommerce entities and actual price/availability updates over adding hundreds of schema labels.
- Make checks explain a concrete issue and corrective action. Keep factual output validation distinct from subjective writing suggestions.
- Add expensive crawling, analytics sync and AI assistance as optional background capabilities after site demand justifies them.
- Validate Persian normalization and analysis empirically; do not advertise universal readability or semantic accuracy without a test corpus.

Stack-specific ownership, reuse decisions and implementation phases belong in the companion Nexload synthesis.
