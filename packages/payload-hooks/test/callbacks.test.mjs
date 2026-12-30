import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import process from 'node:process';
import { test } from 'node:test';
import { setImmediate } from 'node:timers/promises';
import { URL } from 'node:url';
import { promisify } from 'node:util';

import { createTestLogger } from '@nexload-sdk/logger/testing';

import {
  afterCommitPlugin,
  flushAfterCommit,
  runAfterCommit,
  transactionValue,
} from '../dist/index.js';
import { deferred, fakePayload } from './fake-payload.mjs';
import { importCopy } from './import-copy.mjs';

const BACKGROUND = { background: true };
const FAILED = 'payload-hooks.after_commit.callback_failed';

/** A payload on a stub adapter with sessions, with one open transaction and a request in it. */
async function openRequest(options) {
  const { payload } = fakePayload({ sessions: true, writes: true, ...options });
  const { entries, logger } = createTestLogger();
  await afterCommitPlugin({ logger })({}).onInit(payload);
  const { db } = payload;
  const id = await db.beginTransaction();

  return {
    commit: () => db.commitTransaction(id),
    db,
    failures: () =>
      entries.filter(({ event }) => event === FAILED).map(({ err, key }) => [key, err.message]),
    id,
    payload,
    ran: [],
    req: { payload, transactionID: id },
  };
}

/** Collects the promise rejections that nobody handles while `run` works. */
async function unhandledRejections(run) {
  const reasons = [];
  const collect = (reason) => reasons.push(reason);
  process.on('unhandledRejection', collect);

  try {
    await run();
    await setImmediate();
  } finally {
    process.off('unhandledRejection', collect);
  }

  return reasons;
}

const timers = () => process.getActiveResourcesInfo().filter((type) => type === 'Timeout').length;

test('two symbol keys with one description both run', async () => {
  const { commit, ran, req } = await openRequest();
  const [first, second] = [Symbol('batch'), Symbol('batch')];
  runAfterCommit(req, first, () => ran.push('first, replaced'));
  runAfterCommit(req, second, () => ran.push('second'));
  runAfterCommit(req, 'batch', () => ran.push('text'));
  runAfterCommit(req, first, () => ran.push('first'));

  await commit();

  assert.deepEqual(ran, ['first', 'second', 'text']);
});

test('two copies of the package share one queue and keep their symbol keys apart', async () => {
  const second = await importCopy('symbol-keys');
  assert.notEqual(second.runAfterCommit, runAfterCommit);
  const { commit, payload, ran, req } = await openRequest();

  const release = deferred();
  runAfterCommit(req, Symbol('batch'), () => ran.push('first'));
  second.runAfterCommit(req, Symbol('batch'), () => release.promise.then(() => ran.push('second')), BACKGROUND);
  const key = Symbol('value');
  const value = transactionValue(req, key, () => ({}));
  assert.ok(value);
  assert.equal(second.transactionValue(req, key, () => ({})), value);
  await commit();

  assert.deepEqual(ran, ['first']);
  const flushed = flushAfterCommit(payload);
  release.resolve();
  assert.equal(await flushed, true);
  assert.deepEqual(ran, ['first', 'second']);
});

test('a failing callback logs the description of its symbol key', async () => {
  const { commit, failures, req } = await openRequest();
  const fail = () => {
    throw new Error('boom');
  };
  runAfterCommit(req, Symbol('batch'), fail);
  runAfterCommit(req, Symbol(), fail);

  await commit();

  assert.deepEqual(failures(), [['batch', 'boom'], ['Symbol()', 'boom']]);
});

