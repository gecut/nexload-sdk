# Overview & Quick Start

Run side effects after the commit and audit Payload operations with structured log events.

**Topic:** overview
**Package:** `@nexload-sdk/payload-hooks` v3.2.0
**Canonical page:** https://gecut.github.io/nexload-sdk/packages/payload-hooks/
**Package:** `@nexload-sdk/payload-hooks`

**Workspace version:** `3.2.0`

After-commit callbacks, shared transactions and identifier-only audit logs for Payload CMS.

[npm](https://www.npmjs.com/package/@nexload-sdk/payload-hooks) · [Source](https://github.com/gecut/nexload-sdk/tree/main/packages/payload-hooks)

`runAfterCommit` runs a side effect, such as an SMS, a webhook or a cache call, only for data that the database kept. `withTransaction` saves several writes together or none of them. `auditPlugin` attaches log-only hooks to collections and globals. It stores no audit records and does not change fields.

## Installation

```bash
pnpm add @nexload-sdk/payload-hooks payload
```

## Quick Start

```ts
import { afterCommitPlugin, auditPlugin, runAfterCommit } from "@nexload-sdk/payload-hooks";

const plugins = [afterCommitPlugin(), auditPlugin()];

// Inside a collection hook:
afterChange: [
  ({ doc, req }) => {
    runAfterCommit(req, `sms:order:${doc.id}`, () => sms.enqueue(orderShipped(doc)));
  },
];
```

Audit entries of reads are off by default; auth is on for auth collections. See [guides](./guides/) for the table of outcomes, background callbacks, event names and options. Payload `>=3.95.0 <4.0.0` is a peer dependency; the hooks run in Node.js Payload configuration.

## Next steps

[Optimization](./optimization/)

[Agent usage](./agents/)
