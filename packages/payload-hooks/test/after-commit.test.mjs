import assert from 'node:assert/strict';
import { cp, rm } from 'node:fs/promises';
import { test } from 'node:test';
import { setImmediate } from 'node:timers';
import { URL } from 'node:url';

import { createTestLogger } from '@nexload-sdk/logger/testing';

import {
  afterCommitPlugin,
  isAfterCommitInstalled,
  runAfterCommit,
} from '../dist/index.js';
import { deferred, fakePayload } from './fake-payload.mjs';

async function init(payload, options) {
  const config = afterCommitPlugin(options)({});
  await config.onInit(payload);
}

const tick = () => new Promise((resolve) => setImmediate(resolve));

test('runs callbacks after commit in registration order', async () => {
  const { payload, calls } = fakePayload();
  await init(payload);

  const ran = [];
  const req = { payload, transactionID: 'tx1' };
  runAfterCommit(req, 'a', () => {
    ran.push('a');
  });
  runAfterCommit(req, 'b', () => {
    ran.push('b');
  });

  assert.deepEqual(ran, []);

  await payload.db.commitTransaction('tx1');

  assert.deepEqual(ran, ['a', 'b']);
  assert.ok(calls.some(([op, id]) => op === 'commit' && id === 'tx1'));
});

test('drops callbacks on rollback', async () => {
  const { payload } = fakePayload();
  await init(payload);

  const ran = [];
  runAfterCommit({ payload, transactionID: 'tx1' }, 'a', () => {
    ran.push('a');
  });

  await payload.db.rollbackTransaction('tx1');
  await payload.db.commitTransaction('tx1');

  assert.deepEqual(ran, []);
});

test('same key in one transaction: last wins, first position kept', async () => {
  const { payload } = fakePayload();
  await init(payload);

  const ran = [];
  const req = { payload, transactionID: 'tx1' };
  runAfterCommit(req, 'a', () => {
    ran.push('a1');
  });
  runAfterCommit(req, 'b', () => {
    ran.push('b');
  });
  runAfterCommit(req, 'a', () => {
    ran.push('a2');
  });

  await payload.db.commitTransaction('tx1');

  assert.deepEqual(ran, ['a2', 'b']);
});

test('same key in different transactions runs for each', async () => {
  const { payload } = fakePayload();
  await init(payload);

  const ran = [];
  runAfterCommit({ payload, transactionID: 'tx1' }, 'a', () => {
    ran.push('tx1');
  });
  runAfterCommit({ payload, transactionID: 'tx2' }, 'a', () => {
    ran.push('tx2');
  });

  await payload.db.commitTransaction('tx1');
  await payload.db.commitTransaction('tx2');

  assert.equal(ran.length, 2);
});

test('no transaction runs on the next microtask', async () => {
  const { payload } = fakePayload();
  await init(payload);

  const ran = [];
  runAfterCommit({ payload, transactionID: undefined }, 'a', () => {
    ran.push('a');
  });

  assert.deepEqual(ran, []);

  await tick();

  assert.deepEqual(ran, ['a']);
});

test('promise transaction id waits for commit', async () => {
  const { payload } = fakePayload();
  await init(payload);

  const ran = [];
  runAfterCommit({ payload, transactionID: Promise.resolve('tx1') }, 'a', () => {
    ran.push('a');
  });

  await tick();
  assert.deepEqual(ran, []);

  await payload.db.commitTransaction('tx1');
  assert.deepEqual(ran, ['a']);
});

test('promise resolving to null runs immediately', async () => {
  const { payload } = fakePayload();
  await init(payload);

  const ran = [];
  runAfterCommit({ payload, transactionID: Promise.resolve(null) }, 'a', () => {
    ran.push('a');
  });

  await tick();
  assert.deepEqual(ran, ['a']);
});

test('rejected transaction promise drops the callback', async () => {
  const { payload } = fakePayload();
  await init(payload);

  const ran = [];
  const rejected = Promise.reject(new Error('x'));
  rejected.catch(() => {});

  runAfterCommit({ payload, transactionID: rejected }, 'a', () => {
    ran.push('a');
  });

  await tick();
  await payload.db.commitTransaction('tx1');

  assert.deepEqual(ran, []);
});

