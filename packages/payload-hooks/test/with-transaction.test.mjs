import assert from 'node:assert/strict';
import { readdir, readFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { test } from 'node:test';
import { setImmediate } from 'node:timers/promises';
import { URL } from 'node:url';

import { afterCommitPlugin, runAfterCommit, withTransaction } from '../dist/index.js';
import { deferred, fakePayload } from './fake-payload.mjs';

const ROLLED_BACK = 'The transaction was rolled back before its commit, because an operation inside it failed.';
const ENDED = '[payload-hooks] withTransaction: the transaction ended before the work finished';
const dist = new URL('../dist/', import.meta.url);

/** The names that a built file imports when it loads, without those of an `import()`. */
async function staticImports(file) {
  const text = await readFile(file, 'utf8');

  return [...text.matchAll(/^(?:import|export)\b[^;'"]*["']([^"']+)["']/gm)].map(([, name]) => name);
}

/** Every package that `file` loads at once, also through its chunks. */
async function loadedPackages(file, seen = new Set()) {
  if (seen.has(file.href)) return [];
  seen.add(file.href);
  const names = await staticImports(file);
  const nested = names.map((name) => (name.startsWith('.') ? loadedPackages(new URL(name, file), seen) : [name]));

  return (await Promise.all(nested)).flat();
}

test('no built file imports or names an internal package', async () => {
  const files = await readdir(dist, { recursive: true });

  for (const file of files.filter((name) => /\.(?:js|d\.ts)$/.test(name))) {
    assert.doesNotMatch(
      await readFile(new URL(file, dist), 'utf8'),
      /(?:from\s*|import\s*\(?\s*|require\s*\(\s*)["']@nexload-sdk\/(?:payload-db|plugin-kit)(?:\/[\w-]+)*["']/,
      file,
    );
  }
});

test('payload-db is a dev dependency only', async () => {
  const manifest = JSON.parse(await readFile(new URL('../package.json', import.meta.url), 'utf8'));

  assert.equal(manifest.devDependencies['@nexload-sdk/payload-db'], 'workspace:*');
  assert.equal(manifest.dependencies['@nexload-sdk/payload-db'], undefined);
  assert.equal(manifest.peerDependencies['@nexload-sdk/payload-db'], undefined);
});

test('importing the package does not load payload', async () => {
  const names = await loadedPackages(new URL('index.js', dist));

  assert.ok(names.includes('@nexload-sdk/logger'));
  assert.deepEqual(
    names.filter((name) => /^payload(?:\/|$)/.test(name)),
    [],
  );
});

test('require() gives the same names as import()', async () => {
  const required = Object.keys(createRequire(import.meta.url)('../dist/index.js'));

  assert.ok(required.includes('withTransaction'));
  assert.deepEqual(required, Object.keys(await import('../dist/index.js')));
});

test('withTransaction works without afterCommitPlugin()', async () => {
  const { payload, sent } = fakePayload({ sessions: true });
  const req = { payload };

  const result = await withTransaction(req, async () => {
    assert.ok(payload.db.sessions[req.transactionID]);

    return 'done';
  });

  assert.equal(result, 'done');
  assert.deepEqual(sent, ['COMMIT']);
  assert.equal(req.transactionID, undefined);
});

test('withTransaction commits on an adapter that does not list its sessions', async () => {
  const { payload, calls } = fakePayload();
  payload.db.beginTransaction = async () => 'tx1';

  assert.equal(await withTransaction({ payload }, async () => 'done'), 'done');
  assert.deepEqual(calls, [['commit', 'tx1']]);
});

test('withTransaction only runs the work when the adapter begins no transaction', async () => {
  for (const beginTransaction of [undefined, async () => null]) {
    const { payload, calls } = fakePayload({ sessions: true });
    payload.db.beginTransaction = beginTransaction;

    assert.equal(await withTransaction({ payload }, async () => 'done'), 'done');
    assert.deepEqual(calls, []);
  }
});

test('withTransaction rejects when the transaction cannot begin and does not run the work', async () => {
  const { payload } = fakePayload();
  const failure = new Error('no connection');
  payload.db.beginTransaction = async () => {
    throw failure;
  };
  let runs = 0;

  await assert.rejects(
    withTransaction({ payload }, async () => {
      runs += 1;
    }),
    (error) => error === failure,
  );
  assert.equal(runs, 0);
});

test('only the call that opened the transaction asks Postgres whether it was aborted', async () => {
  const statements = [];
  const { payload, sent } = fakePayload({
    execute: async (statement) => statements.push(statement),
    name: 'postgres',
    sessions: true,
  });
  const req = { payload };

  await withTransaction(req, async () => {
    await withTransaction(req, async () => {});
    // The ID of a transaction that is still beginning is a promise on the request.
    await withTransaction({ payload, transactionID: Promise.resolve(req.transactionID) }, async () => {});
    assert.deepEqual(statements, []);
  });

  assert.deepEqual(statements, ['select 1']);
  assert.deepEqual(sent, ['COMMIT']);
});

test('an aborted Postgres transaction is rolled back and its callbacks do not run', async () => {
  const aborted = new Error('current transaction is aborted');
  const { payload, sent } = fakePayload({
    execute: async () => {
      throw aborted;
    },
    name: 'postgres',
    sessions: true,
  });
  await afterCommitPlugin()({}).onInit(payload);
  const req = { payload };
  const ran = [];

  await assert.rejects(
    withTransaction(req, async () => {
      runAfterCommit(req, 'key', () => {
        ran.push('key');
      });
    }),
    { cause: aborted, message: ROLLED_BACK },
  );

  assert.deepEqual(sent, ['ROLLBACK']);
  assert.deepEqual(ran, []);
  assert.equal(req.transactionID, undefined);
});

test('a joined call rejects when its transaction was rolled back and leaves the request alone', async () => {
  for (const wrap of [(id) => id, (id) => Promise.resolve(id)]) {
    const { payload, sent } = fakePayload({ sessions: true });
    const id = await payload.db.beginTransaction();
    const transactionID = wrap(id);
    const req = { payload, transactionID };

    await assert.rejects(
      withTransaction(req, () => payload.db.rollbackTransaction(id)),
      { message: ENDED },
    );
    assert.equal(req.transactionID, transactionID);
    assert.deepEqual(sent, ['ROLLBACK']);
  }
});

test('a joined call does not say that a committed transaction was rolled back', async () => {
  const { payload, sent } = fakePayload({ sessions: true });
  const id = await payload.db.beginTransaction();

  await assert.rejects(
    withTransaction({ payload, transactionID: id }, () => payload.db.commitTransaction(id)),
    { message: ENDED },
  );
  assert.deepEqual(sent, ['COMMIT']);
});

test('withTransaction rejects when the transaction is rolled back while Postgres is asked', async () => {
  for (const install of [false, true]) {
    const probe = deferred();
    const { payload, sent } = fakePayload({ execute: () => probe.promise, name: 'postgres', sessions: true });

    if (install) await afterCommitPlugin()({}).onInit(payload);
    const req = { payload };
    const result = withTransaction(req, async () => 'done');
    const rejected = assert.rejects(result, { message: ROLLED_BACK });
    await setImmediate();
    await payload.db.rollbackTransaction(req.transactionID);
    probe.resolve();

    await rejected;
    assert.deepEqual(sent, ['ROLLBACK']);
    assert.equal(req.transactionID, undefined);
  }
});

test('a request whose transaction has already ended does not run the work', async () => {
  const { payload } = fakePayload({ sessions: true });
  const id = await payload.db.beginTransaction();
  await payload.db.commitTransaction(id);
  let runs = 0;

  await assert.rejects(
    withTransaction({ payload, transactionID: id }, async () => {
      runs += 1;
    }),
    {
      message:
        '[payload-hooks] withTransaction: the transaction of the request has already ended, so use a new request',
    },
  );
  assert.equal(runs, 0);
});

test('a transaction that the work opened in place of its own is left to the work', async () => {
  const { payload, sent } = fakePayload({ sessions: true });
  const req = { payload };

  await assert.rejects(
    withTransaction(req, async () => {
      await payload.db.rollbackTransaction(req.transactionID);
      req.transactionID = await payload.db.beginTransaction();
    }),
    { message: ENDED },
  );

  // It can belong to an operation that still runs, so only the one that opened it ends it.
  const own = req.transactionID;

  assert.deepEqual(sent, ['ROLLBACK']);
  assert.deepEqual(Object.keys(payload.db.sessions), [String(own)]);
});
