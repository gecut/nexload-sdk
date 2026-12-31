# @nexload-sdk/plugin-kit

## 0.1.0

### Minor Changes

- 92c610e: A worker loop that drains a full queue and stops within a time limit, and database helpers that never report a hold, a claim or a commit that did not happen. This 0.x minor contains breaking changes. Both packages are private and bundled into `payment` and `sms`.

  | Break                                                                                                                   | Before                                                                                  | After                                                                                 |
  | ----------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------- |
  | `createWorkerLoop` with a wrong `intervalMs`                                                                            | accepted; a timer turned it into 1 ms                                                   | above 0 and at most 2147483647, else a `RangeError` when the loop is created          |
  | `tick()` during a pass                                                                                                  | each call ran one more pass                                                             | all calls share one following pass                                                    |
  | `holdRow` without an open transaction                                                                                   | returned `true` and held nothing when the transaction had ended or the adapter has none | `TypeError`; turn adapter transactions on, or use `touchRow` to move `updatedAt` only |
  | `withTransaction` after an error that `work` caught                                                                     | could resolve although the transaction was rolled back                                  | rejects; let the error leave `work`, or make the risky call outside                   |
  | `withTransaction`, `transition` and `endLease` on a request whose transaction has ended, as in an after-commit callback | stored each write on its own                                                            | reject with a `TransactionEndedError`; use a new request                              |
  | `claimLease` on a row that another Postgres transaction holds                                                           | waited for that transaction                                                             | returns `false` at once; the next pass finds the row again                            |

  ```ts
  // before: no limit, and the waits add up
  await smsWorker.stop();
  await paymentWorker.stop();

  // after: both workers share one grace time
  await Promise.all([
    smsWorker.stop({ timeoutMs: 15_000 }),
    paymentWorker.stop({ timeoutMs: 15_000 }),
  ]);
  ```

  ```ts
  // before, on an adapter without transactions: moved `updatedAt`, held nothing
  await holdRow(req, "jobs", id, ["queued"]);

  // after: turn adapter transactions on (`sqliteAdapter({ transactionOptions: {} })`, or no `transactionOptions: false`
  // on Postgres) and hold the row inside one ...
  await withTransaction(req, async () => {
    if (await holdRow(req, "jobs", id, ["queued"])) await work();
  });
  // ... or only move `updatedAt`
  await touchRow(req, "jobs", id, ["queued"]);
  ```

  **New in `plugin-kit`**

  - A pass can return `{ more, outcome }`. After `more: true` the next pass follows at once; after a failure it waits `intervalMs`.
  - `stop({ timeoutMs, signal })` ends the wait for a pass that hangs, and `pass(shouldStop, signal)` gets a signal that aborts then. `slowAfterMs` warns about a slow pass. `status()` tells the state, the running pass and the last result.
  - Each scheduled pass has its own trace id and does not carry the log context of the code that called `start()`. `runPass` wraps each pass in a context of the host.
  - `withDeadline` takes an outer `signal`. `createCmsCaller` takes a deadline and functions that get a signal.

  **New in `payload-db`**

  - `claimLeases` claims a batch in one statement for each counter value, and can raise a counter in it. On Postgres, workers skip the rows that another one is claiming.

  **Fixed**

  - A logger that throws no longer ends the schedule of a worker.
  - `withTransaction` waits for the calls that joined its transaction before it commits or rolls back. The packages that bundle it share this state, so a call of `payment` or `sms` beside a `withTransaction` of `payload-hooks` is part of the same transaction to the end.
  - `withTransaction` keeps the transaction ID on the request until the `COMMIT` or `ROLLBACK` has settled, as Payload does. After a `BEGIN` that failed, the next call on the request asks the database again.
  - `refusalStatus` answers 409 for a code that is only an inherited property name.

### Patch Changes

- Updated dependencies [4394120]
- Updated dependencies [4394120]
- Updated dependencies [4394120]
- Updated dependencies [0c0011f]
- Updated dependencies [0c0011f]
- Updated dependencies [a0cce26]
- Updated dependencies [8f34c8c]
  - @nexload-sdk/logger@6.0.0
  - @nexload-sdk/seal@0.2.0

## 0.0.1

### Patch Changes

- Updated dependencies [59c22ef]
  - @nexload-sdk/seal@0.1.0
