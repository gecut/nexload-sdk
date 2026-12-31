# @nexload-sdk/payload-revalidate

## 2.0.0

### Major Changes

- 0c0011f: Ship ES modules only. The CommonJS builds are gone.

  |                                      | Before                                                        | After                                                                                                                |
  | ------------------------------------ | ------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------- |
  | Files                                | `dist/index.mjs` and `dist/index.cjs`                         | `dist/index.js`                                                                                                      |
  | `require("@nexload-sdk/logger")`     | loads the CommonJS build                                      | loads the ES module, on Node.js 22.12 or later                                                                       |
  | Node.js                              | not stated; `persian` `>=20`, `payload-revalidate` `>=20.9.0` | `>=22.12.0`; `healthcheck-payload`, `payload-hooks` and `payload-revalidate` `^22.23.5 \|\| ^24.22.3 \|\| >=26.13.1` |
  | `zod` for `@nexload-sdk/persian/zod` | `>=4.1.0 <5.0.0`                                              | `>=4.6.0 <5.0.0`                                                                                                     |

  What to do:

  - Update the Node.js image. An `import` needs no other change, and neither does a `require()` of an entry point.
  - A path into `dist`, for example in a bundler alias or a patch file, now ends in `.js`. Prefer the entry points of the package.
  - A tool that cannot load an ES module with `require()`, for example Jest without its ES module mode, needs a setting that transforms or imports these packages.
  - TypeScript reads the types under `moduleResolution` `Bundler`, `Node16` or `NodeNext`. The packages have no `main` and no top-level `types` any more, so the old `node` resolution does not find them.

  The declarations now resolve under NodeNext, for `import` and for `require()`. Entry points of one package share their code, so their module state exists once, and the packages are marked free of side effects, so a bundler drops an import that you do not use. The packages no longer ship declaration maps, which pointed to sources that are not in the package.

- 0c0011f: Move to the current platform: Payload 3.95, Next.js 16.4.5, Zod 4.6 and current Node.js patches. This 0.x minor contains breaking changes for `payment`, `seal` and `sms`.

  Update the Node.js image first. Then update Payload, Next.js, React and Zod together with these packages.

  | Range                                | Before                                                                         | After                                             |
  | ------------------------------------ | ------------------------------------------------------------------------------ | ------------------------------------------------- |
  | `payload`, `@payloadcms/*`           | `>=3.85.0 <4.0.0`; `payload-editor` `>=3.68.5 <4`; `healthcheck-payload` `>=3` | `>=3.95.0 <4.0.0`                                 |
  | `react`, `react-dom`                 | `^19.0.1 \|\| ^19.1.2 \|\| ^19.2.1`                                            | `~19.0.9 \|\| ~19.1.10 \|\| ~19.2.9 \|\| ^19.3.1` |
  | `next` (`seo`, `payload-revalidate`) | `>=16.0.0 <17`                                                                 | `>=16.4.5 <17.0.0`                                |
  | `zod`                                | `>=4.1.0 <5.0.0`; `payment`, `seal`, `sms` `>=4.2.0 <5.0.0`                    | `>=4.6.0 <5.0.0`                                  |
  | Node.js                              | `>=20.9.0`, or not stated                                                      | `^22.23.5 \|\| ^24.22.3 \|\| >=26.13.1`           |

  Each package has only the ranges of the peers that it uses. The reasons: before Payload 3.95.0 a failed `COMMIT` looks like success, an earlier Next.js 16 is outside the range of Payload itself, and Zod 4.5 keeps the last parsed value of a recursive schema in memory. Payload 3.97.0 and Next.js 16.5.2 or later are recommended.

  **`payload-fields` with `payload-schema`.** Before, the optional peer was `>=3.0.0`. Now it is `^4.0.0`: `payload-fields` 5 works with `payload-schema` 4, the two majors of this release. Update both packages together.

  **`payment` with `payload-hooks`.** Before, the optional peer was `^3.2.0`. Now it is `^4.0.0`, so `payload-hooks` 3 gives a peer conflict. Update both packages together.

  **`payment` and `sms` with `payload-operations`.** An application that builds its client with `createOperationsClient` updates `@nexload-sdk/payload-operations` to 3 in the same step. Version 2 refuses the new contracts when the client is created, with `Invalid operation leaf: payment.listMethods.async` or `sms.claimMessages.async`. `payload-operations` is a normal dependency of both packages, not a peer, so the package manager installs a second copy and does not warn.

  **`payload-fields` and the calendar.** The Persian calendar comes from `@daypicker/persian` 10 and `react-day-picker` 10. Before, `react-day-picker/persian` of version 9. An application that uses the calendar itself changes the import:

  ```ts
  import { DayPicker } from "react-day-picker/persian"; // before
  import { DayPicker } from "@daypicker/persian"; // after
  ```

  **Localized numbers.** Payload 3.90 and later refuses an update with `locale: "all"` in a collection that has a localized number field, `moneyField` included, also when the save does not touch the field. Write one locale at a time:

  ```ts
  // before
  await payload.update({
    collection,
    id,
    data: { price: { fa: 7, en: 8 } },
    locale: "all",
  });
  // after
  await payload.update({ collection, id, data: { price: 7 }, locale: "fa" });
  await payload.update({ collection, id, data: { price: 8 }, locale: "en" });
  ```

  **`payload-editor` collections.** Payload 3.90 and later enforces `allowedCollections` of `upload` and `relationship` on the server. A save that holds a node of another collection is refused, and such a node is not populated. Before you narrow the list, move or remove the nodes of the collections that leave it.

  **`payload-editor` and Lexical.** Payload 3.90 moved Lexical from 0.41 to 0.50. Import Lexical in your own `extendFeatures` through `@payloadcms/richtext-lexical/lexical/*`, not from `lexical` or `@lexical/*`.

  The packages no longer ship declaration maps, which pointed to sources that are not in the package.

