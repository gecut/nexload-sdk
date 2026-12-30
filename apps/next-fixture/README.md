# next-fixture

A private Next.js app with `cacheComponents: true` and `partialPrefetching: true`. It uses the packages through their export maps, as a host does, and proves that their recipes build and work together.

```bash
pnpm exec turbo run test:app --filter=next-fixture
```

The suite builds the app once without any environment value, then starts it with `next start` and sends requests. It needs no network.

The last case of each group compares the files that hold a recipe with the README of the package. Change both together. `instrumentation.ts` is no copy: it does what the logger README and [Shutdown order](../../docs/architecture/SHUTDOWN.md) show, as far as an app without Payload can.
