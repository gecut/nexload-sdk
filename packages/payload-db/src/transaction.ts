import { initTransaction, type PayloadRequest } from "payload";

type TransactionId = string | number;

/** The parts of an open transaction in `payload.db.sessions` that this package reads. A Postgres handle has `execute`. */
type Session = { db?: { execute?: (query: string) => Promise<unknown> } };

/** For each request with a transaction that `withTransaction` opened: the calls that joined it. */
const joinedCalls = new WeakMap<PayloadRequest, Set<Promise<unknown>>>();

/** For each request: the commit or rollback of `withTransaction` that is running. */
const endings = new WeakMap<PayloadRequest, Promise<void>>();

/** The open transaction with this id, or `undefined` when it has ended. */
export function openSession(req: PayloadRequest, id: TransactionId): Session | undefined {
  return (req.payload.db.sessions as Record<TransactionId, Session | undefined> | undefined)?.[id];
}

function rolledBack(options?: ErrorOptions): Error {
  return new Error("The transaction was rolled back before its commit, because an operation inside it failed.", options);
}

/** Waits until every joined call has settled, including those that join during the wait. */
async function settleAll(joined: Set<Promise<unknown>>): Promise<void> {
  // A set also hands out the entries that are added during the loop.
  for (const call of joined) await Promise.allSettled([call]);
}

/**
 * Takes the transaction `id` off the request and ends it with `finish`. A new call on the request must not join a
 * transaction that is ending, so `withTransaction` waits for it and then opens its own.
 */
async function end(req: PayloadRequest, id: TransactionId, finish: () => Promise<void>): Promise<void> {
  if (req.transactionID === id) delete req.transactionID;

  const ending = finish();

  endings.set(req, ending);

  try {
    await ending;
  } finally {
    if (endings.get(req) === ending) endings.delete(req);
  }
}

/** Commits the transaction `id`. Throws when it cannot store what `work` wrote. */
async function commit(req: PayloadRequest, id: TransactionId, joined: Set<Promise<unknown>>): Promise<void> {
  let settled: number;

  do {
    await settleAll(joined);
    settled = joined.size;

    try {
      // Postgres answers the COMMIT of a transaction with a failed statement like any other, but stores nothing.
      await openSession(req, id)?.db?.execute?.("select 1");
    } catch (error) {
      throw rolledBack({ cause: error });
    }
  } while (joined.size !== settled);

  // Payload rolls back and forgets the transaction when one of its operations fails, even if `work` catches the error.
  // Payload does not require `sessions` of an adapter. Without it, the transaction ID is the only sign.
  if (req.transactionID !== id || (req.payload.db.sessions && !openSession(req, id))) throw rolledBack();

  await end(req, id, () => req.payload.db.commitTransaction(id));
}

async function rollBack(req: PayloadRequest, id: TransactionId, joined: Set<Promise<unknown>>): Promise<void> {
  await settleAll(joined);

  try {
    await end(req, id, () => req.payload.db.rollbackTransaction(id));
  } catch {
    // The caller gets the error that led to the rollback. The database drops the transaction with its connection.
  }
}

/** Opens the request's transaction, runs `work` and ends the transaction after the last joined call. */
async function runAsOwner<T>(req: PayloadRequest, work: () => Promise<T>): Promise<T> {
  const joined = new Set<Promise<unknown>>();

  // Before the first await, so that a call that starts right after this one finds the set.
  joinedCalls.set(req, joined);

  // The adapter runs without transactions.
  if (!(await initTransaction(req))) return work();

  const id = (await req.transactionID) as TransactionId;

  try {
    const result = await work();

    await commit(req, id, joined);

    return result;
  } catch (error) {
    // Roll back; the caller handles and logs the error.
    await rollBack(req, id, joined);
    throw error;
  }
}

async function runJoined<T>(req: PayloadRequest, work: () => Promise<T>): Promise<T> {
  // Waits for a transaction that is still being opened.
  await initTransaction(req);

  return work();
}

/**
 * Runs `work` on the request's transaction, opening one when there is none. The call that opened the transaction
 * commits it when `work` resolves and rolls it back when `work` throws, in both cases after every call that joined it
 * has settled. A joined call neither commits nor rolls back: what it wrote is stored only when the owner commits.
 *
 * The owner rejects when its transaction ended before the commit. Payload rolls the transaction back when one of its
 * operations fails, and Postgres when a statement fails, even if `work` catches the error. What `work` writes after
 * that is stored statement by statement, so let the error of a database call leave `work`.
 *
 * Limits: a transaction that Payload itself opened, for example around the hooks of an operation, does not wait for
 * the calls that join it, and nobody checks it before its commit. Without adapter transactions `work` just runs.
 */
export async function withTransaction<T>(req: PayloadRequest, work: () => Promise<T>): Promise<T> {
  for (let ending = endings.get(req); ending; ending = endings.get(req)) await Promise.allSettled([ending]);

  // Payload keeps the promise of a transaction that is still being opened here, so this also finds that one.
  if (!req.transactionID) return runAsOwner(req, work);

  const running = runJoined(req, work);

  // Without an await before it, or an owner that ends in the same tick misses this call.
  joinedCalls.get(req)?.add(running);

  return running;
}