test('a warning has the description of a symbol key', async () => {
  const { entries, logger } = createTestLogger();
  const { payload } = fakePayload({ sessions: true, writes: true });
  await afterCommitPlugin({ logger })({}).onInit(payload);
  const { db } = payload;
  const req = { payload, transactionID: await db.beginTransaction() };
  const register = () => runAfterCommit(req, Symbol('batch'), () => {});
  // What this function writes does not reach the code below it.
  await (async () => {
    await null;
    await db.updateOne({ collection: 'orders', id: 1, req });
    await (async () => {
      await null;
      await db.rollbackTransaction(req.transactionID);
    })();
    register();
  })();
  register();

  assert.deepEqual(
    entries.map(({ event, key }) => [event, key]),
    [
      ['payload-hooks.after_commit.callback_dropped', 'batch'],
      ['payload-hooks.after_commit.callback_unverified', 'batch'],
    ],
  );
});

test('a background callback does not hold up the commit', async () => {
  const { commit, payload, ran, req } = await openRequest();
  const release = deferred();
  runAfterCommit(req, 'a', () => ran.push('a'));
  runAfterCommit(
    req,
    'bg',
    async () => {
      ran.push('bg started');
      await release.promise;
      ran.push('bg done');
    },
    BACKGROUND,
  );
  runAfterCommit(req, 'b', () => ran.push('b'));
  await setImmediate();
  assert.deepEqual(ran, []);

  await commit();

  assert.deepEqual(ran, ['a', 'bg started', 'b']);
  release.resolve();
  assert.equal(await flushAfterCommit(payload), true);
  assert.deepEqual(ran, ['a', 'bg started', 'b', 'bg done']);
});

test('a background callback of a transaction that rolls back never starts', async () => {
  const { db, id, ran, req } = await openRequest();
  runAfterCommit(req, 'bg', () => ran.push('bg'), BACKGROUND);

  await db.rollbackTransaction(id);
  await setImmediate();

  assert.deepEqual(ran, []);
});

test('the last registration of a key decides whether it runs in the background', async () => {
  const { commit, ran, req } = await openRequest();
  const work = async () => {
    await setImmediate();
    ran.push('done');
  };
  runAfterCommit(req, 'a', work, BACKGROUND);
  runAfterCommit(req, 'a', work);

  await commit();

  assert.deepEqual(ran, ['done']);
});

test('a failing background callback is logged and causes no unhandled rejection', async () => {
  const { commit, failures, payload, ran, req } = await openRequest();
  runAfterCommit(req, 'late', async () => {
    await setImmediate();
    throw new Error('late boom');
  }, BACKGROUND);
  runAfterCommit(req, 'sync', () => {
    throw new Error('sync boom');
  }, BACKGROUND);
  runAfterCommit(req, 'b', () => ran.push('b'));

  const unhandled = await unhandledRejections(async () => {
    await commit();
    assert.equal(await flushAfterCommit(payload), true);
  });

  assert.deepEqual(unhandled, []);
  assert.deepEqual(ran, ['b']);
  assert.deepEqual(failures(), [['sync', 'sync boom'], ['late', 'late boom']]);
});

test('a failing callback without a transaction is logged and causes no unhandled rejection', async () => {
  const { failures, payload } = await openRequest();

  const unhandled = await unhandledRejections(async () => {
    runAfterCommit({ payload }, 'a', () => {
      throw new Error('boom');
    });
    runAfterCommit({ payload }, 'b', () => Promise.reject(new Error('rejected')), BACKGROUND);
    assert.equal(await flushAfterCommit(payload), true);
  });

  assert.deepEqual(unhandled, []);
  assert.deepEqual(failures(), [['a', 'boom'], ['b', 'rejected']]);
});

test('with 100 background callbacks running, the commit awaits the next one', async () => {
  const { commit, db, payload, ran, req } = await openRequest();
  const slots = Array.from({ length: 100 }, () => deferred());

  for (const [index, slot] of slots.entries()) {
    runAfterCommit(req, `bg ${index}`, () => slot.promise, BACKGROUND);
  }

  await commit();
  /** Commits a transaction with one background callback and tells whether the commit waited for it. */
  const commitWaits = async () => {
    const transactionID = await db.beginTransaction();
    const work = deferred();
    runAfterCommit({ payload, transactionID }, 'next', async () => {
      ran.push('started');
      await work.promise;
    }, BACKGROUND);
    let settled = false;
    const committing = db.commitTransaction(transactionID).then(() => {
      settled = true;
    });
    await setImmediate();
    const waits = !settled;
    work.resolve();
    await committing;

    return waits;
  };

  assert.equal(await commitWaits(), true);
  assert.deepEqual(ran, ['started']);

  slots[0].resolve();
  await setImmediate();
  assert.equal(await commitWaits(), false);

  for (const slot of slots) slot.resolve();
  assert.equal(await flushAfterCommit(payload), true);
});

