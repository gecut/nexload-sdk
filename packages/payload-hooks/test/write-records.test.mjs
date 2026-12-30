import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { cp, rm } from 'node:fs/promises';
import process from 'node:process';
import { test } from 'node:test';
import { setImmediate } from 'node:timers/promises';
import { URL } from 'node:url';
import { promisify } from 'node:util';

import { createTestLogger } from '@nexload-sdk/logger/testing';

import { afterCommitPlugin, runAfterCommit } from '../dist/index.js';
import { deferred, fakePayload } from './fake-payload.mjs';

const DROPPED = 'payload-hooks.after_commit.callback_dropped';
const UNVERIFIED = 'payload-hooks.after_commit.callback_unverified';

/** The first step of `initTransaction` in Payload: the request has a promise until the transaction is open. */
const begin = (req) => {
  req.transactionID = req.payload.db.beginTransaction().then((id) => {
    req.transactionID = id;

    return id;
  });

  return req.transactionID;
};

/** A request inside an open transaction on the stub adapter, and what its callbacks and warnings left. */
async function openRequest(options) {
  const { payload } = fakePayload({ sessions: true, writes: true, ...options });
  const { entries, logger } = createTestLogger();
  await afterCommitPlugin({ logger })({}).onInit(payload);
  const { db } = payload;
  const req = { payload, transactionID: await db.beginTransaction() };
  const ran = [];

  return {
    db,
    ran,
    req,
    register: (key, request = req) =>
      runAfterCommit(request, key, () => {
        ran.push(key);
      }),
    /** Like Payload's `killTransaction`. */
    rollback: async () => {
      await db.rollbackTransaction(req.transactionID);
      delete req.transactionID;
    },
    warnings: () => entries.map(({ event, key }) => [event, key]),
  };
}

/** Runs `fn` as Payload runs an operation: what it writes does not reach the caller. */
const nested = async (fn) => {
  await null;

  return fn();
};

/** Creates a user as Payload does: the hooks run in one function, and the adapter is called one function deeper. */
const createUser = (req, afterChange) =>
  nested(async () => {
    const { collections, db } = req.payload;
    const { config } = collections.users;

    for (const hook of config.hooks.beforeChange) {
      await hook({ collection: config, operation: 'create', req });
    }

    await nested(() => db.create({ collection: 'users', data: {}, req }));
    await afterChange();
  });

test('parallel flows on one request keep their own record', async () => {
  const { db, ran, register, req, rollback, warnings } = await openRequest();
  const firstWritten = deferred();
  const rolledBack = deferred();

  await Promise.all([
    nested(async () => {
      await db.updateOne({ collection: 'orders', id: 1, req });
      firstWritten.resolve();
      await rolledBack.promise;
      register('first');
    }),
    nested(async () => {
      await firstWritten.promise;
      await nested(rollback);
      rolledBack.resolve();
    }),
    nested(async () => {
      await rolledBack.promise;
      await db.updateOne({ collection: 'orders', id: 3, req });
      register('third');
    }),
  ]);
  await setImmediate();

  assert.deepEqual(ran, ['third']);
  assert.deepEqual(warnings(), [[DROPPED, 'first']]);
});

test('a write that began while the ROLLBACK is under way was saved', async () => {
  const rollbackSent = deferred();
  const { db, ran, register, req, rollback } = await openRequest({
    onRollback: () => rollbackSent.promise,
  });
  const ending = nested(rollback);
  await setImmediate();

  register('before');
  await db.updateOne({ collection: 'orders', id: 1, req });
  register('after');
  rollbackSent.resolve();
  await ending;
  await setImmediate();

  assert.deepEqual(ran, ['after']);
});

