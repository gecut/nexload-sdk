import { initTransaction, type PayloadRequest } from "payload";

import { type Owned, registry } from "./registry.js";

type TransactionId = string | number;

/** The parts of an open transaction in `payload.db.sessions` that this package reads. A Postgres handle has `execute`. */
type Session = { db?: { execute?: (query: string) => Promise<unknown> } };

/** The open transaction with this id, or `undefined` when it has ended. */
export function openSession(req: PayloadRequest, id: TransactionId): Session | undefined {
  return (req.payload.db.sessions as Record<TransactionId, Session | undefined> | undefined)?.[id];
}

/** True when the adapter lists its open transactions and this one is not among them. */
function hasEnded(req: PayloadRequest, id: TransactionId): boolean {
  return Boolean(req.payload.db.sessions) && !openSession(req, id);
}

/** `withTransaction` was called on a request that names a transaction that has ended. `work` did not run. */
export class TransactionEndedError extends Error {
  override name = "TransactionEndedError";

  constructor() {
    super("The transaction of the request has already ended, so use a new request.");
  }
}

function rolledBack(options?: ErrorOptions): Error {
  return new Error("The transaction was rolled back before its commit, because an operation inside it failed.", options);
}

/**
 * Ends the transaction of the owner with `finish`. The request keeps the ID until `finish` has settled, as when Payload
 * ends a transaction, because the after-commit callbacks and code that polls the ID need it. A new call on the request
 * must not join a transaction that is ending, so `withTransaction` looks at `owned.ending`. For the same reason, callers
 * must not await anything between their last look at the joined calls and this call.
 */
async function end(req: PayloadRequest, owned: Owned, finish: () => Promise<void>): Promise<void> {
  // An ending that is over holds up nobody, and dropping it keeps a chain of callbacks from growing without end.
  const around = (registry.endings.getStore() ?? []).filter((outer) => !outer.isOver);

  owned.ending = registry.endings.run([...around, owned], async () => {
    try {
      await finish();
    } finally {
      owned.isOver = true;
      if (req.transactionID === owned.id) delete req.transactionID;
      if (registry.owned.get(req) === owned) registry.owned.delete(req);
    }
  });

  await owned.ending;
}

/** Commits the transaction `id`. Throws when it cannot store what `work` wrote. */
async function commit(req: PayloadRequest, id: TransactionId, owned: Owned): Promise<void> {
  const { joined } = owned;

  do {
    while (joined.size > 0) await Promise.allSettled(joined);

    try {
      // Postgres answers the COMMIT of a transaction with a failed statement like any other, but stores nothing.
      await openSession(req, id)?.db?.execute?.("select 1");
    } catch (error) {
      throw rolledBack({ cause: error });
    }
    // Another call can join during the check. From here to the commit there is no await, so none can join after it.
  } while (joined.size > 0);

  // Payload rolls back and forgets the transaction when one of its operations fails, even if `work` catches the error.
  // Payload does not require `sessions` of an adapter. Without it, the transaction ID is the only sign.
  if (req.transactionID !== id || hasEnded(req, id)) throw rolledBack();

  await end(req, owned, () => req.payload.db.commitTransaction(id));
}

async function rollBack(req: PayloadRequest, id: TransactionId, owned: Owned): Promise<void> {
  while (owned.joined.size > 0) await Promise.allSettled(owned.joined);

  try {
    // No await since the last look at the joined calls, so none is missed.
    await end(req, owned, () => req.payload.db.rollbackTransaction(id));
  } catch {
    // The caller gets the error that led to the rollback. The database drops the transaction with its connection.
  }
}

/** Opens a transaction on the request and gives its ID, or nothing when the adapter runs without transactions. */
async function open(req: PayloadRequest): Promise<TransactionId | undefined> {
  const opening = initTransaction(req);
  // Payload keeps the promise of the new transaction here until the transaction is open.
  const pending = req.transactionID;

  try {
    return (await opening) ? ((await req.transactionID) as TransactionId) : undefined;
  } catch (error) {
    // Otherwise each later call on the request gets this error and never asks the database again.
    if (req.transactionID === pending) delete req.transactionID;
    throw error;
  }
}

