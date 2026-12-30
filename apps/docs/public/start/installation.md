# Installation and compatibility

Package managers, module formats, and peer dependencies.

**Topic:** documentation
**Canonical page:** https://gecut.github.io/nexload-sdk/start/installation/
## Package managers

Install packages with pnpm, npm, yarn, or Bun. Install required peers in your application; optional peers are needed only for the integration that uses them.

## Module formats and peer dependencies

This matrix reads package manifests. ESM-only packages require an ESM-compatible project; packages listing both formats expose a CommonJS entry as well. Check individual subpath exports for their runtime constraints.

| Package | Module format | Peer dependencies |
| --- | --- | --- |
| @nexload-sdk/logger | ESM only | None |
| @nexload-sdk/persian | ESM only | `zod >=4.6.0 <5.0.0` (optional) |
| @nexload-sdk/healthcheck | ESM only | None |
| @nexload-sdk/healthcheck-node | ESM only | None |
| @nexload-sdk/healthcheck-bun | ESM only | None |
| @nexload-sdk/healthcheck-next | ESM only | None |
| @nexload-sdk/healthcheck-prometheus | ESM only | None |
| @nexload-sdk/healthcheck-otel | ESM only | None |
| @nexload-sdk/healthcheck-payload | ESM only | `payload >=3.95.0 <4.0.0` (optional) |
| @nexload-sdk/payload-fields | ESM only | `@nexload-sdk/payload-schema workspace:^` (optional), `@payloadcms/ui >=3.95.0 <4.0.0`, `payload >=3.95.0 <4.0.0`, `react ~19.0.9 \|\| ~19.1.10 \|\| ~19.2.9 \|\| ^19.3.1`, `react-dom ~19.0.9 \|\| ~19.1.10 \|\| ~19.2.9 \|\| ^19.3.1`, `zod >=4.6.0 <5.0.0` (optional) |
| @nexload-sdk/payload-hooks | ESM only | `payload >=3.95.0 <4.0.0` |
| @nexload-sdk/payload-preset | ESM only | `payload >=3.95.0 <4.0.0`, `@payloadcms/translations >=3.95.0 <4.0.0`, `@payloadcms/ui >=3.95.0 <4.0.0`, `react ~19.0.9 \|\| ~19.1.10 \|\| ~19.2.9 \|\| ^19.3.1`, `react-dom ~19.0.9 \|\| ~19.1.10 \|\| ~19.2.9 \|\| ^19.3.1` |
| @nexload-sdk/payload-revalidate | ESM only | `payload >=3.95.0 <4.0.0`, `next >=16.4.5 <17.0.0` (optional) |
| @nexload-sdk/seo | ESM only | `next >=16.4.5 <17.0.0` (optional), `payload >=3.95.0 <4.0.0` (optional), `@payloadcms/plugin-seo >=3.95.0 <4.0.0` (optional) |
| @nexload-sdk/payload-editor | ESM only | `@payloadcms/richtext-lexical >=3.95.0 <4.0.0`, `payload >=3.95.0 <4.0.0` |
| @nexload-sdk/payload-schema | ESM only | `payload >=3.95.0 <4.0.0`, `zod >=4.6.0 <5.0.0` |
| @nexload-sdk/payload-operations | ESM only | `@payloadcms/sdk >=3.95.0 <4.0.0` (optional), `payload >=3.95.0 <4.0.0`, `zod >=4.6.0 <5.0.0` |
| @nexload-sdk/payment | ESM only | `@nexload-sdk/payload-hooks workspace:^` (optional), `@payloadcms/ui >=3.95.0 <4.0.0` (optional), `payload >=3.95.0 <4.0.0` (optional), `react ~19.0.9 \|\| ~19.1.10 \|\| ~19.2.9 \|\| ^19.3.1` (optional), `zod >=4.6.0 <5.0.0` |
| @nexload-sdk/seal | ESM only | `@payloadcms/ui >=3.95.0 <4.0.0` (optional), `payload >=3.95.0 <4.0.0` (optional), `react ~19.0.9 \|\| ~19.1.10 \|\| ~19.2.9 \|\| ^19.3.1` (optional), `zod >=4.6.0 <5.0.0` (optional) |
| @nexload-sdk/sms | ESM only | `@payloadcms/ui >=3.95.0 <4.0.0` (optional), `payload >=3.95.0 <4.0.0` (optional), `react ~19.0.9 \|\| ~19.1.10 \|\| ~19.2.9 \|\| ^19.3.1` (optional), `zod >=4.6.0 <5.0.0` |
| @nexload-sdk/typescript-config | See package exports | None |
| @nexload-sdk/eslint-config | ESM only | `eslint ^10.4.0` |