test('commit failure drops callbacks and rethrows', async () => {
  const { payload } = fakePayload();
  payload.db.commitTransaction = async () => {
    throw new Error('commit failed');
  };
  await init(payload);

  const ran = [];
  runAfterCommit({ payload, transactionID: 'tx1' }, 'a', () => {
    ran.push('a');
  });

  await assert.rejects(payload.db.commitTransaction('tx1'), /commit failed/);

  assert.deepEqual(ran, []);
  await tick();
  assert.deepEqual(ran, []);
});

test('failing callback is logged and others still run', async () => {
  const { payload } = fakePayload();
  const { logger, entries } = createTestLogger();
  await init(payload, { logger });

  const ran = [];
  const req = { payload, transactionID: 'tx1' };
  runAfterCommit(req, 'a', () => {
    throw new Error('boom');
  });
  runAfterCommit(req, 'b', () => {
    ran.push('b');
  });

  await payload.db.commitTransaction('tx1');

  assert.deepEqual(ran, ['b']);
  const failures = entries.filter(
    (entry) => entry.event === 'payload-hooks.after_commit.callback_failed',
  );
  assert.equal(failures.length, 1);
  assert.equal(failures[0].key, 'a');
});

test('throws when the plugin is not installed', () => {
  assert.throws(
    () => runAfterCommit({ payload: { db: {} }, transactionID: 'tx1' }, 'a', () => {}),
    { message: '[payload-hooks] runAfterCommit requires afterCommitPlugin()' },
  );
});

test('installs once per payload instance', async () => {
  const { payload, calls } = fakePayload();
  await init(payload);
  await init(payload);

  const ran = [];
  runAfterCommit({ payload, transactionID: 'tx1' }, 'a', () => {
    ran.push('a');
  });

  await payload.db.commitTransaction('tx1');

  assert.deepEqual(ran, ['a']);
  assert.equal(calls.filter(([c]) => c === 'commit').length, 1);
});

test('preserves the consumer onInit', async () => {
  const { payload } = fakePayload();
  const ran = [];

  const config = afterCommitPlugin()({
    onInit: async (p) => {
      runAfterCommit({ payload: p, transactionID: 'tx1' }, 'seed', () => {
        ran.push('seed');
      });
    },
  });

  await config.onInit(payload);
  await payload.db.commitTransaction('tx1');

  assert.deepEqual(ran, ['seed']);
});

test('nested registration during flush runs', async () => {
  const { payload } = fakePayload();
  await init(payload);

  const ran = [];
  runAfterCommit({ payload, transactionID: 'tx1' }, 'a', () => {
    ran.push('a');
    runAfterCommit({ payload, transactionID: undefined }, 'b', () => {
      ran.push('b');
    });
  });

  await payload.db.commitTransaction('tx1');
  await tick();

  assert.deepEqual(ran, ['a', 'b']);
});

test('isolates payload instances', async () => {
  const first = fakePayload();
  const second = fakePayload();
  await init(first.payload);
  await init(second.payload);

  const ran = [];
  runAfterCommit({ payload: first.payload, transactionID: 'tx1' }, 'a', () => {
    ran.push('first');
  });

  await second.payload.db.commitTransaction('tx1');
  assert.deepEqual(ran, []);

  await first.payload.db.commitTransaction('tx1');
  assert.deepEqual(ran, ['first']);
});

test('destroy clears pending callbacks', async () => {
  const { payload, calls } = fakePayload();
  await init(payload);

  const ran = [];
  runAfterCommit({ payload, transactionID: 'tx1' }, 'a', () => {
    ran.push('a');
  });

  await payload.db.destroy();
  await payload.db.commitTransaction('tx1');

  assert.deepEqual(ran, []);
  assert.ok(calls.some(([op]) => op === 'destroy'));
});