- 0c5da53: No committed change is lost while the web app restarts, and a slow web app never holds up a save.

  |                                                                    | Before                                                                         | After                                                                                    |
  | ------------------------------------------------------------------ | ------------------------------------------------------------------------------ | ---------------------------------------------------------------------------------------- |
  | Requests                                                           | One for each transaction, many at a time                                       | One at a time for each revalidator. Changes that arrive meanwhile are merged             |
  | `collection` and `id` in a log entry                               | Of the document                                                                | Only when they are equal for all changes in the request                                  |
  | Hooks when the web app is down                                     | Gave up after three attempts, in less than 1 s when the connection was refused | Keep trying for 60 s. `retryForMs: 0` gives the old end                                  |
  | Pause between attempts                                             | Doubled without a limit                                                        | At most 5 s, plus up to 100 ms                                                           |
  | `flush()`                                                          | `Promise<void>`                                                                | `flush({ timeoutMs }): Promise<boolean>`. `false` means that something was not delivered |
  | Batch with `afterCommitPlugin()`                                   | One for each request object                                                    | One for each transaction                                                                 |
  | Two copies of the package in one transaction                       | One could replace the batch of the other                                       | Each sends its own                                                                       |
  | `timeoutMs` above 2147483647                                       | Accepted, and the requests failed                                              | `TypeError`                                                                              |
  | `url` that is not `http` or `https`, or has a username or password | Accepted. Each request failed on Node.js, and the log entry had the whole URL  | `TypeError` at creation, without the value                                               |
  | Own fake of `Revalidator`                                          | `hooks`, `globalHooks`, `send`, `flush`                                        | Also needs `enqueue`, and `flush` gives a boolean. Or use `createTestRevalidator()`      |

  **Raw SQL.** The new method `enqueue(req, targets)` adds targets to the batch of the transaction. Use it in place of a request from an after-commit callback:

  ```ts
  runAfterCommit(req, `stock:${id}`, () => revalidator.send({ tags })); // before: the commit waits for the request
  revalidator.enqueue(req, { tags }); // after
  ```

  **Scripts and shutdown.** A script that never calls `flush()` stays alive for up to about 60 s when the web app is down. After a `flush({ timeoutMs })` that gave up it can end. Check the result:

  ```ts
  await revalidator.flush(); // before
  const isDelivered = await revalidator.flush({ timeoutMs: 20_000 }); // after
  ```

  `flushAfterCommit()` of `payload-hooks` does not wait for these requests.

  **Update together with `payload-hooks`, `payload-preset` and `payment`.** All of them must use the same major of `payload-hooks`.

  At most 50,000 targets wait. Above that the oldest are dropped, with the warning `revalidate.batch.dropped` and `reason: "queue_full"`. The same event has `reason: "transaction_open"` when a transaction without the plugin stays open for more than 5 s. `send()` works as before: at once, with `retries` alone.

  The trace ID of a change survives the merge. A request carries the first one, and its log entries list up to 10 in `traceIds`. A trace ID that cannot be a header value no longer makes the request fail.