// Payload writes the row, then its version. A rollback between the two leaves only the version.
for (const [title, writeVersion] of [
  [
    'a new version',
    (db, req) => db.createVersion({ collectionSlug: 'orders', parent: 1, req }),
  ],
  [
    'an autosave',
    async (db, req) => {
      await db.findVersions({
        collection: 'orders',
        req,
        where: { parent: { equals: 1 } },
      });
      await db.updateVersion({
        collection: 'orders',
        id: 9,
        req,
        versionData: { parent: 1 },
      });
    },
  ],
]) {
  for (const [write, args] of [
    ['updateOne', { collection: 'orders', id: 1 }],
    // The ID of a new document is in the answer of the adapter.
    ['create', { collection: 'orders', data: {} }],
  ]) {
    test(`${title} does not hide that the ${write} before it was rolled back`, async () => {
      const { db, ran, register, req, rollback, warnings } =
        await openRequest();

      await db[write]({ ...args, req });
      await nested(rollback);
      await writeVersion(db, req);
      register('a');
      await setImmediate();

      assert.deepEqual(ran, []);
      assert.deepEqual(warnings(), [[DROPPED, 'a']]);
    });
  }

  test(`${title} that is rolled back does not hide that its document was saved`, async () => {
    const { db, ran, register, req, rollback, warnings } = await openRequest();

    await nested(rollback);
    await db.updateOne({ collection: 'orders', id: 1, req });
    await nested(() => begin(req));
    await writeVersion(db, req);
    await nested(rollback);
    register('a');
    await setImmediate();

    assert.deepEqual(ran, ['a']);
    assert.deepEqual(warnings(), []);
  });

  test(`${title} outside any transaction does not hide that its document waits for one`, async () => {
    const { db, ran, register, req } = await openRequest();
    const id = req.transactionID;

    await db.updateOne({ collection: 'orders', id: 1, req });
    // A sibling document can remove the ID while the transaction is open.
    delete req.transactionID;
    await writeVersion(db, req);
    register('a');
    await setImmediate();
    assert.deepEqual(ran, []);
    await nested(() => db.rollbackTransaction(id));
    await setImmediate();

    assert.deepEqual(ran, []);
  });

  test(`${title} that a hook of a lost document saves in its own transaction has its own result`, async () => {
    const { db, ran, register, req, rollback, warnings } = await openRequest();

    await db.updateOne({ collection: 'orders', id: 1, req });
    await nested(rollback);
    await nested(async () => {
      await begin(req);
      await writeVersion(db, req);
      register('version');
      await db.commitTransaction(req.transactionID);
    });
    register('document');
    await setImmediate();

    assert.deepEqual(ran, ['version']);
    assert.deepEqual(warnings(), [[DROPPED, 'document']]);
  });

  test(`${title} of another document has its own result`, async () => {
    const { db, ran, register, req, rollback, warnings } = await openRequest();

    await db.updateOne({ collection: 'orders', id: 2, req });
    await nested(rollback);
    await writeVersion(db, req);
    register('a');
    await setImmediate();

    assert.deepEqual(ran, ['a']);
    assert.deepEqual(warnings(), []);
  });
}

const DOCUMENT_CALLS = {
  autosave: async (db, req) => {
    await db.findVersions({
      collection: 'orders',
      req,
      where: { parent: { equals: 1 } },
    });
    await db.updateVersion({
      collection: 'orders',
      id: 9,
      req,
      versionData: { parent: 1 },
    });
  },
  readLatest: (db, req) =>
    db.findVersions({
      collection: 'orders',
      req,
      where: { and: [{ parent: { equals: 1 } }, { latest: { equals: true } }] },
    }),
  version: (db, req) =>
    db.createVersion({ collectionSlug: 'orders', parent: 1, req }),
  write: (db, req) => db.updateOne({ collection: 'orders', id: 1, req }),
};
const GLOBAL_CALLS = {
  autosave: async (db, req) => {
    await db.findGlobalVersions({ global: 'settings', req });
    await db.updateGlobalVersion({ global: 'settings', id: 9, req });
  },
  readLatest: (db, req) =>
    db.findGlobalVersions({
      global: 'settings',
      req,
      where: { latest: { equals: true } },
    }),
  version: (db, req) => db.createGlobalVersion({ globalSlug: 'settings', req }),
  write: (db, req) => db.updateGlobal({ data: {}, req, slug: 'settings' }),
};