test('nested registration with the same req during flush runs', async () => {
  const { payload } = fakePayload();
  await init(payload);

  const ran = [];
  const req = { payload, transactionID: 'tx1' };
  runAfterCommit(req, 'a', () => {
    ran.push('a');
    runAfterCommit(req, 'b', () => {
      ran.push('b');
    });
  });

  await payload.db.commitTransaction('tx1');

  assert.deepEqual(ran, ['a', 'b']);

  await payload.db.commitTransaction('tx1');
  assert.deepEqual(ran, ['a', 'b']);
});

test('nested async registration joins the active flush in order', async () => {
  const { payload } = fakePayload();
  await init(payload);

  const ran = [];
  const req = { payload, transactionID: 'tx1' };
  runAfterCommit(req, 'a', () => {
    ran.push('a');
    runAfterCommit(req, 'c', async () => {
      await tick();
      ran.push('c');
    });
  });
  runAfterCommit(req, 'b', () => {
    ran.push('b');
  });

  await payload.db.commitTransaction('tx1');

  assert.deepEqual(ran, ['a', 'b', 'c']);
});

test('throwing logger does not reject commit', async () => {
  const { payload } = fakePayload();
  const logger = {
    error() {
      throw new Error('log down');
    },
  };
  await init(payload, { logger });

  const ran = [];
  const req = { payload, transactionID: 'tx1' };
  runAfterCommit(req, 'a', () => {
    throw new Error('boom');
  });
  runAfterCommit(req, 'b', () => {
    ran.push('b');
  });

  await assert.doesNotReject(payload.db.commitTransaction('tx1'));
  assert.deepEqual(ran, ['b']);
});

test('two installed copies share installation', async () => {
  const root = new URL('../', import.meta.url);
  const copy = new URL('node_modules/.cache/copies/shared-installation/', root);
  await rm(copy, { recursive: true, force: true });
  await cp(new URL('dist', root), new URL('dist', copy), { recursive: true });
  await cp(new URL('package.json', root), new URL('package.json', copy));
  const second = await import(new URL('dist/index.js', copy));
  assert.notEqual(second.runAfterCommit, runAfterCommit);

  const { payload } = fakePayload();
  await init(payload);

  const ran = [];
  second.runAfterCommit({ payload, transactionID: 'tx1' }, 'a', () => {
    ran.push('a');
  });

  await payload.db.commitTransaction('tx1');
  assert.deepEqual(ran, ['a']);
});

test('re-registering a running key during flush does not loop', async () => {
  const { payload } = fakePayload();
  await init(payload);

  const ran = [];
  const req = { payload, transactionID: 'tx1' };
  const fn = () => {
    ran.push('a');
    runAfterCommit(req, 'a', fn);
  };
  runAfterCommit(req, 'a', fn);

  await payload.db.commitTransaction('tx1');

  assert.deepEqual(ran, ['a']);
});

test('re-registering a pending key during flush replaces it', async () => {
  const { payload } = fakePayload();
  await init(payload);

  const ran = [];
  const req = { payload, transactionID: 'tx1' };
  runAfterCommit(req, 'a', () => {
    ran.push('a');
    runAfterCommit(req, 'b', () => {
      ran.push('b2');
    });
  });
  runAfterCommit(req, 'b', () => {
    ran.push('b1');
  });

  await payload.db.commitTransaction('tx1');

  assert.deepEqual(ran, ['a', 'b2']);
});

test('registration during an in-flight commit runs after it', async () => {
  const { payload } = fakePayload();
  let releaseCommit;
  const originalCommit = payload.db.commitTransaction;
  payload.db.commitTransaction = async (id) => {
    await new Promise((resolve) => {
      releaseCommit = resolve;
    });
    await originalCommit(id);
  };
  await init(payload);

  const ran = [];
  const req = { payload, transactionID: 'tx1' };
  runAfterCommit(req, 'a', () => {
    ran.push('a');
  });

  const committing = payload.db.commitTransaction('tx1');
  await tick();
  runAfterCommit(req, 'b', () => {
    ran.push('b');
  });
  releaseCommit();
  await committing;

  assert.deepEqual(ran, ['a', 'b']);
});

