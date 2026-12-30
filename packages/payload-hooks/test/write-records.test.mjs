import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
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

// Payload creates a user in a function whose record does not reach the hooks of that user, so they find an older one.
test('a callback of a write in the next transaction joins it, also when its own write is not known', async () => {
  const { db, ran, register, req, rollback, warnings } = await openRequest();

  await db.updateOne({ collection: 'orders', id: 1, req });
  await nested(rollback);
  req.transactionID = await db.beginTransaction();
  await nested(() => db.create({ collection: 'users', data: {}, req }));
  register('user');
  await db.commitTransaction(req.transactionID);

  assert.deepEqual(ran, ['user']);
  assert.deepEqual(warnings(), []);
});

test('a write without a request changes no record', async () => {
  const { db, ran, register, req, rollback } = await openRequest();

  await db.updateOne({ collection: 'orders', id: 1, req });
  await nested(rollback);
  await db.updateOne({ collection: 'logs', id: 1 });
  register('a');
  await setImmediate();

  assert.deepEqual(ran, []);
});

test('a write that waits for its transaction to begin counts as unknown', async () => {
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