test('flush waits for background, immediate and awaited callbacks and for those they start', async () => {
  const { commit, payload, ran, req } = await openRequest();
  const work = (name) => async () => {
    await setImmediate();
    ran.push(name);
    // Without a transaction, so it is a callback of its own.
    runAfterCommit({ payload }, 'more', async () => {
      await setImmediate();
      ran.push(`${name} more`);
    });
  };
  runAfterCommit(req, 'background', work('background'), BACKGROUND);
  runAfterCommit(req, 'awaited', work('awaited'));
  runAfterCommit({ payload }, 'immediate', work('immediate'));

  const committing = commit();
  await setImmediate();
  assert.equal(await flushAfterCommit(payload), true);

  assert.deepEqual(ran.toSorted(), [
    'awaited',
    'awaited more',
    'background',
    'background more',
    'immediate',
    'immediate more',
  ]);
  await committing;
});

test('flush waits for a callback that has not started because it was only just registered', async () => {
  const { payload, ran } = await openRequest();

  // Payload leaves a promise of null on the request when the adapter has no transactions.
  for (const transactionID of [undefined, null, Promise.resolve(null)]) {
    ran.length = 0;
    runAfterCommit({ payload, transactionID }, 'a', async () => {
      await setImmediate();
      ran.push('a');
    });
    assert.deepEqual(ran, []);

    assert.equal(await flushAfterCommit(payload), true);
    assert.deepEqual(ran, ['a']);
  }
});

test('flush covers a commit whose later callbacks have not started', async () => {
  const { commit, payload, ran, req } = await openRequest();
  const first = deferred();
  runAfterCommit(req, 'a', () => first.promise);
  runAfterCommit(req, 'b', () => ran.push('b'));
  const committing = commit();
  await setImmediate();

  const flushed = flushAfterCommit(payload);
  first.resolve();

  assert.equal(await flushed, true);
  assert.deepEqual(ran, ['b']);
  await committing;
});

test('flush gives false at the deadline and leaves no timer', async () => {
  const { commit, payload, req } = await openRequest();
  const work = deferred();
  runAfterCommit(req, 'a', () => work.promise, BACKGROUND);
  await commit();
  const before = timers();

  assert.equal(await flushAfterCommit(payload, { timeoutMs: 20 }), false);
  assert.equal(timers(), before);

  // Another call can still wait for the same callback, and more than one can wait at once.
  const waiting = [flushAfterCommit(payload), flushAfterCommit(payload, { timeoutMs: 5000 })];
  assert.equal(timers(), before + 2);
  work.resolve();
  assert.deepEqual(await Promise.all(waiting), [true, true]);
  assert.equal(timers(), before);
});

test('flush called before the first await of a callback counts that callback', async () => {
  for (const options of [undefined, BACKGROUND]) {
    const { commit, payload, req } = await openRequest();
    const results = [];
    const askFirst = (name) => async () => {
      results.push([name, await flushAfterCommit(payload, { timeoutMs: 10 })]);
    };
    runAfterCommit(req, 'a', askFirst('commit'), options);
    await commit();
    assert.equal(await flushAfterCommit(payload), true);

    runAfterCommit({ payload }, 'b', askFirst('no transaction'), options);
    assert.equal(await flushAfterCommit(payload), true);

    assert.deepEqual(results, [
      ['commit', false],
      ['no transaction', false],
    ]);
  }
});