test('registration during a failing commit is dropped', async () => {
  const { payload } = fakePayload();
  let failCommit;
  let attempts = 0;
  payload.db.commitTransaction = () => {
    attempts += 1;
    if (attempts > 1) return Promise.resolve();

    return new Promise((_resolve, reject) => {
      failCommit = () => reject(new Error('commit failed'));
    });
  };
  await init(payload);

  const ran = [];
  const req = { payload, transactionID: 'tx1' };
  const committing = payload.db.commitTransaction('tx1');
  await tick();
  runAfterCommit(req, 'a', () => {
    ran.push('a');
  });
  failCommit();
  await assert.rejects(committing, /commit failed/);

  await payload.db.commitTransaction('tx1');
  await tick();
  assert.deepEqual(ran, []);
});

test('destroy during a flush stops the remaining callbacks', async () => {
  const { payload, calls } = fakePayload();
  await init(payload);

  const ran = [];
  const req = { payload, transactionID: 'tx1' };
  runAfterCommit(req, 'a', async () => {
    ran.push('a');
    await payload.db.destroy();
  });
  runAfterCommit(req, 'b', () => {
    ran.push('b');
  });

  await payload.db.commitTransaction('tx1');

  assert.deepEqual(ran, ['a']);
  assert.ok(calls.some(([op]) => op === 'destroy'));
});

test('isAfterCommitInstalled reports whether the plugin ran onInit for a payload', async () => {
  const { payload } = fakePayload();

  assert.equal(isAfterCommitInstalled(payload), false);

  await afterCommitPlugin()({}).onInit(payload);

  assert.equal(isAfterCommitInstalled(payload), true);
});

// Payload calls `config.db.init` before it sets `payload.db`.
function bootConfig() {
  const { payload: stub, calls } = fakePayload();
  const payload = {};
  const built = {
    db: { name: 'fake', defaultIDType: 'number', allowIDOnCreate: true, init: () => stub.db },
  };

  return { built, calls, payload };
}

test('installs when Payload creates the adapter, before onInit', async () => {
  const { built, calls, payload } = bootConfig();
  const config = afterCommitPlugin()(built);

  assert.equal(isAfterCommitInstalled(payload), false);
  const db = config.db.init({ payload });
  assert.equal(payload.db, undefined);
  assert.equal(isAfterCommitInstalled(payload), true);

  const ran = [];
  runAfterCommit({ payload, transactionID: 'tx1' }, 'a', () => {
    ran.push('a');
  });
  assert.deepEqual(ran, []);
  await db.commitTransaction('tx1');

  assert.deepEqual(ran, ['a']);
  assert.deepEqual(calls, [['commit', 'tx1']]);
});

test('onInit after the adapter was created does not install again', async () => {
  const { built, calls, payload } = bootConfig();
  const config = afterCommitPlugin()(built);
  payload.db = config.db.init({ payload });
  const { commitTransaction } = payload.db;
  await config.onInit(payload);
  assert.equal(payload.db.commitTransaction, commitTransaction);

  const ran = [];
  runAfterCommit({ payload, transactionID: 'tx1' }, 'a', () => {
    ran.push('a');
  });
  await payload.db.commitTransaction('tx1');

  assert.deepEqual(ran, ['a']);
  assert.deepEqual(calls, [['commit', 'tx1']]);
});

test('keeps the other properties of config.db', () => {
  const { built } = bootConfig();
  const original = { ...built.db };
  const { init: wrapped, ...rest } = afterCommitPlugin()(built).db;

  assert.deepEqual(rest, { name: 'fake', defaultIDType: 'number', allowIDOnCreate: true });
  assert.notEqual(wrapped, original.init);
  assert.deepEqual(built.db, original, 'the incoming config is not changed');
});

test('adds no db to a config without one', () => {
  assert.equal('db' in afterCommitPlugin()({}), false);
});

