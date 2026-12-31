# @nexload-sdk/sms

## 0.2.0

### Minor Changes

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

- a0cce26: Queue a message once for each event, and delete old messages. This 0.x minor contains a breaking change.

  | Break                   | Before                                          | After                                                                                                                                                 |
  | ----------------------- | ----------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------- |
  | Type `EnqueueSmsResult` | `queued: true`, or `reason: "invalid-receptor"` | a third member, `{ queued: false, reason: "duplicate", id }`. It comes only from calls with a key, but an exhaustive check on `reason` must handle it |

  **Idempotency key.** A hook or a job that can run twice gives a key. The second call queues nothing, and its transaction stays usable:

  ```ts
  const result = await enqueueSms(
    req,
    { template, to, tokens },
    { idempotencyKey: `order:${order.id}:created` },
  );
  // { queued: false, reason: "duplicate", id } when a message with this key exists
  ```

  A key has 1 to 200 characters and is taken as long as its message exists, also when that message failed. The content is not compared. A rollback frees the key. Hooks that a host added to `sms-messages` do not run for a message with a key, and neither do Payload's field defaults and validation. The key is a new column with a unique index, `null` in existing rows; see the database list of this release.

  **Retention.** Nothing is deleted by default. Set the times and call `purgeSmsMessages` from a job of the host:

  ```ts
  smsPlugin({
    /* ... */ retention: { sentMs: 30 * 86_400_000, failedMs: 90 * 86_400_000 },
  });

  let result;
  do result = await purgeSmsMessages(req);
  while (result.more);
  ```

  It deletes `sent` and `failed` messages by their last change, at most 10,000 for each call. A host that counts messages keeps at least the window of that count.

  **Operations.** `smsPlugin` passes `onSettled` and `logFailures` on to `createPayloadEndpoints`, so a host can observe the SMS operations.

- a0cce26: Keep the working SMS provider when another one cannot take its place. This 0.x minor contains breaking changes.

  | Break                                                                                          | Before                                                   | After                                                                                                       |
  | ---------------------------------------------------------------------------------------------- | -------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------- |
  | Activate a provider without credentials, or change the type of the active one without new ones | accepted, and the working provider was switched off      | refused, 422 `INVALID_CREDENTIALS`; give `credentialsInput` in the same write                               |
  | Copy of a provider                                                                             | active like its source, without credentials              | the panel offers no copy; a host that allows it gets an inactive one                                        |
  | One update call that reaches several providers and would activate one                          | accepted, and could leave no provider active             | refused, 409 `INVALID_TRANSITION`; activate one provider by id                                              |
  | Refused write of `sms-providers`                                                               | `SmsError`; the panel showed 500 "Something went wrong." | Payload `APIError` 422 or 409 with a readable text; the `SmsError` is `error.cause`                         |
  | `isSmsError(error)`, `instanceof SmsError`                                                     | checked the name and the code                            | check a brand and the code. An error of an older installed copy has no brand, so update all copies together |
  | `instanceof` a subclass of `SmsError`                                                          | true for every `SmsError`                                | true only for errors of that subclass                                                                       |

  ```ts
  // before
  try {
    await payload.update({
      collection: "sms-providers",
      id,
      data: { isActive: true },
    });
  } catch (error) {
    if (isSmsError(error)) return error.code;
    throw error;
  }

  // after
  try {
    await payload.update({
      collection: "sms-providers",
      id,
      data: { isActive: true },
    });
  } catch (error) {
    if (error instanceof Error && isSmsError(error.cause))
      return error.cause.code;
    throw error;
  }
  ```

  Fixed: an activation whose request had a `select` without `isActive` left the old provider active too. The others are now switched off in any case.

  Existing rows: a provider that is active today without credentials stays active and can be edited. It is refused only when it is activated again or gets another type. Look for one with `isActive: true` and `hasCredentials: false`, because no message goes out through it.