// The adapter calls of a save, and those of the draft that its hook then saves for the same document. Each test makes the
// first save in its own function, as Payload does, so that its hooks know what it wrote.
for (const [kind, calls] of [
  ['a document', DOCUMENT_CALLS],
  ['a global', GLOBAL_CALLS],
]) {
  for (const [title, outer, inner] of [
    ['an update', ['write', 'version'], ['version']],
    ['an update that saves as autosave', ['write', 'autosave'], ['version']],
    ['a draft save', ['version'], ['version']],
    ['an autosave', ['autosave'], ['version']],
    ['an update, as autosave', ['write', 'version'], ['autosave']],
    ['an autosave, as autosave', ['autosave'], ['autosave']],
    ['a write without a version', ['write'], ['readLatest', 'version']],
    ['a write without a version, as autosave', ['write'], ['readLatest', 'autosave']],
  ]) {
    test(`a draft that a hook saves after ${title} of ${kind} that was lost has its own result`, async () => {
      const { db, ran, register, req, rollback, warnings } =
        await openRequest();

      for (const name of outer) await calls[name](db, req);
      await nested(rollback);
      // A sibling opens the transaction that the draft joins.
      await nested(() => begin(req));
      await nested(async () => {
        for (const name of inner) await calls[name](db, req);
        register('draft');
      });
      register('document');
      await db.commitTransaction(req.transactionID);

      assert.deepEqual(ran, ['draft']);
      assert.deepEqual(warnings(), [[DROPPED, 'document']]);
    });

    test(`a draft that a hook saves after ${title} of ${kind} is lost with its own transaction`, async () => {
      const { db, ran, register, req, rollback, warnings } =
        await openRequest();

      await nested(rollback);
      for (const name of outer) await calls[name](db, req);
      await nested(() => begin(req));
      await nested(async () => {
        for (const name of inner) await calls[name](db, req);
        register('draft');
      });
      register('document');
      await nested(rollback);
      await setImmediate();

      assert.deepEqual(ran, ['document']);
      assert.deepEqual(warnings(), []);
    });
  }
}

test('a bulk draft save that a hook starts has its own result', async () => {
  const { db, ran, register, req, rollback, warnings } = await openRequest();

  await db.updateOne({ collection: 'orders', id: 1, req });
  await nested(rollback);
  await nested(() => begin(req));
  await nested(async () => {
    await db.queryDrafts({ collection: 'orders', req });
    await db.createVersion({ collectionSlug: 'orders', parent: 1, req });
    register('draft');
  });
  register('document');
  await db.commitTransaction(req.transactionID);

  assert.deepEqual(ran, ['draft']);
  assert.deepEqual(warnings(), [[DROPPED, 'document']]);
});

test('reading versions is not a write', async () => {
  const { db, ran, register, req, rollback, warnings } = await openRequest();
  const read = () =>
    db.findVersions({
      collection: 'orders',
      req,
      where: { parent: { equals: 2 } },
    });

  await db.updateOne({ collection: 'orders', id: 1, req });
  await read();
  await nested(rollback);
  await read();
  register('a');
  await setImmediate();

  assert.deepEqual(ran, []);
  assert.deepEqual(warnings(), [[DROPPED, 'a']]);
});

test('a flow that rolls back itself starts clean', async () => {
  const { db, ran, register, req, rollback, warnings } = await openRequest();

  await db.updateOne({ collection: 'orders', id: 1, req });
  await rollback();
  register('without a write');
  await db.createVersion({ collectionSlug: 'orders', parent: 1, req });
  register('after a write');
  await setImmediate();

  assert.deepEqual(ran, ['without a write', 'after a write']);
  assert.deepEqual(warnings(), [[UNVERIFIED, 'without a write']]);
});

test('the rollback of another transaction keeps the record', async () => {
  const { db, ran, register, req, rollback, warnings } = await openRequest();
  const other = await db.beginTransaction();

  await db.updateOne({ collection: 'orders', id: 1, req });
  await nested(rollback);
  await db.rollbackTransaction(other);
  register('a');
  await setImmediate();

  assert.deepEqual(ran, []);
  assert.deepEqual(warnings(), [[DROPPED, 'a']]);
});

test('a callback of a rolled-back write does not join the next transaction of its request', async () => {
  const { db, ran, register, req, rollback, warnings } = await openRequest();

  await db.updateOne({ collection: 'orders', id: 1, req });
  await nested(rollback);
  req.transactionID = await db.beginTransaction();
  register('a');
  await db.commitTransaction(req.transactionID);

  assert.deepEqual(ran, []);
  assert.deepEqual(warnings(), [[DROPPED, 'a']]);
});

test('a nested write in the next transaction does not save a lost document', async () => {
  const { db, ran, register, req, rollback, warnings } = await openRequest();

  await db.updateOne({ collection: 'orders', id: 1, req });
  await nested(rollback);
  await nested(() => begin(req));
  await nested(() => db.create({ collection: 'logs', data: {}, req }));
  register('a');
  await db.commitTransaction(req.transactionID);
  await setImmediate();

  assert.deepEqual(ran, []);
  assert.deepEqual(warnings(), [[DROPPED, 'a']]);
});

test('a new user has its own result, and so has the document whose hook creates it', async () => {
  const { db, ran, register, req, rollback, warnings } = await openRequest();

  await db.updateOne({ collection: 'orders', id: 1, req });
  await nested(rollback);
  await nested(() => begin(req));
  await createUser(req, () => register('user'));
  register('order');
  assert.deepEqual(ran, []);
  await db.commitTransaction(req.transactionID);

  assert.deepEqual(ran, ['user']);
  assert.deepEqual(warnings(), [[DROPPED, 'order']]);
});