test('the first-listed plugin gives the logger', async () => {
  const first = createTestLogger();
  const second = createTestLogger();
  const { built, payload } = bootConfig();
  const config = afterCommitPlugin({ logger: second.logger })(
    afterCommitPlugin({ logger: first.logger })(built),
  );
  payload.db = config.db.init({ payload });
  await config.onInit(payload);

  runAfterCommit({ payload, transactionID: 'tx1' }, 'a', () => {
    throw new Error('boom');
  });
  await payload.db.commitTransaction('tx1');

  assert.deepEqual(
    first.entries.map(({ event, key }) => ({ event, key })),
    [{ event: 'payload-hooks.after_commit.callback_failed', key: 'a' }],
  );
  assert.deepEqual(second.entries, []);
});

// Payload calls `config.db.init` again when the same object is initialized again, and gets a new adapter.
function rebootConfig(options) {
  const adapters = [];
  const payload = {};
  const config = afterCommitPlugin(options)({
    db: {
      name: 'fake',
      init: () => {
        const { calls, payload: stub } = fakePayload();
        adapters.push(calls);

        return stub.db;
      },
    },
  });

  return { adapters, config, payload };
}

test('a second init of one payload uses the new adapter and its own queue', async () => {
  const { adapters, config, payload } = rebootConfig();
  const ran = [];
  const register = (value) =>
    runAfterCommit({ payload, transactionID: 'tx1' }, 'a', () => {
      ran.push(value);
    });

  const first = config.db.init({ payload });
  register('first');
  payload.db = config.db.init({ payload });
  await config.onInit(payload);
  await payload.db.commitTransaction('tx1');
  assert.deepEqual(ran, [], 'the queue of the first adapter does not reach the second');

  register('second');
  await payload.db.commitTransaction('tx1');

  assert.deepEqual(ran, ['second']);
  assert.notEqual(first, payload.db);
  assert.deepEqual(adapters, [[], [['commit', 'tx1'], ['commit', 'tx1']]]);
});

test('onInit installs on the new adapter when config.db was replaced', async () => {
  const { payload } = fakePayload();
  await init(payload);
  payload.db = fakePayload().payload.db;
  await init(payload);

  const ran = [];
  runAfterCommit({ payload, transactionID: 'tx1' }, 'a', () => {
    ran.push('a');
  });
  await payload.db.commitTransaction('tx1');

  assert.deepEqual(ran, ['a']);
});

test('onInit installs when a later plugin replaced config.db', async () => {
  const { built, payload } = bootConfig();
  const replacement = fakePayload().payload.db;
  const config = {
    ...afterCommitPlugin()(built),
    db: { name: 'other', init: () => replacement },
  };
  payload.db = config.db.init({ payload });
  assert.equal(isAfterCommitInstalled(payload), false);

  await config.onInit(payload);

  const ran = [];
  runAfterCommit({ payload, transactionID: 'tx1' }, 'a', () => {
    ran.push('a');
  });
  await payload.db.commitTransaction('tx1');
  assert.deepEqual(ran, ['a']);
});

test('the last-listed plugin gives the logger when the installation happens in onInit', async () => {
  const first = createTestLogger();
  const last = createTestLogger();
  const { payload } = fakePayload();
  const config = afterCommitPlugin({ logger: last.logger })(
    afterCommitPlugin({ logger: first.logger })({}),
  );
  await config.onInit(payload);

  runAfterCommit({ payload, transactionID: 'tx1' }, 'a', () => {
    throw new Error('boom');
  });
  await payload.db.commitTransaction('tx1');

  assert.deepEqual(first.entries, []);
  assert.deepEqual(
    last.entries.map(({ event, key }) => ({ event, key })),
    [{ event: 'payload-hooks.after_commit.callback_failed', key: 'a' }],
  );
});

test('a later plugin that copies the adapter keeps every callback, once', async () => {
  const { built, calls, payload } = bootConfig();
  const config = afterCommitPlugin()(built);
  payload.db = { ...config.db.init({ payload }) };

  const ran = [];
  const req = { payload, transactionID: 'tx1' };
  runAfterCommit(req, 'a', () => {
    ran.push('a');
  });
  await config.onInit(payload);
  runAfterCommit(req, 'b', () => {
    ran.push('b');
  });
  await payload.db.commitTransaction('tx1');

  assert.deepEqual(ran, ['a', 'b']);
  assert.deepEqual(calls, [['commit', 'tx1']]);
});