- 0c5da53: A document that is deleted, unpublished, trashed or renamed leaves its old URL on the next request, when the tags of its page hold its `id` or `slug`. Before, the old page could stay until the cache time ended. Localized slugs need tags with the `id`, tags from other fields need a rule, and prebuilt pages need a setting: all are below.

  |                                                 | Before                                    | After                                                                                                                                        |
  | ----------------------------------------------- | ----------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------- |
  | Removed document, or the old URL after a rename | Stayed until its `revalidate` time        | Gone on the next request, which waits for the new page. For a slug from `generateStaticParams` it depends on `partialPrefetching`, see below |
  | Tags in the receiver                            | `revalidateTag(tag, "max")` for every tag | `{ expire: 0 }` for the tags that expire, `"max"` for the others                                                                             |
  | `/shop/[slug]` without a `type`                 | Was sent and did nothing                  | Dropped with a warning in a hook, `TypeError` in `send()`                                                                                    |

  These tags expire without a rule: the ones that name the `id` or `slug` of a removed document, or the `id` or old slug of a renamed one. `product:12` names `12`, and `product:121` does not. All others stay on `"max"`.

  **Check your localized slugs.** A rule gets the slug of the request locale only, but a publish over a draft and the restore of a version can change the slugs of all locales. Tags with the `id` expire then, and tags with the slug of another locale do not. Build the tags of all locales from the `id`: ``locales.map((locale) => `product:${locale}:${doc.id}`)``.

  **Check your shared tags.** A tag such as `tenant:1:catalog` names the ID `1`. It expires when document `1` is deleted or renamed, and the next visitor of each page with that tag waits. Join such parts: `tenant1:catalog`.

  **Check the source of your URLs.** If a tag comes from another field than `id` or `slug`, name it in the new rule `expire`:

  ```ts
  // before
  revalidator.hooks("products", { tags: ({ doc }) => [`item:${doc.code}`] });
  // after
  revalidator.hooks("products", {
    tags: ({ doc }) => [`item:${doc.code}`],
    // Covers a removed product and a changed code. The next visitor then waits at each change.
    expire: ({ doc }) => [`item:${doc.code}`],
  });
  ```

  **Add a `type` to a route pattern:**

  ```ts
  paths: ["/shop/[slug]"]; // before
  paths: [{ path: "/shop/[slug]", type: "page" }]; // after
  ```

  **Deploy order: either order works, web first is better.** An old CMS with a new web app works as before. A new CMS with an old web app works too: the old receiver ignores the new field `expire`, so a removed page stays until its cache time ends. The new behaviour starts when both sides run the new version, and each side can be rolled back alone.

  **One step has an order, for pages with `generateStaticParams`.** With `cacheComponents: true`, a prebuilt page that reads `params` inside `<Suspense>` keeps its build content after an `expire` when `partialPrefetching` is unset. With version 1 it was old for one more read. If your web app has such pages, do one of the two before the new CMS version starts to send `expire`:

  - Deploy the web app with `partialPrefetching: true` in `next.config`. The old page is then shown at most once.
  - Or leave the option unset, and let the rules of the new CMS version return the typed pattern next to the tag: `paths: [{ path: "/product/[slug]", type: "page" }]`.

  Do not combine the two. The typed pattern with `partialPrefetching: true` gives HTTP 500 on a page that reads `params` at the top. The section "Prebuilt pages" in the README has the measured results.

  New:

  - `Rules.expire` and `Targets.expire` name more tags to expire at once, such as a price. They add to the default.
  - `ctx.removed` is `true` when no version of the document is public after the write.
  - The receiver remembers the last 1,000 expired tags of the process, because a later `"max"` on the same tag would show the old entry again.
  - The answer of the receiver lists the expired tags, and its log entries have `expireCount`. New reasons for a `400`: `invalid_expire` and `unreadable_body`. A body that fails while it is read no longer throws out of the handler.

