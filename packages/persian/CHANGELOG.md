# @nexload-sdk/persian

## 1.1.0

### Minor Changes

- 19bc082: Add `escapeLikePattern`, `toSearchQuery`, and `toSearchIndexText` to `@nexload-sdk/persian/text` (and root re-exports), and fix `toSearchKey` to collapse whitespace and trim after diacritic removal and ZWNJ-to-space conversion.
  - **Rebuild stored keys:** Any stored search keys generated with the previous `toSearchKey` output (which could leave extra or leading/trailing spaces around ZWNJs) must be rebuilt.
  - **Postgres-only literal wildcards:** `toSearchQuery` and `escapeLikePattern` escape `\`, `%`, and `_` with `\`, which PostgreSQL treats as literal characters by default; SQLite has no default `ESCAPE` character, so literal-wildcard matching is Postgres-only.

## 1.0.0

### Major Changes

- f4c1346: First release: zero-dependency Persian and Iranian utilities (digits, text, mobile, identity, bank, money, Jalali date, relative time, provinces) with optional Zod 4 schemas under `./zod`.