const WARNING = {
  aborted: 'payload-hooks.after_commit.transaction_aborted',
  dropped: 'payload-hooks.after_commit.callback_dropped',
};

/** A payload on a stub adapter with sessions, one open transaction, and a list of the callbacks that ran. */
async function openTransaction(options) {
  const { logger, entries } = createTestLogger();
  const { payload, calls, sent } = fakePayload({ sessions: true, ...options });
  await init(payload, { logger });
  const { db } = payload;
  const id = await db.beginTransaction?.();
  const ran = [];
  const register = (key, transactionID = id, work = () => {}) =>
    runAfterCommit({ payload, transactionID }, key, () => {
      ran.push(key);

      return work();
    });

  return { calls, db, entries, id, payload, ran, register, sent };
}

test('a rollback during COMMIT keeps the callbacks of a transaction that commits', async () => {
  const commit = deferred();
  const { db, id, ran, register, sent } = await openTransaction({ onCommit: () => commit.promise });
  register('a');

  const committing = db.commitTransaction(id);
  await tick();
  await db.rollbackTransaction(id);
  register('b');
  commit.resolve();
  await committing;

  assert.deepEqual(ran, ['a', 'b']);
  assert.deepEqual(sent, ['COMMIT']);
});

test('a rollback during a COMMIT that fails runs nothing', async () => {
  const commit = deferred();
  const { db, id, ran, register } = await openTransaction({ onCommit: () => commit.promise });
  register('a');

  const committing = db.commitTransaction(id);
  await tick();
  await db.rollbackTransaction(id);
  commit.reject(new Error('commit failed'));

  await assert.rejects(committing, /commit failed/);
  await tick();
  assert.deepEqual(ran, []);
});

test('a rollback while the transaction is probed does not undo the commit', async () => {
  const probe = deferred();
  const { db, id, ran, register, sent } = await openTransaction({
    name: 'postgres',
    execute: () => probe.promise,
  });
  register('a');

  const committing = db.commitTransaction(id);
  await tick();
  await db.rollbackTransaction(id);
  probe.resolve();
  await committing;

  assert.deepEqual(sent, ['COMMIT']);
  assert.deepEqual(ran, ['a']);
});

test('two commits of one ID wait for one COMMIT and run the callbacks once', async () => {
  const commit = deferred();
  const { db, id, ran, register, sent } = await openTransaction({ onCommit: () => commit.promise });
  register('a');

  let settled = 0;
  const both = [db.commitTransaction(id), db.commitTransaction(id)].map((commits) =>
    commits.then(() => {
      settled += 1;
    }),
  );
  await tick();
  assert.deepEqual(ran, []);
  assert.equal(settled, 0);

  commit.resolve();
  await Promise.all(both);

  assert.deepEqual(ran, ['a']);
  assert.deepEqual(sent, ['COMMIT']);
});

test('both callers see the failure of the one COMMIT', async () => {
  const { db, id, ran, register, sent } = await openTransaction({
    onCommit: async () => {
      await tick();
      throw new Error('commit failed');
    },
  });
  register('a');

  const results = await Promise.allSettled([db.commitTransaction(id), db.commitTransaction(id)]);

  assert.deepEqual(
    results.map(({ reason, status }) => [status, reason?.message]),
    [['rejected', 'commit failed'], ['rejected', 'commit failed']],
  );
  assert.deepEqual(sent, ['COMMIT']);
  assert.deepEqual(ran, []);
});

test('a callback can end its own transaction again without a wait for itself', async () => {
  const { db, id, payload, sent } = await openTransaction();
  const ran = [];
  runAfterCommit({ payload, transactionID: id }, 'a', async () => {
    await db.commitTransaction(id);
    await db.rollbackTransaction(id);
    ran.push('a');
  });

  await db.commitTransaction(id);

  assert.deepEqual(ran, ['a']);
  assert.deepEqual(sent, ['COMMIT']);
});