- fd89670: The documented receiver route and sender file no longer stop `next build` when the build environment has no `WEB_REVALIDATION_SECRET`. `next build` loads each route file, and with it the Payload config. The package code is the same, so change both files.

  The route of your web app, because `createRevalidateHandler` throws without a secret:

  ```ts
  // before: app/api/revalidate/route.ts
  import { createRevalidateHandler } from "@nexload-sdk/payload-revalidate/next";

  export const POST = createRevalidateHandler({
    secret: process.env.WEB_REVALIDATION_SECRET!,
  });
  ```

  ```ts
  // after
  import { createRevalidateHandler } from "@nexload-sdk/payload-revalidate/next";

  let handler: ReturnType<typeof createRevalidateHandler> | undefined;

  // `next build` loads this file, so the secret is read when the first request comes.
  export async function POST(request: Request): Promise<Response> {
    const secret = process.env.WEB_REVALIDATION_SECRET;

    if (!secret) throw new Error("WEB_REVALIDATION_SECRET is required");

    handler ??= createRevalidateHandler({ secret });

    return handler(request);
  }
  ```

  A server without the secret answers `500` and changes nothing. There is nothing to change in a route that already reads the secret in the request, or that uses `allowUnsigned: true`.

  The sender file of your CMS, because it throws without the secret and `createRevalidator` throws without a `url`:

  ```ts
  // before: lib/revalidator.ts
  import { createRevalidator } from "@nexload-sdk/payload-revalidate";

  const secret = process.env.WEB_REVALIDATION_SECRET;
  if (!secret) {
    throw new Error("WEB_REVALIDATION_SECRET is required");
  }

  export const revalidator = createRevalidator({
    url: process.env.WEB_URL,
    secret,
  });
  ```

  ```ts
  // after
  import {
    createRevalidator,
    type Revalidator,
  } from "@nexload-sdk/payload-revalidate";

  // `next build` of the CMS loads this file too, and needs no secret or URL.
  const isBuild = process.env.NEXT_PHASE === "phase-production-build";
  const secret = process.env.WEB_REVALIDATION_SECRET;

  if (!secret && !isBuild)
    throw new Error("WEB_REVALIDATION_SECRET is required");

  // Next.js gives `instrumentation.ts` a copy of this file of its own. Both copies use one sender, so a `flush()` there waits
  // for the changes that the routes saved.
  const shared = globalThis as { revalidator?: Revalidator };

  export const revalidator = (shared.revalidator ??= createRevalidator({
    enabled: !isBuild,
    url: process.env.WEB_URL,
    secret,
  }));
  ```

  A CMS server without the secret still throws. When your CMS build has both values or already skips this check, only the line with `globalThis` is new. It matters when `instrumentation.ts` flushes the revalidator at the shutdown: before, it flushed a copy of its own, got `true` at once, and the changes that still waited were lost. With several revalidators, give each one a name of its own on `globalThis`.

- 960a0d4: A process can end by itself after a `flush()` that gave up.

  |                                                                                 | Before                                                                                   | After                                                                                                                        |
  | ------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------- |
  | `flush({ timeoutMs })` gave `false` at its limit, and the web app is still down | The process stayed for up to about 60 s, longer than the usual grace time of a container | The process can end. What still waits is lost with it                                                                        |
  | The process goes on after that                                                  | It kept trying                                                                           | The same, and the next change keeps the process alive again. A change whose transaction was still open at the limit does not |
  | A script that never calls `flush()`                                             | It stayed until all was delivered or given up                                            | The same                                                                                                                     |

  A shutdown no longer needs `process.exit()` because of this package:

  ```ts
  // before
  await revalidator.flush({ timeoutMs: 5_000 });
  await payload.destroy();
  process.exit(0);
  ```

  ```ts
  // after
  const isDelivered = await revalidator.flush({ timeoutMs: 5_000 }); // false: these pages keep their old content for now
  await payload.destroy();
  ```

  A script that must deliver every change gives `flush()` a longer limit.

