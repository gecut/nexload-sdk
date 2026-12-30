/**
 * A stub adapter for the unit tests.
 *
 * With `sessions` it behaves like Payload's Drizzle adapters: `beginTransaction` adds a session, and a commit or a
 * rollback deletes the session first and ignores an ID without one. `calls` holds each call of the adapter, `sent` each
 * COMMIT and ROLLBACK that reaches the database.
 *
 * With `writes` it also has the methods that write a document or a version. They answer after a turn and store nothing.
 * `payload` then has an auth collection `users`, whose hooks a test runs itself.
 */
export function fakePayload({
  name = 'fake',
  sessions = false,
  writes = false,
  execute,
  onCommit = async () => {},
  onRollback = async () => {},
} = {}) {
  const calls = [];
  const sent = [];

  const end = (operation, statement, send) => async (incoming) => {
    const id = await incoming;
    calls.push([operation, id]);
    if (sessions) {
      if (!db.sessions[id]) return;
      delete db.sessions[id];
    }
    sent.push(statement);
    await send(id);
  };

  const db = {
    name,
    commitTransaction: end('commit', 'COMMIT', (id) => onCommit(id)),
    rollbackTransaction: end('rollback', 'ROLLBACK', (id) => onRollback(id)),
    destroy: async () => {
      calls.push(['destroy']);
    },
  };

  if (sessions) {
    let begun = 0;
    db.sessions = {};
    db.beginTransaction = async () => {
      begun += 1;
      const id = `tx${begun}`;
      db.sessions[id] = { db: { execute } };

      return id;
    };
  }

  if (writes) {
    for (const method of [
      'create',
      'createGlobalVersion',
      'createVersion',
      'findGlobalVersions',
      'findVersions',
      'queryDrafts',
      'updateGlobal',
      'updateGlobalVersion',
      'updateOne',
      'updateVersion',
    ]) {
      db[method] = async () => {
        await null;

        return { id: 1 };
      };
    }
  }

  const users = { auth: true, hooks: { beforeChange: [] }, slug: 'users' };

  return {
    payload: { db, ...(writes && { collections: { users: { config: users } } }) },
    calls,
    sent,
  };
}

/** A promise with its two callbacks, to hold a COMMIT or ROLLBACK open. */
export function deferred() {
  let resolve;
  let reject;
  const promise = new Promise((res, rej) => {
    resolve = res;
    reject = rej;
  });

  return { promise, reject, resolve };
}
