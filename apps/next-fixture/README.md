# next-fixture

A private Next.js app with `cacheComponents: true` and `partialPrefetching: true`. It uses the packages through their export maps, as a host does, and proves that their recipes build and work together.

```bash
pnpm exec turbo run test:app --filter=next-fixture
```

The suite builds the app once without any environment value, then starts it with `next start` and sends requests. It needs no network.

Files that hold a recipe of a package README are compared with it. Change both together.