/** Opens the request's transaction, runs `work` and ends the transaction after the last joined call. */
async function runAsOwner<T>(req: PayloadRequest, work: () => Promise<T>): Promise<T> {
  const owned: Owned = { joined: new Set(), isOver: false };

  // Before the first await, so that a call that starts right after this one finds it.
  registry.owned.set(req, owned);

  const id = await open(req);

  // The adapter runs without transactions.
  if (id === undefined) return work();

  owned.id = id;

  try {
    const result = await work();

    await commit(req, id, owned);

    return result;
  } catch (error) {
    // Roll back; the caller handles and logs the error.
    await rollBack(req, id, owned);
    throw error;
  }
}

async function runJoined<T>(req: PayloadRequest, work: () => Promise<T>): Promise<T> {
  // Waits for a transaction that is still being opened.
  await initTransaction(req);

  const id = await req.transactionID;

  // Each write of `work` would be stored on its own.
  if (id && hasEnded(req, id)) throw new TransactionEndedError();

  return work();
}

/**
 * The ending of the transaction that the request names, while it runs. A new call waits for it and then opens its own.
 *
 * An after-commit callback runs inside that ending, which waits for the callback, so there it throws. Callbacks start
 * after the session is gone: before that, a call from inside waits like any other.
 *
 * A callback that is bound to another async context looks like a call from outside and waits for the commit for ever.
 * Nothing here tells it from a branch beside the owner, which must wait.
 */
function runningEnding(req: PayloadRequest): Promise<void> | undefined {
  const owned = registry.owned.get(req);

  // With another ID on the request, or none, there is nothing of this ending to join.
  if (owned?.ending === undefined || owned.id === undefined || owned.id !== req.transactionID) return undefined;
  if (registry.endings.getStore()?.includes(owned) && !openSession(req, owned.id)) throw new TransactionEndedError();

  return owned.ending;
}

/**
 * Runs `work` on the request's transaction, opening one when there is none. The call that opened the transaction
 * commits it when `work` resolves and rolls it back when `work` throws, in both cases after every call that joined it
 * has settled. A joined call neither commits nor rolls back: what it wrote is stored only when the owner commits. A call
 * that starts after the last joined one has settled can find the transaction ending. It then waits and opens its own.
 *
 * The owner rejects when its transaction ended before the commit. Payload rolls the transaction back when one of its
 * operations fails, and Postgres when a statement fails, even if `work` catches the error. What `work` writes after
 * that is stored statement by statement, so let the error of a database call leave `work`.
 *
 * Rejects with a `TransactionEndedError`, without running `work`, when the request names a transaction that has ended.
 * An after-commit callback that uses the request of the commit gets that error, whoever opened the transaction.
 *
 * A joined call that ran beside the owner can resolve although the owner rolls back afterwards. It cannot wait for the
 * owner, because a call inside the owner's `work` would then wait for itself.
 *
 * Limits: a transaction that Payload itself opened, for example around the hooks of an operation, does not wait for
 * the calls that join it, and nobody checks it before its commit. An after-commit callback that is bound to another async
 * context must not use the request of the commit, because it then waits for the commit that waits for it. Without adapter
 * transactions `work` just runs.
 */
export async function withTransaction<T>(req: PayloadRequest, work: () => Promise<T>): Promise<T> {
  for (let ending = runningEnding(req); ending; ending = runningEnding(req)) await Promise.allSettled([ending]);

  // No await from here until the call has joined, or the owner can end in between.
  // Payload keeps the promise of a transaction that is still being opened here, so this also finds that one.
  if (!req.transactionID) return runAsOwner(req, work);

  const running = runJoined(req, work);

  const joined = registry.owned.get(req)?.joined;

  if (joined) {
    const leave = (): void => {
      joined.delete(running);
    };

    joined.add(running);
    // The caller handles the error.
    void running.then(leave, leave);
  }

  return running;
}
