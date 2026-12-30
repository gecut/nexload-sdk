# @nexload-sdk/lifecycle

A private package with tests only. It runs the built packages together, as an API process and a CMS process do: a health manager, the `sms` worker, `payload-operations` clients, the revalidator, and after-commit callbacks on a real Payload with SQLite. Nothing depends on it, so it adds no dependency cycle.

```bash
pnpm exec turbo run test:sqlite --filter=@nexload-sdk/lifecycle
```

- `test/growth.test.mjs`: 240 rounds of work leave no listener, timer, socket, object or memory behind.
- `test/shutdown.test.mjs`: one ordered shutdown ends within its limits, and the process then ends by itself. It also runs with a provider and a web app that never answer, with a CMS that is down, and on Bun when the `bun` command is there.

`test/fixture/process.mjs` runs the steps of [Shutdown order](../../docs/architecture/SHUTDOWN.md). Change both together. The tests need no network. A process that does not end is a failure here, so do not add `--test-force-exit`.
