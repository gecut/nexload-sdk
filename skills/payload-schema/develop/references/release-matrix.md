# Release and compatibility evidence

## Discover live state

Before planning or claiming release coverage, inspect:

1. `packages/payload-schema/package.json` for current version, peers (`payload: >=3.95.0 <4.0.0`, `zod: >=4.6.0 <5.0.0`), scripts, files, and exports (`.` and `./payload`);
2. `CHANGELOG.md` and pending Changesets for released/pending impact;
3. `.github/workflows` for automation that actually exists;
4. compatibility helpers and fixtures for what they truly execute;
5. the lockfile for exact Payload-family versions.

Do not hard-code a bootstrap version or Changeset type. Choose release impact from the current version and actual public change. Do not publish or run version commands without explicit authorization.

## Current command meanings

```text
test            -> unit contracts on the dist that is there; turbo builds it first
test:types      -> public inference and compile-time failures
test:sqlite     -> the cases of tests/fixtures/cases.mjs on SQLite
test:postgres   -> the same cases on Postgres; skipped without PAYLOAD_SCHEMA_POSTGRES_URL
test:consumer   -> packed external consumer at configured current versions
test:compat     -> the same consumer at the lowest supported peer versions; not a complete version matrix
test:compat:latest -> the same consumer at the latest peer versions
```

Read scripts before relying on these summaries because repository behavior can change.

Run a suite with `pnpm exec turbo run <suite> --filter=@nexload-sdk/payload-schema`. The integration job of `.github/workflows/test.yml` also runs the SQLite and Postgres suites on the lowest Payload version of the peer range; `scripts/ci/set-payload-version.mjs` sets that version. Claim PR/main/tag/manual lanes only when a matching workflow file is present and inspected.

## Distribution proof

For a public or packaging change verify, as relevant:

- Pure ESM root runtime import and the exact public runtime export set (`defineEntity`, `field`, `defaultIdSchema`, `PayloadSchemaError`, `isPayloadSchemaError`);
- Browser bundle test: root entry bundles with esbuild `--platform=browser` with zero Node built-in or `payload` runtime imports, at most 40,000 bytes with gzip and 4,096 bytes of Zod locales;
- Compilation subpath `@nexload-sdk/payload-schema/payload` loads in Node/Payload config;
- Independent declaration compilation without workspace aliases;
- Payload config loading in an external consumer;
- `pnpm pack` contents and package size;
- Deep import rejection through package exports;
- `sideEffects: false`;
- Matched `payload` and every installed `@payloadcms/*` version;
- Supported minimum/current version lanes actually executed.

Report each lane as passed, failed, skipped, or absent. A current-version smoke does not prove the peer range. An orphan helper does not prove workflow coverage.

## Documentation and skill proof

When public behavior changes, update package README/site docs, regenerate LLM indexes, validate symbol coverage, and update both package skills/evals. Run package-scoped checks before workspace build/lint and separate unrelated baseline failures.