for (const end of ['commitTransaction', 'rollbackTransaction']) {
  test(`a registration under an ended ID runs at once and stays nowhere (${end})`, async () => {
    const { db, id, ran, register } = await openTransaction();
    await db[end](id);

    for (let index = 0; index < 1000; index += 1) register(`late-${index}`);
    await tick();
    assert.equal(ran.length, 1000);

    await db.commitTransaction(id);
    assert.equal(ran.length, 1000);
  });
}

test('a registration while its transaction rolls back is dropped, with a warning', async () => {
  const rollback = deferred();
  const { db, entries, id, ran, register } = await openTransaction({
    onRollback: () => rollback.promise,
  });
  register('a');

  const rollingBack = db.rollbackTransaction(id);
  await tick();
  register('b');
  rollback.resolve();
  await rollingBack;
  await tick();

  assert.deepEqual(ran, []);
  assert.deepEqual(
    entries.map(({ event, key, level, reason }) => ({ event, key, level, reason })),
    [{ event: WARNING.dropped, key: 'b', level: 'warn', reason: 'rolled_back' }],
  );
});

test('a commit without an ID or with an ended one only reaches the adapter', async () => {
  const { calls, db, id, ran, sent } = await openTransaction();
  await db.commitTransaction(id);

  await db.commitTransaction(id);
  await db.commitTransaction(undefined);
  await db.rollbackTransaction(undefined);

  assert.deepEqual(calls, [['commit', id], ['commit', id], ['commit', undefined], ['rollback', undefined]]);
  assert.deepEqual(sent, ['COMMIT']);
  assert.deepEqual(ran, []);
});

test('an aborted Postgres transaction drops the callbacks and still sends COMMIT', async () => {
  const aborted = new Error('current transaction is aborted');
  const { db, entries, id, ran, register, sent } = await openTransaction({
    name: 'postgres',
    execute: async () => {
      throw aborted;
    },
  });
  register('a');
  register('b');

  await db.commitTransaction(id);
  await tick();

  assert.deepEqual(ran, []);
  assert.deepEqual(sent, ['COMMIT']);
  assert.equal(entries.length, 1);
  assert.equal(entries[0].event, WARNING.aborted);
  assert.equal(entries[0].level, 'warn');
  assert.equal(entries[0].callbacks, 2);
  assert.equal(entries[0].err.message, aborted.message);
});

test('a registration while the COMMIT of an aborted transaction is sent is dropped, with a warning', async () => {
  const commit = deferred();
  const { db, entries, id, ran, register } = await openTransaction({
    name: 'postgres',
    execute: async () => {
      throw new Error('current transaction is aborted');
    },
    onCommit: () => commit.promise,
  });
  register('a');

  const committing = db.commitTransaction(id);
  await tick();
  register('b');
  commit.resolve();
  await committing;
  await tick();

  assert.deepEqual(ran, []);
  assert.deepEqual(entries.map(({ event }) => event), [WARNING.aborted, WARNING.dropped]);
});

test('a lost connection rejects the commit and runs nothing', async () => {
  const lost = async () => {
    throw new Error('connection lost');
  };
  const { db, id, ran, register } = await openTransaction({ name: 'postgres', execute: lost, onCommit: lost });
  register('a');

  await assert.rejects(db.commitTransaction(id), /connection lost/);
  await tick();
  assert.deepEqual(ran, []);
});

test('probes a Postgres transaction once, before COMMIT', async () => {
  const order = [];
  const { db, id, ran, register } = await openTransaction({
    name: 'postgres',
    execute: async (statement) => {
      order.push(statement);
    },
    onCommit: async () => {
      order.push('COMMIT');
    },
  });
  register('a');

  await db.commitTransaction(id);

  assert.deepEqual(order, ['select 1', 'COMMIT']);
  assert.deepEqual(ran, ['a']);
});

test('no probe without callbacks and writes, on other adapters, or without execute', async () => {
  let probes = 0;
  const execute = async () => {
    probes += 1;
  };

  const empty = await openTransaction({ name: 'postgres', execute });
  await empty.db.commitTransaction(empty.id);

  for (const options of [{ name: 'sqlite', execute }, { name: 'postgres' }]) {
    const { db, id, ran, register } = await openTransaction(options);
    register('a');
    await db.commitTransaction(id);
    assert.deepEqual(ran, ['a']);
  }

  const { payload } = fakePayload({ name: 'postgres' });
  await init(payload);
  const ran = [];
  runAfterCommit({ payload, transactionID: 'tx1' }, 'a', () => {
    ran.push('a');
  });
  await payload.db.commitTransaction('tx1');

  assert.deepEqual(ran, ['a']);
  assert.equal(probes, 0);
});

