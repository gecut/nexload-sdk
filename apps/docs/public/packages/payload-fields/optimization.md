# payload-fields — Optimization

Production choices for @nexload-sdk/payload-fields.

**Topic:** optimization
**Package:** `@nexload-sdk/payload-fields` v5.0.0
**Canonical page:** https://gecut.github.io/nexload-sdk/packages/payload-fields/optimization/
## Normalize strings before field hooks

Install `payloadFieldsPlugin()` when REST or Local API callers send money values as strings. It reads Persian digits and separators before Payload parses number fields, and refuses text that is not exactly one amount. Send `blockType` with each row of a `blocks` field, so that the plugin knows the fields of the row.

## Send integers from numeric clients

Pass minor-unit integers when the client already owns numeric conversion.

## Handle nested slug uniqueness

Automatic collision suffixes apply only to top-level slugs. For slugs inside arrays, groups, or named tabs, use `unique: false` to avoid relying on suffixing.

## Retry a create that lost its slug

An update that keeps its slug runs no query, and a create runs one. An import that creates documents with equal titles at the same moment can still get a `ValidationError` at the slug. Create such rows one after the other, or run a refused one again.

## Leave out the B-tree index of a long search key

A B-tree index does not speed up `like`, and on PostgreSQL it refuses a key over some 1,300 Persian characters. Set `index: false` on `searchKeyField` and add a `pg_trgm` index in a migration. See [Index on PostgreSQL](../guides/#index-on-postgresql).

## Order field plugins deliberately

The plugin sees collections and globals present when it runs. Place plugins that add money fields or dates before it, respecting its order of 900.

## Sources

[Package guidance](https://github.com/gecut/nexload-sdk/blob/main/packages/payload-fields/README.md) · [Implementation](https://github.com/gecut/nexload-sdk/blob/main/packages/payload-fields/src/index.ts). · [Matching skill](https://github.com/gecut/nexload-sdk/blob/main/skills/payload-fields/core/SKILL.md).
