# Build, Lint & Release Lifecycle

This document defines the monorepo build pipeline, bundling mechanics, linting protocols, and release workflows for `nexload-sdk`.

---

## 1. Monorepo Architecture (`pnpm` + `Turborepo`)

The repository uses `pnpm` workspaces configured in `pnpm-workspace.yaml`:
```yaml
packages:
  - 'apps/*'
  - 'packages/**'
  - 'tools/*'
```

Task orchestration and caching are governed by `turbo.json`:
- **`build`:** runs the `esbuild.config.mjs` of each package, after the packages that it depends on.
- **`lint`:** ESLint across packages, tools and apps.
- **`test` and `test:*`:** need the build of the package. The scripts themselves do not build, so `pnpm -C packages/<name> test` uses the `dist` that is there.
- A test task gets only the environment variables that `turbo.json` lists for it.

### Core CLI Commands
```bash
# Build the entire monorepo
pnpm build

# Lint the entire monorepo
pnpm lint

# Build a single package quickly
pnpm -C packages/payload-operations build

# Lint a single package
pnpm -C packages/payload-operations lint

# Build and test a single package
pnpm exec turbo run test --filter=@nexload-sdk/payload-operations

# Other suites: test:types, test:tz, test:sqlite, test:integration, test:postgres, test:consumer, test:compat
pnpm exec turbo run test:types test:sqlite --filter=@nexload-sdk/payload-operations

# Build the Next.js fixture app with the packages, start it and test it. Needs no network
pnpm exec turbo run test:app --filter=next-fixture

# Rules of the repository: exports, peers, documented versions, CI steps
pnpm test:repo
```

---

## 2. Bundling Pipeline (`@nexload-sdk/bundler`)

Each publishable package contains an `esbuild.config.mjs` in its root:
```javascript
import { buildPackage } from "@nexload-sdk/bundler";

await buildPackage({
  entryPoints: ["src/index.ts", "src/payload/index.ts"],
  esbuild: { platform: "neutral" },
});
```

The options are in [`SHARED-TOOLS.md`](../packages/SHARED-TOOLS.md#1-nexload-sdkbundler).

### Output in `dist/`:
- `dist/index.js` and one file for each further entry (ESM only), with source maps
- `dist/internal/*.js` (code that several entries share)
- `dist/**/*.d.ts` (declarations, without declaration maps)

A compiler error fails the build and is printed.

> [!CAUTION]
> Never manually edit files in `dist/`. All changes must be authored in `src/` and compiled via the build command.

---

## 3. Releases & Versioning (Changesets)

Releases are managed using [Changesets](https://github.com/changesets/changesets).

### Creating a Changeset
When introducing a bug fix, new feature, or breaking change to any package:
```bash
pnpm changeset
```
1. Select which packages are modified.
2. Choose the semver bump level (`patch`, `minor`, or `major`).
3. Enter a concise summary of the change.
4. Commit the generated markdown file in `.changeset/`.

### Release Script
`pnpm cublish` is for the maintainer. It writes the versions, builds, tests, commits the regenerated files of `apps/docs` (they contain the versions), publishes and pushes. The commit comes before the publish step, so the release tags point at the state that is pushed.

### Versioning & Publishing Rules
- Do not manually edit version numbers in `package.json` files unless executing a release.
- **Autonomous Agent Safety Rule:** An AI agent must **never** execute `pnpm changeset publish` or publish packages to npm without explicit, unambiguous human user instruction.

---

## 4. Continuous Integration

### `.github/workflows/test.yml`

Runs on pushes to `main`, on pull requests, by hand, and every Monday. Every job restores the turbo cache of its Node version.

**`unit` (Node 22 and 24)**
1. Install, build and lint, without the docs site.
2. `pnpm skills:check` and `node scripts/audit-reasoning-skills.mjs`.
3. `pnpm test:repo`: the rules of the repository in `scripts/tests/`.
4. `test`, `test:types` and `test:tz` of all packages.
5. `test:app`: builds `apps/next-fixture` with `cacheComponents: true` and without any environment value, then tests the running server.

**`integration`** starts a `postgres:17` service and runs `test:sqlite`, `test:integration` and `test:postgres` of all packages.

| Node | Payload | When |
| --- | --- | --- |
| 22 and 24 | the version of the lockfile | always |
| 22 | 3.95.0, the lowest version of the peer range | always |
| 24 | the latest version | Mondays and by hand |

`scripts/ci/set-payload-version.mjs` writes the other Payload version into the catalog. The suites read ten variables: `PAYLOAD_DB_POSTGRES_URL`, `PAYLOAD_FIELDS_POSTGRES_URL`, `PAYLOAD_HOOKS_POSTGRES_URL`, `PAYLOAD_OPERATIONS_POSTGRES_URL`, `PAYLOAD_PRESET_POSTGRES_URL`, `PAYLOAD_REVALIDATE_POSTGRES_URL`, `PAYLOAD_SCHEMA_POSTGRES_URL`, `PAYMENT_POSTGRES_URL`, `SEO_POSTGRES_URL` and `SMS_POSTGRES_URL`. All of them may name the same database.

`payload-fields` and `seo` have fewer cases on Postgres than on SQLite. All other suites run every case on both.

**`consumer` (Node 22)** packs `payload-editor` and `payload-schema` and installs them in a new project: `test:consumer` with the versions of the repository, `test:compat` with the lowest peers, and on Mondays or by hand `test:compat:latest`.

### `.github/workflows/docs.yml`

Checks the generated files, builds the site and tests it in a browser. A new suite needs its task and variables in `turbo.json` and a step in a workflow; `scripts/tests/tasks.test.mjs` fails without them.