- a0cce26: End expired and lost messages first, send a sensitive message at most once for each claim, and claim a batch in one statement. This 0.x minor contains breaking changes and needs a migration.

  | Break                                                    | Before                                                       | After                                                                                                                                   |
  | -------------------------------------------------------- | ------------------------------------------------------------ | --------------------------------------------------------------------------------------------------------------------------------------- |
  | Sensitive message whose lease ran out without a report   | sent again, up to `maxTries + 5` times                       | `failed` with `CLAIM_LIMIT`, tokens cleared. It may have been delivered: nobody knows                                                   |
  | Order of the queue                                       | `createdAt`                                                  | `nextAttemptAt`, so held and retried messages do not stand before new ones                                                              |
  | Expired message                                          | ended when it was its turn, and only with an active provider | ended first, also without an active provider; it takes no place in the batch                                                            |
  | `nextAttemptAt` of a `sent` or `failed` message          | the last time                                                | `null`                                                                                                                                  |
  | Lock of an open message in the panel                     | a row in `payload_locked_documents`                          | none; nobody edits a message (`lockDocuments: false`)                                                                                   |
  | Read of `sms-messages` with `select`                     | only the fields that were asked for                          | also `sensitive`. `tokens` are shown only for a message that says `sensitive: false`, so a `select` that excludes this field shows none |
  | A step that fails inside the transaction of an operation | could look like success after a rollback                     | the operation rejects                                                                                                                   |

  New on the wire, both additive: a claimed message can carry `expiresInMs`, and `sms.reportMessage` accepts the outcome `released` for a message that was not sent.

  **Database.** This is the whole list for this release:

  | Change                                                                                                              | Existing rows                                              |
  | ------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------- |
  | New column `sms_messages.idempotency_key`, text, nullable, with the unique index `sms_messages_idempotency_key_idx` | `null`, no key                                             |
  | `payload_locked_documents_rels.sms_messages_id` goes away, with its index and foreign key                           | the locks of open messages are lost, which changes nothing |

  **Migration.** `payload migrate:create` writes both changes into one migration. Do not run it as it is while an old CMS process runs: the old code reads the lock column, and without it a save in its panel fails for the documents of every collection. Choose one way:

  - **Stop the old CMS**, run the generated migration unchanged, start the new CMS.
  - **Without a stop**, split the migration in two:
    1. Take the statements for `sms_messages_id`, its index and its foreign key out of `up` and `down` of the generated migration. Run what is left, then deploy the new CMS. The new code works while the old column is still there.
    2. When no old CMS process runs any more, create an empty migration (`payload migrate:create drop_sms_lock`; confirm the question about a blank file). Put these statements into its `up` and `down` and run it. Do not add this file earlier: `payload migrate` and `prodMigrations` run every migration that is still open.

  On Postgres, with the default schema, the two parts of `up` are:

  ```sql
  -- first migration, before the new CMS code starts
  ALTER TABLE "sms_messages" ADD COLUMN "idempotency_key" varchar;
  CREATE UNIQUE INDEX "sms_messages_idempotency_key_idx" ON "sms_messages" USING btree ("idempotency_key");

  -- second migration, when no old CMS process runs any more
  ALTER TABLE "payload_locked_documents_rels" DROP CONSTRAINT "payload_locked_documents_rels_sms_messages_fk";
  DROP INDEX "payload_locked_documents_rels_sms_messages_id_idx";
  ALTER TABLE "payload_locked_documents_rels" DROP COLUMN "sms_messages_id";
  ```

  After the rollout run these once. Nothing breaks without them:

  ```sql
  -- the claim query then leaves out the messages that the old version finished
  UPDATE sms_messages SET next_attempt_at = NULL WHERE status IN ('sent', 'failed');
  -- a process that the old version lost between two writes can have left the tokens of a sensitive message
  UPDATE sms_messages SET tokens = NULL WHERE sensitive = true AND mode = 'queued' AND status IN ('sent', 'failed');
  ```

  Messages in the queue go on. A sensitive message that is `claimed` during the upgrade and is never reported ends as `CLAIM_LIMIT`.

  **Order.** The new column comes before the new CMS code, the drop of the lock column after the last old CMS process (see the migration above). CMS and API work in either order:

  - New CMS, old API: a sensitive message that the old API claimed and left unsent at its shutdown ends as `CLAIM_LIMIT`. Update the API soon after.
  - New API, old CMS: the old CMS refuses `released`. The worker logs one warning for each such pass, and the messages wait for their lease, as before.

  Fixed:

  - A queued sensitive message shows its code in no read, whatever fields the request asks for: REST, GraphQL, the Local API with access control, and the answer of a delete.
  - Tokens of a sensitive message are cleared before the status changes, so an interrupted write cannot leave them in a finished message.
  - One message that cannot be ended, for example because a hook of the host throws, no longer stops the others.

