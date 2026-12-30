# Installation and compatibility

Package managers, supported versions, module format, and peer dependencies.

**Topic:** documentation
**Canonical page:** https://gecut.github.io/nexload-sdk/start/installation/
## Package managers

Install packages with pnpm, npm, yarn, or Bun. Install required peers in your application; optional peers are needed only for the integration that uses them.

## Supported versions

| Item | Supported range | Tested with | Why |
| --- | --- | --- | --- |
| Payload (`payload`, `@payloadcms/*`) | `>=3.95.0 <4.0.0` | 3.95.0, 3.97.0 | Before 3.95.0 a failed `COMMIT` looks like success |
| React (`react`, `react-dom`) | `~19.0.9 \|\| ~19.1.10 \|\| ~19.2.9 \|\| ^19.3.1` | 19.3.1 | The range that Payload accepts |
| Next.js (`next`) | `>=16.4.5 <17.0.0` | 16.5.3 | An earlier Next.js 16 is outside the range of Payload itself |
| Zod (`zod`) | `>=4.6.0 <5.0.0` | 4.6.7 | Zod 4.5 keeps the last parsed value of a recursive schema in memory |
| Node.js, packages with a Payload peer | `^22.23.5 \|\| ^24.22.3 \|\| >=26.13.1` | 22, 24 | The range of Payload |
| Node.js, all other packages | `>=22.12.0` | 22, 24 | The first Node.js 22 that loads ES modules with `require()` |
| Node.js, `eslint-config` | `^22.13.0 \|\| >=24` | 22, 24 | The range of ESLint 10 |
| ESLint, for `eslint-config` | `^10.4.0` | 10.17.0 | The presets use ESLint 10 and plugins made for it |
| TypeScript, for `typescript-config` | 5.5 or later | 5.9.3, 6.0.3 | The presets use `${configDir}` |

Recommended: Payload 3.97.0 or later, a security release, and Next.js 16.5.2 or later. Keep `payload` and every `@payloadcms/*` package on one exact version. Update the Node.js image first: Payload 3.94.0 and later does not install on an older patch of Node.js 24 when engines are checked.

## Module format

Every package is an ES module. `import` works everywhere. In a CommonJS service, `require("@nexload-sdk/logger")` loads the same module on the supported Node.js versions, so `import` and `require()` share one configuration. Import only the entry points in the `exports` of a package; paths inside `dist` are not public.

TypeScript finds the types under `moduleResolution` `Bundler`, `Node16` and `NodeNext`. The old `node` (`node10`) does not read `exports`.

## Peers and Node.js by package

This table reads the package manifests. Check each entry point for its runtime constraints.

| Package | Node.js | Peer dependencies |
| --- | --- | --- |
| @nexload-sdk/logger | `>=22.12.0` | None |
| @nexload-sdk/persian | `>=22.12.0` | `zod >=4.6.0 <5.0.0` (optional) |
| @nexload-sdk/healthcheck | `>=22.12.0` | None |
| @nexload-sdk/healthcheck-node | `>=22.12.0` | None |
| @nexload-sdk/healthcheck-bun | `>=22.12.0` | None |
| @nexload-sdk/healthcheck-next | `>=22.12.0` | None |
| @nexload-sdk/healthcheck-prometheus | `>=22.12.0` | None |
| @nexload-sdk/healthcheck-otel | `>=22.12.0` | None |
| @nexload-sdk/healthcheck-payload | `^22.23.5 \|\| ^24.22.3 \|\| >=26.13.1` | `payload >=3.95.0 <4.0.0` (optional) |
| @nexload-sdk/payload-fields | `^22.23.5 \|\| ^24.22.3 \|\| >=26.13.1` | `@nexload-sdk/payload-schema of the same release` (optional), `@payloadcms/ui >=3.95.0 <4.0.0`, `payload >=3.95.0 <4.0.0`, `react ~19.0.9 \|\| ~19.1.10 \|\| ~19.2.9 \|\| ^19.3.1`, `react-dom ~19.0.9 \|\| ~19.1.10 \|\| ~19.2.9 \|\| ^19.3.1`, `zod >=4.6.0 <5.0.0` (optional) |
| @nexload-sdk/payload-hooks | `^22.23.5 \|\| ^24.22.3 \|\| >=26.13.1` | `payload >=3.95.0 <4.0.0` |
| @nexload-sdk/payload-preset | `^22.23.5 \|\| ^24.22.3 \|\| >=26.13.1` | `payload >=3.95.0 <4.0.0`, `@payloadcms/translations >=3.95.0 <4.0.0`, `@payloadcms/ui >=3.95.0 <4.0.0`, `react ~19.0.9 \|\| ~19.1.10 \|\| ~19.2.9 \|\| ^19.3.1`, `react-dom ~19.0.9 \|\| ~19.1.10 \|\| ~19.2.9 \|\| ^19.3.1` |
| @nexload-sdk/payload-revalidate | `^22.23.5 \|\| ^24.22.3 \|\| >=26.13.1` | `payload >=3.95.0 <4.0.0`, `next >=16.4.5 <17.0.0` (optional) |
| @nexload-sdk/seo | `^22.23.5 \|\| ^24.22.3 \|\| >=26.13.1` | `next >=16.4.5 <17.0.0` (optional), `payload >=3.95.0 <4.0.0` (optional), `@payloadcms/plugin-seo >=3.95.0 <4.0.0` (optional) |
| @nexload-sdk/payload-editor | `^22.23.5 \|\| ^24.22.3 \|\| >=26.13.1` | `@payloadcms/richtext-lexical >=3.95.0 <4.0.0`, `payload >=3.95.0 <4.0.0` |
| @nexload-sdk/payload-schema | `^22.23.5 \|\| ^24.22.3 \|\| >=26.13.1` | `payload >=3.95.0 <4.0.0`, `zod >=4.6.0 <5.0.0` |
| @nexload-sdk/payload-operations | `^22.23.5 \|\| ^24.22.3 \|\| >=26.13.1` | `@payloadcms/sdk >=3.95.0 <4.0.0` (optional), `payload >=3.95.0 <4.0.0`, `zod >=4.6.0 <5.0.0` |
| @nexload-sdk/payment | `^22.23.5 \|\| ^24.22.3 \|\| >=26.13.1` | `@nexload-sdk/payload-hooks of the same release` (optional), `@payloadcms/ui >=3.95.0 <4.0.0` (optional), `payload >=3.95.0 <4.0.0` (optional), `react ~19.0.9 \|\| ~19.1.10 \|\| ~19.2.9 \|\| ^19.3.1` (optional), `zod >=4.6.0 <5.0.0` |
| @nexload-sdk/seal | `^22.23.5 \|\| ^24.22.3 \|\| >=26.13.1` | `@payloadcms/ui >=3.95.0 <4.0.0` (optional), `payload >=3.95.0 <4.0.0` (optional), `react ~19.0.9 \|\| ~19.1.10 \|\| ~19.2.9 \|\| ^19.3.1` (optional), `zod >=4.6.0 <5.0.0` (optional) |
| @nexload-sdk/sms | `^22.23.5 \|\| ^24.22.3 \|\| >=26.13.1` | `@payloadcms/ui >=3.95.0 <4.0.0` (optional), `payload >=3.95.0 <4.0.0` (optional), `react ~19.0.9 \|\| ~19.1.10 \|\| ~19.2.9 \|\| ^19.3.1` (optional), `zod >=4.6.0 <5.0.0` |
| @nexload-sdk/typescript-config | `>=22.12.0` | None |
| @nexload-sdk/eslint-config | `^22.13.0 \|\| >=24` | `eslint ^10.4.0` |
