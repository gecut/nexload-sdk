---
"@nexload-sdk/persian": minor
---

Add `escapeLikePattern`, `toSearchQuery`, and `toSearchIndexText` to `@nexload-sdk/persian/text` (and root re-exports), and fix `toSearchKey` to collapse whitespace and trim after diacritic removal and ZWNJ-to-space conversion.

- **Rebuild stored keys:** Any stored search keys generated with the previous `toSearchKey` output (which could leave extra or leading/trailing spaces around ZWNJs) must be rebuilt.
- **Postgres-only literal wildcards:** `toSearchQuery` and `escapeLikePattern` escape `\`, `%`, and `_` with `\`, which PostgreSQL treats as literal characters by default; SQLite has no default `ESCAPE` character, so literal-wildcard matching is Postgres-only.