test('flush waits for a registration whose transaction is still beginning', async () => {
  const { commit, id, payload, ran } = await openRequest();
  const begun = deferred();
  runAfterCommit({ payload, transactionID: begun.promise }, 'a', () => ran.push('a'));

  assert.equal(await flushAfterCommit(payload, { timeoutMs: 10 }), false);
  begun.resolve(id);

  assert.equal(await flushAfterCommit(payload), true);
  assert.deepEqual(ran, []);
  await commit();
  assert.deepEqual(ran, ['a']);
});

test('a background callback that registers after the end of the flush gets its callback run', async () => {
  const { commit, payload, ran, req } = await openRequest();
  const work = deferred();
  const again = Symbol('again');
  runAfterCommit(
    req,
    'a',
    async () => {
      await work.promise;
      runAfterCommit(req, again, () => ran.push('again'));
    },
    BACKGROUND,
  );
  await commit();
  work.resolve();

  assert.equal(await flushAfterCommit(payload), true);
  assert.deepEqual(ran, ['again']);
});

test('flush does not wait for an open transaction', async () => {
  const { commit, payload, ran, req } = await openRequest();
  runAfterCommit(req, 'a', () => ran.push('a'));

  assert.equal(await flushAfterCommit(payload, { timeoutMs: 1 }), true);

  assert.deepEqual(ran, []);
  await commit();
  assert.deepEqual(ran, ['a']);
});

test('flush gives true for a payload without the plugin', async () => {
  assert.equal(await flushAfterCommit(fakePayload().payload), true);
});

test('flush refuses a timeout that a timer cannot hold', async () => {
  const { payload } = await openRequest();

  for (const timeoutMs of [0, -1, Number.NaN, 2 ** 31, Infinity]) {
    await assert.rejects(flushAfterCommit(payload, { timeoutMs }), RangeError);
  }

  assert.equal(await flushAfterCommit(payload, { timeoutMs: 2 ** 31 - 1 }), true);
});

test('a transaction value is shared by request objects of one transaction and gone after its end', async () => {
  for (const end of ['commitTransaction', 'rollbackTransaction']) {
    const { db, id, payload, req } = await openRequest();
    const other = await db.beginTransaction();
    let created = 0;
    const create = () => ({ number: (created += 1) });
    const key = Symbol('batch');

    const value = transactionValue(req, key, create);
    assert.deepEqual(value, { number: 1 });
    assert.equal(transactionValue({ payload, transactionID: id }, key, create), value);
    assert.deepEqual(transactionValue(req, Symbol('batch'), create), { number: 2 });
    assert.deepEqual(transactionValue({ payload, transactionID: other }, key, create), { number: 3 });

    await db[end](id);

    assert.equal(transactionValue({ payload, transactionID: id }, key, create), undefined);
    assert.equal(created, 3);
  }
});

test('a transaction value is undefined without a transaction, for an ended one and while callbacks run', async () => {
  const commitSent = deferred();
  const { commit, id, payload, ran, req } = await openRequest({ onCommit: () => commitSent.promise });
  const create = () => assert.fail('created a value that no transaction holds');
  const read = (transactionID) => transactionValue({ payload, transactionID }, 'value', create);

  assert.equal(read(undefined), undefined);
  assert.equal(read(Promise.resolve(id)), undefined);
  runAfterCommit(req, 'a', () => ran.push(read(id)));

  const committing = commit();
  await setImmediate();
  assert.equal(read(id), undefined);
  commitSent.resolve();
  await committing;

  assert.deepEqual(ran, [undefined]);
  assert.equal(read(id), undefined);
});