- 0c5da53: The hooks find the right public document after drafts, restores and renames, and a save fails loudly when they cannot.

  |                                           | Before                                                      | After                                           |
  | ----------------------------------------- | ----------------------------------------------------------- | ----------------------------------------------- |
  | A read of the hook fails in a transaction | Logged, and the save reported success although it was lost  | The save fails with the original error          |
  | Draft save of an unpublished document     | Sent its old targets each time                              | Sends nothing                                   |
  | Published version after a restore         | Could be the wrong one                                      | The one that went live last                     |
  | Restored version of a collection          | Rules got localized fields as an object of all locales      | Rules get the request locale (top-level fields) |
  | Restored version of a global              | Sent nothing                                                | Sends the targets of the document               |
  | Own `isPublic` that accepts a draft       | The slug of the last public version was not sent            | It is sent                                      |
  | Request after the hook                    | Locale, fallback locale, context and depth could be changed | Unchanged                                       |
  | `createTestRevalidator().calls`           | `{ tags, paths }`                                           | Also `expire` after a removal or a rename       |

  **Tests** that compare a whole batch need the new field:

  ```ts
  assert.deepEqual(calls, [{ tags: ["product:12"], paths: [] }]); // before, after a delete
  assert.deepEqual(calls, [
    { tags: ["product:12"], paths: [], expire: ["product:12"] },
  ]); // after
  ```

  **Callers that save with `select`** give the hook only the selected fields. Put `_status`, `deletedAt`, `updatedAt`, `slug` and the fields that your rules read in `forceSelect` of the collection. The new warning `revalidate.document.stripped` names a missing `_status` or `slug`.

  The new warning `revalidate.version.pruned` says that the version history is full and has no older published version, so old tags can be missing. Set `maxPerDoc` well above the number of drafts that you save between two publishes.

  An autosave costs fewer and smaller reads: the hook reads only the status and time of the main row.

### Patch Changes

- Updated dependencies [4394120]
- Updated dependencies [4394120]
- Updated dependencies [4394120]
- Updated dependencies [0c0011f]
- Updated dependencies [0c0011f]
- Updated dependencies [19defa5]
- Updated dependencies [19defa5]
  - @nexload-sdk/logger@6.0.0
  - @nexload-sdk/payload-hooks@4.0.0

## 1.1.0

### Minor Changes

- Minor release of all published packages: ship the bundled agent skills and the nexload way doctrine.

### Patch Changes

- 20a52f0: Ship the agent skills that document each package inside its published tarball, under `skills/<skill-name>/SKILL.md`, so the skill always matches the installed version. The README of each package lists its skills.
- Updated dependencies
- Updated dependencies [20a52f0]
  - @nexload-sdk/logger@5.1.0
  - @nexload-sdk/payload-hooks@3.2.0

## 1.0.0

### Major Changes

- First stable release (1.0.0).

### Minor Changes

- e3aa140: When `afterCommitPlugin()` from `@nexload-sdk/payload-hooks` is installed, batches are sent exactly on transaction commit, never after a rollback, and the 5-second transaction wait cap no longer applies. Without the plugin, the existing polling behaviour is unchanged.
- 6bb43d6: Initial release: per-transaction Payload CMS cache revalidation hooks and Next.js App Router receiver.

### Patch Changes

- 92e8c29: Add license metadata (MIT) and repository info to the packages that lacked it. Healthcheck adapters now accept compatible core versions through a caret range instead of an exact pin.
- Updated dependencies [9349709]
- Updated dependencies [92e8c29]
- Updated dependencies [58274e5]
- Updated dependencies [4eae452]
- Updated dependencies [e3aa140]
  - @nexload-sdk/logger@5.0.1
  - @nexload-sdk/payload-hooks@3.1.0