test('a logger that throws does not change the outcome of an aborted transaction', async () => {
  const { payload, sent } = fakePayload({
    name: 'postgres',
    sessions: true,
    execute: async () => {
      throw new Error('current transaction is aborted');
    },
  });
  const fail = () => {
    throw new Error('log down');
  };
  await init(payload, { logger: { error: fail, warn: fail } });
  const id = await payload.db.beginTransaction();
  const ran = [];
  runAfterCommit({ payload, transactionID: id }, 'a', () => {
    ran.push('a');
  });

  await payload.db.commitTransaction(id);

  assert.deepEqual(ran, []);
  assert.deepEqual(sent, ['COMMIT']);
});

test('destroy while COMMIT is in flight drops what waited and keeps what comes later', async () => {
  const commit = deferred();
  const { db, id, ran, register } = await openTransaction({ onCommit: () => commit.promise });
  register('a');

  const committing = db.commitTransaction(id);
  await tick();
  await db.destroy();
  register('b');
  await tick();
  assert.deepEqual(ran, []);
  commit.resolve();
  await committing;

  assert.deepEqual(ran, ['b']);
});

test('a caller that waited for the COMMIT of another one can register at any time after it', async () => {
  for (let turns = 0; turns <= 10; turns += 1) {
    const { db, id, ran, register } = await openTransaction({ onCommit: () => tick() });
    register('a');

    const first = db.commitTransaction(id);
    await db.commitTransaction(id);
    for (let turn = 0; turn < turns; turn += 1) await null;
    register('late');
    await first;
    await tick();

    assert.deepEqual(ran, ['a', 'late'], `after ${turns} microtasks`);
  }
});

// The end of a flush takes some microtasks, and a registration can fall on each of them.
for (const waiting of [[], ['a']]) {
  test(`no registration around the end of a flush is lost (${waiting.length} waiting)`, async () => {
    for (let turns = 0; turns <= 20; turns += 1) {
      const { db, id, ran, register } = await openTransaction();

      for (const key of waiting) register(key);

      const committing = db.commitTransaction(id);

      for (let turn = 0; turn < turns; turn += 1) await null;
      register('late');
      await committing;
      await tick();

      assert.deepEqual(ran, [...waiting, 'late'], `after ${turns} microtasks`);
    }
  });
}

test('work that a callback does not wait for can register at any time', async () => {
  for (let turns = 0; turns <= 10; turns += 1) {
    const { db, id, ran, register } = await openTransaction();
    register('a', id, () => {
      void (async () => {
        for (let turn = 0; turn < turns; turn += 1) await null;
        register('late');
      })();
    });

    await db.commitTransaction(id);
    await tick();

    assert.deepEqual(ran, ['a', 'late'], `after ${turns} microtasks`);
  }
});

// Without `sessions` the adapter does not tell that the ID has ended, so the callback waits for the next commit.
test('a flush that ends keeps a new transaction with the same ID', async () => {
  for (let turns = 0; turns <= 20; turns += 1) {
    const { db, ran, register } = await openTransaction({ sessions: false });
    register('a', 'tx1');

    const first = db.commitTransaction('tx1');

    for (let turn = 0; turn < turns; turn += 1) await null;
    register('b', 'tx1');
    await first;
    await db.commitTransaction('tx1');

    assert.deepEqual(ran, ['a', 'b'], `after ${turns} microtasks`);
  }
});

test('a callback that is registered after a destroy during the flush still runs', async () => {
  const { db, id, ran, register } = await openTransaction();
  register('a', id, async () => {
    await db.destroy();
    register('c');
  });
  register('b');

  await db.commitTransaction(id);
  await tick();

  assert.deepEqual(ran, ['a', 'c']);
});