test('a new user that was rolled back runs no callback', async () => {
  const { ran, register, req, rollback, warnings } = await openRequest();

  await createUser(req, async () => {
    await nested(rollback);
    register('user');
  });
  await setImmediate();

  assert.deepEqual(ran, []);
  assert.deepEqual(warnings(), [[DROPPED, 'user']]);
});

test('a new user in the transaction of another document waits for it', async () => {
  const { db, ran, register, req, rollback, warnings } = await openRequest();

  await nested(rollback);
  await db.updateOne({ collection: 'orders', id: 1, req });
  await nested(() => begin(req));
  await createUser(req, () => register('user'));
  await setImmediate();
  assert.deepEqual(ran, []);
  await nested(rollback);
  await setImmediate();

  assert.deepEqual(ran, []);
  assert.deepEqual(warnings(), []);
});

test('two copies of the package on one config both know their new users', async () => {
  const root = new URL('../', import.meta.url);
  const copy = new URL('node_modules/.cache/copies/new-users/', root);
  await rm(copy, { force: true, recursive: true });
  await cp(new URL('dist', root), new URL('dist', copy), { recursive: true });
  await cp(new URL('package.json', root), new URL('package.json', copy));
  const second = await import(new URL('dist/index.js', copy));
  assert.notEqual(second.runAfterCommit, runAfterCommit);

  const options = { sessions: true, writes: true };
  const { payload } = fakePayload(options);
  const other = fakePayload(options).payload;
  other.collections = payload.collections;
  const { entries, logger } = createTestLogger();
  await afterCommitPlugin({ logger })({}).onInit(payload);
  await second.afterCommitPlugin({ logger })({}).onInit(other);

  for (const [name, instance] of [
    ['first', payload],
    ['second', other],
  ]) {
    const req = { payload: instance };
    await begin(req);
    await createUser(req, async () => {
      await nested(async () => {
        await instance.db.rollbackTransaction(req.transactionID);
        delete req.transactionID;
      });
      runAfterCommit(req, name, () => assert.fail(name));
    });
  }
  await setImmediate();

  assert.deepEqual(
    entries.map(({ event, key }) => [event, key]),
    [
      [DROPPED, 'first'],
      [DROPPED, 'second'],
    ],
  );
});

test('installing again adds no second hook to the users', async () => {
  const { payload } = fakePayload({ sessions: true, writes: true });
  const other = fakePayload({ sessions: true, writes: true }).payload;
  const { config } = payload.collections.users;
  const own = config.hooks.beforeChange;

  await afterCommitPlugin()({}).onInit(payload);
  payload.db = other.db;
  await afterCommitPlugin()({}).onInit(payload);

  assert.equal(config.hooks.beforeChange.length, 1);
  assert.deepEqual(own, []);
});

// A bulk operation goes on after a rollback, and a nested call of one document opens a transaction on the request.
for (const [title, save] of [
  ['outside any transaction', () => {}],
  [
    'in a transaction that has ended',
    async (db, req, write) => {
      await nested(() => begin(req));
      await write();
      await nested(async () => {
        await db.commitTransaction(req.transactionID);
        delete req.transactionID;
      });
    },
  ],
]) {
  test(`a document saved ${title} does not wait for the transaction of another one`, async () => {
    const { db, ran, register, req, rollback, warnings } = await openRequest();
    const write = () => db.updateOne({ collection: 'orders', id: 1, req });

    await nested(rollback);
    await write();
    await save(db, req, write);
    await nested(() => begin(req));
    register('a');
    await nested(rollback);
    await setImmediate();

    assert.deepEqual(ran, ['a']);
    assert.deepEqual(warnings(), []);
  });
}

test('a callback waits for the transaction that its own flow began after a write outside any', async () => {
  const { db, ran, register, req, rollback, warnings } = await openRequest();

  await nested(rollback);
  await db.updateOne({ collection: 'orders', id: 1, req });
  await begin(req);
  register('a');
  await setImmediate();
  assert.deepEqual(ran, []);
  await db.commitTransaction(req.transactionID);

  assert.deepEqual(ran, ['a']);
  assert.deepEqual(warnings(), []);
});