test('a transaction value belongs to the transaction of the write and not to that of a sibling', async () => {
  const { db, id, payload, req } = await openRequest();
  const nested = async (fn) => {
    await null;

    return fn();
  };
  const [written, reopened] = [deferred(), deferred()];
  const read = () => transactionValue(req, 'value', () => ({}));

  const [lost, saved, sibling] = await Promise.all([
    nested(async () => {
      await db.updateOne({ collection: 'orders', id: 1, req });
      written.resolve();
      await reopened.promise;

      return read();
    }),
    nested(async () => {
      await written.promise;
      await nested(() => db.rollbackTransaction(id));
      delete req.transactionID;
      await db.updateOne({ collection: 'orders', id: 2, req });
      await reopened.promise;

      return read();
    }),
    nested(async () => {
      await written.promise;
      await setImmediate();
      const transactionID = await nested(() => db.beginTransaction());
      req.transactionID = transactionID;
      await db.updateOne({ collection: 'orders', id: 3, req });
      const value = read();
      reopened.resolve();

      return { shared: transactionValue({ payload, transactionID }, 'value', () => ({})), value };
    }),
  ]);

  assert.equal(lost, undefined);
  assert.equal(saved, undefined);
  assert.ok(sibling.value);
  assert.equal(sibling.shared, sibling.value);
});

test('a transaction value whose creation throws is not kept', async () => {
  const { req } = await openRequest();

  assert.throws(
    () =>
      transactionValue(req, 'value', () => {
        throw new Error('boom');
      }),
    /boom/,
  );

  assert.deepEqual(transactionValue(req, 'value', () => ({ a: 1 })), { a: 1 });
});

test('a transaction value needs the plugin', () => {
  const { payload } = fakePayload();

  assert.throws(() => transactionValue({ payload }, 'value', () => ({})), {
    message: '[payload-hooks] runAfterCommit requires afterCommitPlugin()',
  });
});

/** Runs a module in its own process, where it can call `gc`, and gives what it prints. */
async function runWithGC(script) {
  const { stdout } = await promisify(execFile)(process.execPath, [
    '--expose-gc',
    '--input-type=module',
    '--eval',
    `
    import { setImmediate } from 'node:timers/promises';
    import { afterCommitPlugin, flushAfterCommit, runAfterCommit, transactionValue } from ${JSON.stringify(new URL('../dist/index.js', import.meta.url).href)};
    import { fakePayload } from ${JSON.stringify(new URL('./fake-payload.mjs', import.meta.url).href)};
    const { payload, calls, sent } = fakePayload({ sessions: true, writes: true });
    await afterCommitPlugin()({}).onInit(payload);
    ${script}`,
  ]);

  return stdout;
}

test('a flow that goes on after the end of its transaction does not keep the value', async () => {
  for (const end of ['commitTransaction', 'rollbackTransaction', 'destroy']) {
    const output = await runWithGC(`
      const { db } = payload;
      const id = await db.beginTransaction();
      const req = { payload, transactionID: id };
      const value = new WeakRef(transactionValue(req, 'value', () => ({})));
      await db.updateOne({ collection: 'orders', id: 1, req });
      // One function deeper, so that this flow keeps the record of its write.
      await (async () => {
        await null;
        await db.${end}(id);
      })();
      await setImmediate();
      gc();
      process.stdout.write(String(value.deref()));
    `);

    assert.equal(output, 'undefined', end);
  }
});

test('10,000 settled callbacks leave nothing behind', async () => {
  const growth = await runWithGC(`
    const round = async (count) => {
      for (let index = 0; index < count; index += 1) {
        const transactionID = await payload.db.beginTransaction();
        const ballast = new Array(1000).fill(index);
        const req = { payload, transactionID };
        transactionValue(req, Symbol('value'), () => ballast);
        runAfterCommit(req, Symbol('batch'), async () => { await null; ballast.length; }, { background: index % 2 === 0 });
        runAfterCommit({ payload }, 'immediate', async () => { await null; ballast.length; });
        await payload.db.commitTransaction(transactionID);
      }
      if (!(await flushAfterCommit(payload))) throw new Error('not settled');
      calls.length = 0;
      sent.length = 0;
      gc();
      return process.memoryUsage().heapUsed;
    };
    const before = await round(500);
    process.stdout.write(String((await round(10_000)) - before));
  `);

  assert.ok(Number(growth) < 2 * 1024 * 1024, `the heap grew by ${growth} bytes`);
});