- a0cce26: Give every CMS call a limit, and keep the results that CMS did not take, so that an outage of CMS sends nothing twice. This 0.x minor contains breaking changes.

  | Break                                           | Before                                                     | After                                                                                                                                                                                                      |
  | ----------------------------------------------- | ---------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
  | Report that CMS did not take                    | the message was sent again after its lease                 | the worker keeps the result and reports it first; it claims nothing new until CMS takes it, or until it failed 5 times. When CMS has claimed the message again, the result is reported under the new claim |
  | CMS calls                                       | no limit                                                   | `cmsTimeoutMs`, 10 s; then a `TimeoutError`, which is not an `SmsError`                                                                                                                                    |
  | `sendNow` with a slow CMS                       | waited for the write of its log row                        | waits at most `recordWaitMs`, 1 s; the write goes on in the background. `recordWaitMs: Infinity` for the old way                                                                                           |
  | `adapterTimeoutMs` that a timer cannot hold     | failed at each send                                        | `TypeError` when the server is created                                                                                                                                                                     |
  | `intervalMs`, `leaseMs` above 2147483647        | accepted; such an interval became 1 ms                     | `RangeError` when the worker is created                                                                                                                                                                    |
  | Shutdown                                        | `await a.stop(); await b.stop();`, which adds up the waits | one `Promise.all` with a `timeoutMs` for each. At the limit the worker logs `sms.worker.stop_timed_out`                                                                                                    |
  | Messages that `stop()` finds claimed but unsent | waited for their lease                                     | go back to the queue at once, one after another, until three of these reports failed                                                                                                                       |
  | Backlog                                         | a full batch waited `intervalMs`                           | the next pass follows at once while passes make progress                                                                                                                                                   |
  | `tick()` during a pass                          | each call ran one more pass                                | all calls share one following pass                                                                                                                                                                         |
  | Trace id of a pass                              | none, or that of the code that called `start()`            | each scheduled pass has its own; a `tick()` inside `withLogContext` keeps the caller's                                                                                                                     |
  | `sms.messages.completed`                        | always `outcome: "success"`                                | `outcome: "failure"` when CMS did not take a report, and level `warn` when the lease was too short for the batch                                                                                           |
  | Types `SmsServer`, `SmsWorker`                  | `sendNow`, `worker`; `start`, `tick`, `stop`               | also `flush`; also `status`. A test double of a host needs them                                                                                                                                            |

  ```ts
  // before
  await worker.stop();

  // after: the container is killed 30 s after SIGTERM and 5 s go to the load balancer, so every worker gets the same 15 s, at the same time
  await Promise.all([
    server.stop(),
    worker.stop({ timeoutMs: 15_000 }),
    paymentWorker.stop({ timeoutMs: 15_000 }),
  ]);
  await sms.flush(); // log rows that `sendNow` left behind
  ```

  What to do:

  - Keep one worker object for the whole process, also when a scheduler calls `tick()`, and call `stop()` before the process ends. The kept results live in that object.
  - Code that reads the row of `sms-messages` right after `sendNow` calls `flush()` first.
  - Alert on `sms.worker.reports_lost` and `sms.report.dropped`: the messages that they name may be sent again.

  New: `worker.status()` for a health check, `runPass` for a host with a request context of its own, `stop({ timeoutMs, signal })`, `flush()`.

  Fixed:

  - A message is sent only while its lease lasts long enough for the whole send, and not after it expired between the claim and the send.
  - `kavenegarAdapter` reads an answer whose `entries` is one object, so the message id is stored.
  - Sends at the same moment read the active provider once.
  - The provider data is left out of a repeated report only when CMS refused the data, not after a timeout.

  Delivery stays at least once for a message that is not sensitive: a crash after the send, or a provider that accepts a message after `adapterTimeoutMs`, can still cause a second SMS.

### Patch Changes

- 0c0011f: End a provider call at its deadline in every case. Before, the timer of the deadline did not keep the process alive, so a script or test could end before a call that never answered was reported as a timeout.

  `adapterTimeoutMs`, and `eligibilityTimeoutMs` of `payment`, must be above 0 and at most 2147483647 ms, the longest time that a timer can hold. With another value the provider is not called, and the call fails.

  `runAdapterContract` and `runSmsAdapterContract` report an adapter call that does not settle within 5 seconds as a failed fixture.

- Updated dependencies [4394120]
- Updated dependencies [4394120]
- Updated dependencies [4394120]
- Updated dependencies [0c0011f]
- Updated dependencies [0c0011f]
- Updated dependencies [7663633]
- Updated dependencies [7663633]
- Updated dependencies [7663633]
- Updated dependencies [7663633]
- Updated dependencies [e771ab1]
- Updated dependencies [e771ab1]
- Updated dependencies [e771ab1]
- Updated dependencies [e771ab1]
- Updated dependencies [e771ab1]
- Updated dependencies [a0cce26]
- Updated dependencies [8f34c8c]
  - @nexload-sdk/logger@6.0.0
  - @nexload-sdk/persian@2.0.0
  - @nexload-sdk/payload-operations@3.0.0
  - @nexload-sdk/seal@0.2.0

## 0.1.0

### Minor Changes

- e3fd1ac: Add `@nexload-sdk/sms`: transactional SMS for Payload projects with a separate API service. Typed templates shared by CMS and API (`defineSmsTemplates`, per-provider mapping checked at startup), a Payload plugin with sealed provider credentials, one active provider, a queue and log (`sms-messages`) and `enqueueSms` on the request's transaction, and an API server (`createSmsServer`) with a leased worker, backoff retries and `sendNow` for OTP. Adapters: Kavenegar (`verify/lookup`), Melipayamak (shared-line `BaseServiceNumber`) and a mock. Entry points: `.`, `./payload`, `./payload/client`, `./server`, `./server/adapters`, `./testing`.

  Requires Payload `>=3.85.0 <4.0.0` with a SQL adapter, and Node `>=20.9.0` for `./server`.

### Patch Changes

- Updated dependencies [59c22ef]
  - @nexload-sdk/seal@0.1.0