// Postgres answers COMMIT on an aborted transaction without an error, and no callback waits yet.
for (const [title, execute, expected] of [
  ['aborted', () => Promise.reject(new Error('aborted')), []],
  ['kept', async () => {}, ['a']],
]) {
  test(`a callback registered after another flow committed knows that Postgres ${title} the write`, async () => {
    const statements = [];
    const { db, ran, register, req, warnings } = await openRequest({
      execute: (statement) => {
        statements.push(statement);

        return execute();
      },
      name: 'postgres',
    });

    await db.updateOne({ collection: 'orders', id: 1, req });
    await nested(async () => {
      await db.commitTransaction(req.transactionID);
      delete req.transactionID;
    });
    register('a');
    await setImmediate();

    assert.deepEqual(statements, ['select 1']);
    assert.deepEqual(ran, expected);
    assert.deepEqual(
      warnings(),
      expected.length > 0 ? [] : [[DROPPED, 'a']],
    );
  });
}

test('a write without a request changes no record', async () => {
  const { db, ran, register, req, rollback } = await openRequest();

  await db.updateOne({ collection: 'orders', id: 1, req });
  await nested(rollback);
  await db.updateOne({ collection: 'logs', id: 1 });
  register('a');
  await setImmediate();

  assert.deepEqual(ran, []);
});

// The adapter waits for the ID and writes inside the transaction.
test('a write that waits for its transaction to begin is part of it', async () => {
  const { db, ran, register, req, rollback, warnings } = await openRequest();
  await nested(rollback);
  const begun = begin(req);

  await db.updateOne({ collection: 'orders', id: 1, req });
  await begun;
  await nested(rollback);
  // The last write of the request is now one that was saved.
  await nested(() => db.updateOne({ collection: 'orders', id: 2, req }));
  register('a');
  await setImmediate();

  assert.deepEqual(ran, []);
  assert.deepEqual(warnings(), [[DROPPED, 'a']]);
});

test('a write whose transaction cannot begin stays unknown', async () => {
  const { db, ran, register, req, warnings } = await openRequest();
  const failed = Promise.reject(new Error('no connection'));
  const request = { ...req, transactionID: failed };

  await db.updateOne({ collection: 'orders', id: 1, req: request });
  await assert.rejects(failed, /no connection/);
  delete request.transactionID;
  register('a', request);
  await setImmediate();

  assert.deepEqual(ran, ['a']);
  assert.deepEqual(warnings(), []);
});

test('a rollback while the ID of a write is pending drops its callback', async () => {
  const { db, ran, register, req, warnings } = await openRequest();
  const id = req.transactionID;
  const request = { ...req, transactionID: Promise.resolve(id) };

  await db.updateOne({ collection: 'orders', id: 1, req: request });
  request.transactionID = id;
  const sent = db.rollbackTransaction(id);
  await null;
  register('a', request);
  await sent;
  await setImmediate();

  assert.deepEqual(ran, []);
  assert.deepEqual(warnings(), [[DROPPED, 'a']]);
});

test('a frozen request can write and register', async () => {
  const { db, ran, register, req } = await openRequest();
  const frozen = Object.freeze({ ...req });

  await db.updateOne({ collection: 'orders', id: 1, req: frozen });
  register('a', frozen);
  await db.commitTransaction(frozen.transactionID);

  assert.deepEqual(ran, ['a']);
});

test(
  'a record does not keep the request alive',
  { timeout: 60_000 },
  async () => {
    const url = (path) => JSON.stringify(new URL(path, import.meta.url).href);
    const script = `
    import { setImmediate } from 'node:timers/promises';
    import { afterCommitPlugin, runAfterCommit } from ${url('../dist/index.js')};
    import { fakePayload } from ${url('./fake-payload.mjs')};

    const { payload } = fakePayload({ sessions: true, writes: true });
    await afterCommitPlugin()({}).onInit(payload);

    // Not an async function, so its record stays with the rest of this script.
    function write(transactionID) {
      const req = { payload, transactionID };
      const written = payload.db.updateOne({ collection: 'orders', id: 1, req });
      runAfterCommit(req, 'a', () => void req);

      return { request: new WeakRef(req), written };
    }

    const id = await payload.db.beginTransaction();
    const { request, written } = write(id);
    await written;
    await payload.db.commitTransaction(id);
    await setImmediate();
    globalThis.gc();
    console.log(request.deref() === undefined ? 'collected' : 'alive');
  `;
    const { stdout } = await promisify(execFile)(process.execPath, [
      '--expose-gc',
      '--input-type=module',
      '--eval',
      script,
    ]);

    assert.equal(stdout.trim(), 'collected');
  },
);
