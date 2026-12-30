import assert from 'node:assert/strict';
import { test } from 'node:test';
import { setImmediate } from 'node:timers';

import { createTestLogger } from '@nexload-sdk/logger/testing';

import * as api from '../dist/index.js';
import { importCopy } from './import-copy.mjs';

const config = () => ({
  collections: [
    { slug: 'posts', fields: [{ name: 'title', type: 'text' }] },
    { slug: 'users', auth: true, fields: [] },
  ],
});

const setup = (options = {}) => {
  const capture = createTestLogger();
  const plugin = api.auditPlugin({ logger: capture.logger, ...options });
  const result = plugin(config());

  return { ...capture, collections: result.collections };
};

const args = (extra = {}) => ({
  collection: { slug: 'posts' },
  req: {},
  doc: { id: 7 },
  operation: 'update',
  ...extra,
});

const entry = (entries, index = 0) => {
  const IGNORED = new Set(['time', 'level', 'service', 'pid', 'msg']);

  return Object.fromEntries(
    Object.entries(entries[index]).filter(([key]) => !IGNORED.has(key)),
  );
};

test('adds afterChange and afterDelete to every collection by default', () => {
  // Arrange & Act
  const { collections } = setup();

  // Assert
  for (const collection of collections) {
    assert.equal(collection.hooks.afterChange.length, 1);
    assert.equal(collection.hooks.afterDelete.length, 1);
  }
});

test('does not add read auditing unless operations includes read', () => {
  // Arrange & Act
  const defaultCollections = setup().collections;
  const readCollections = setup({ operations: ['read'] }).collections;

  // Assert
  assert.equal(defaultCollections[0].hooks.afterOperation, undefined);
  assert.equal(readCollections[0].hooks.afterOperation.length, 1);
});

test('adds afterOperation only to auth collections when only auth is enabled', () => {
  // Arrange & Act
  const [posts, users] = setup({ operations: ['auth'] }).collections;

  // Assert
  assert.equal(posts.hooks?.afterOperation, undefined);
  assert.equal(users.hooks.afterOperation.length, 1);
});

test('respects collections list and exclude', () => {
  // Arrange & Act
  const [posts, users] = setup({
    collections: ['posts', 'users'],
    exclude: ['users'],
  }).collections;

  // Assert
  assert.ok(posts.hooks.afterChange);
  assert.equal(users.hooks, undefined);
});

test('throws on unknown collection slug in collections or exclude', () => {
  // Arrange
  const unknownCollections = [{ collections: ['missing'] }, { exclude: ['missing'] }];

  // Act & Assert
  for (const opts of unknownCollections) {
    assert.throws(
      () => setup(opts),
      /auditPlugin: unknown collection "missing"/,
    );
  }
});

test('appends after existing hooks and keeps them', () => {
  // Arrange
  const host = () => {};
  const c = config();
  c.collections[0].hooks = { afterChange: [host], beforeChange: [host] };

  // Act
  const hooks = api.auditPlugin()(c).collections[0].hooks;

  // Assert
  assert.equal(hooks.afterChange[0], host);
  assert.equal(hooks.afterChange.length, 2);
  assert.deepEqual(hooks.beforeChange, [host]);
});

test('skips afterChange when operation is not enabled', () => {
  // Arrange
  const s = setup({ operations: ['create'] });

  // Act
  s.collections[0].hooks.afterChange[0](args());

  // Assert
  assert.equal(s.entries.length, 0);
});

test('logs event, collection, operation, id and userId', () => {
  // Arrange
  const s = setup();

  // Act
  s.collections[0].hooks.afterChange[0](args({ req: { user: { id: 3 } } }));

  // Assert
  assert.deepStrictEqual(entry(s.entries), {
    event: 'payload.document.updated',
    collection: 'posts',
    operation: 'update',
    id: 7,
    userId: 3,
  });
});

test('omits userId when there is no user', () => {
  // Arrange
  const s = setup();

  // Act
  s.collections[0].hooks.afterChange[0](args());

  // Assert
  assert.equal('userId' in s.entries[0], false);
  assert.deepStrictEqual(entry(s.entries), {
    event: 'payload.document.updated',
    collection: 'posts',
    operation: 'update',
    id: 7,
  });
});

test('logs deleted document identifiers', () => {
  const s = setup();
  s.collections[0].hooks.afterDelete[0](args({ req: { user: { id: 3 } } }));

  assert.deepStrictEqual(entry(s.entries), {
    event: 'payload.document.deleted',
    collection: 'posts',
    operation: 'delete',
    id: 7,
    userId: 3,
  });
});

test('uses the operation id when the deleted document is undefined', () => {
  const s = setup();
  s.collections[0].hooks.afterDelete[0](args({ doc: undefined, id: 7 }));
  assert.equal(entry(s.entries).id, 7);
});

test('logs changes and deletions without a request', () => {
  const s = setup();
  s.collections[0].hooks.afterChange[0](args({ req: undefined }));
  s.collections[0].hooks.afterDelete[0](args({ req: undefined }));

  assert.equal(s.entries.length, 2);
  assert.equal('userId' in entry(s.entries, 0), false);
  assert.equal('userId' in entry(s.entries, 1), false);
});

test('logs one listed event per find with count, not ids', () => {
  // Arrange
  const s = setup({ operations: ['read'] });

  // Act
  s.collections[0].hooks.afterOperation[0](
    args({ operation: 'find', result: { docs: [{ id: 1 }, { id: 2 }] } }),
  );

  // Assert
  assert.equal(s.entries.length, 1);
  assert.deepStrictEqual(entry(s.entries), {
    event: 'payload.documents.listed',
    collection: 'posts',
    operation: 'find',
    count: 2,
  });
});

test('logs read event for findByID', () => {
  // Arrange
  const s = setup({ operations: ['read'] });

  // Act
  s.collections[0].hooks.afterOperation[0](
    args({ operation: 'findByID', result: { id: 9 } }),
  );

  // Assert
  assert.deepStrictEqual(entry(s.entries), {
    event: 'payload.document.read',
    collection: 'posts',
    operation: 'findByID',
    id: 9,
  });
});

test('logs logged_in with userId from result.user', () => {
  // Arrange
  const s = setup();

  // Act
  s.collections[1].hooks.afterOperation[0](
    args({
      collection: { slug: 'users', auth: true },
      operation: 'login',
      result: { user: { id: 3 } },
    }),
  );

  // Assert
  assert.deepStrictEqual(entry(s.entries), {
    event: 'payload.auth.logged_in',
    collection: 'users',
    operation: 'login',
    userId: 3,
  });
});

test('logs password_reset_requested without email', () => {
  // Arrange
  const s = setup();

  // Act
  s.collections[1].hooks.afterOperation[0](
    args({
      collection: { slug: 'users', auth: true },
      operation: 'forgotPassword',
      args: { data: { email: 'secret@example.com' } },
      result: true,
    }),
  );

  // Assert
  assert.equal(s.entries.length, 1);
  assert.deepStrictEqual(entry(s.entries), {
    event: 'payload.auth.password_reset_requested',
    collection: 'users',
    operation: 'forgotPassword',
  });
  assert.equal(JSON.stringify(s.entries).includes('secret@example.com'), false);
});

test('logs password reset without sensitive fields', () => {
  // Arrange
  const s = setup();

  // Act
  s.collections[1].hooks.afterOperation[0](
    args({
      collection: { slug: 'users', auth: true },
      operation: 'resetPassword',
      result: { user: { id: 5, email: 'secret@example.com' } },
    }),
  );

  // Assert
  assert.equal(s.entries.length, 1);
  assert.deepStrictEqual(entry(s.entries), {
    event: 'payload.auth.password_reset',
    collection: 'users',
    operation: 'resetPassword',
    userId: 5,
  });
  assert.equal(JSON.stringify(s.entries).includes('secret@example.com'), false);
});

test('afterOperation returns result unchanged for every operation including ignored ones', () => {
  // Arrange
  const s = setup({ operations: ['read', 'auth'] });
  const hook = s.collections[1].hooks.afterOperation[0];
  const operations = [
    'find',
    'findByID',
    'login',
    'forgotPassword',
    'resetPassword',
    'read',
    'update',
  ];

  // Act & Assert
  for (const operation of operations) {
    const result = { docs: [], user: { id: 1 }, id: 2 };
    assert.equal(hook(args({ operation, result })), result);
  }
});

test('returns doc and swallows logger errors including afterOperation', () => {
  // Arrange
  const s = setup({
    operations: ['create', 'delete', 'read'],
    logger: {
      info() {
        throw new Error('failure');
      },
    },
  });
  const doc = { id: 1 };
  const hooks = s.collections[0].hooks;

  // Act & Assert
  assert.equal(hooks.afterChange[0](args({ operation: 'create', doc })), doc);
  assert.equal(hooks.afterDelete[0](args({ doc })), doc);

  const result = { docs: [] };
  assert.equal(hooks.afterOperation[0](args({ operation: 'find', result })), result);
});

test('afterOperation with result: null and with result: {} for find → no throw, returns result', () => {
  // Arrange
  const s = setup({ operations: ['read'] });
  const hook = s.collections[0].hooks.afterOperation[0];

  // Act: result is null
  const nullResult = hook(args({ operation: 'find', result: null }));

  // Assert: null result
  assert.equal(nullResult, null);
  assert.deepStrictEqual(entry(s.entries, 0), {
    event: 'payload.documents.listed',
    collection: 'posts',
    operation: 'find',
    count: 0,
  });

  // Act: result is empty object
  const emptyResult = {};
  const returnedEmpty = hook(args({ operation: 'find', result: emptyResult }));

  // Assert: empty result
  assert.equal(returnedEmpty, emptyResult);
  assert.deepStrictEqual(entry(s.entries, 1), {
    event: 'payload.documents.listed',
    collection: 'posts',
    operation: 'find',
    count: 0,
  });
});

test('afterChange with doc lacking id → no throw, returns doc', () => {
  // Arrange
  const s = setup();
  const hook = s.collections[0].hooks.afterChange[0];
  const docWithoutId = { title: 'Untitled' };

  // Act
  const returnedDoc = hook(args({ doc: docWithoutId }));

  // Assert
  assert.equal(returnedDoc, docWithoutId);
  assert.equal(s.entries.length, 1);
  assert.deepStrictEqual(entry(s.entries), {
    event: 'payload.document.updated',
    collection: 'posts',
    operation: 'update',
  });
});

test('does not touch collection fields', () => {
  // Arrange
  const c = config();
  const before = JSON.parse(JSON.stringify(c.collections.map((x) => x.fields)));

  // Act
  const out = api.auditPlugin()(c);

  // Assert
  assert.deepStrictEqual(
    out.collections.map((x) => x.fields),
    before,
  );
});

test('sets order and slug on the plugin', () => {
  // Arrange & Act
  const p = api.auditPlugin();

  // Assert
  assert.equal(p.order, 1000);
  assert.equal(p.slug, 'nexload-audit');
  assert.equal(api.AUDIT_PLUGIN_ORDER, 1000);
});

test('logOperation is still exported', () => {
  // Assert
  assert.equal(typeof api.logOperation, 'function');
});

const commitAwarePayload = async () => {
  const payload = {
    db: {
      commitTransaction: async () => {},
      rollbackTransaction: async () => {},
    },
  };
  await api.afterCommitPlugin()({}).onInit(payload);

  return payload;
};

test('with afterCommitPlugin a change entry is written only after commit', async () => {
  // Arrange
  const payload = await commitAwarePayload();
  const s = setup();
  const req = { payload, transactionID: 'audit-tx-change-commit', user: { id: 7 } };

  // Act
  s.collections[0].hooks.afterChange[0](args({ operation: 'create', doc: { id: 1 }, req }));

  // Assert
  assert.equal(s.entries.length, 0);
  await payload.db.commitTransaction('audit-tx-change-commit');
  assert.equal(s.entries.length, 1);
  assert.equal(s.entries[0].event, 'payload.document.created');
  assert.equal(s.entries[0].userId, 7);
});

test('with afterCommitPlugin a rolled back change writes no entry', async () => {
  // Arrange
  const payload = await commitAwarePayload();
  const s = setup();
  const req = { payload, transactionID: 'audit-tx-change-rollback', user: { id: 7 } };

  // Act
  s.collections[0].hooks.afterChange[0](args({ operation: 'create', doc: { id: 1 }, req }));
  await payload.db.rollbackTransaction('audit-tx-change-rollback');

  // Assert
  assert.equal(s.entries.length, 0);
});

test('with afterCommitPlugin two changes of one document in one transaction write two entries', async () => {
  // Arrange
  const payload = await commitAwarePayload();
  const s = setup();
  const req = { payload, transactionID: 'audit-tx-two-changes', user: { id: 7 } };

  // Act
  s.collections[0].hooks.afterChange[0](args({ operation: 'create', doc: { id: 1 }, req }));
  s.collections[0].hooks.afterChange[0](args({ operation: 'update', doc: { id: 1 }, req }));
  await payload.db.commitTransaction('audit-tx-two-changes');

  // Assert
  assert.equal(s.entries.length, 2);
});

test('with afterCommitPlugin and no transaction the entry is still written', async () => {
  // Arrange
  const payload = await commitAwarePayload();
  const s = setup();
  const req = { payload, user: { id: 7 } };

  // Act
  s.collections[0].hooks.afterChange[0](args({ doc: { id: 1 }, req }));
  await new Promise((resolve) => setImmediate(resolve));

  // Assert
  assert.equal(s.entries.length, 1);
});

test('with afterCommitPlugin a delete entry is written only after commit', async () => {
  // Arrange
  const payload = await commitAwarePayload();
  const s = setup();
  const req = { payload, transactionID: 'audit-tx-delete-commit', user: { id: 7 } };

  // Act
  s.collections[0].hooks.afterDelete[0](args({ doc: { id: 1 }, req }));

  // Assert
  assert.equal(s.entries.length, 0);
  await payload.db.commitTransaction('audit-tx-delete-commit');
  assert.equal(s.entries.length, 1);
  assert.equal(s.entries[0].event, 'payload.document.deleted');
  assert.equal(s.entries[0].userId, 7);
});

test('with afterCommitPlugin a rolled back delete writes no entry', async () => {
  // Arrange
  const payload = await commitAwarePayload();
  const s = setup();
  const req = { payload, transactionID: 'audit-tx-delete-rollback', user: { id: 7 } };

  // Act
  s.collections[0].hooks.afterDelete[0](args({ doc: { id: 1 }, req }));
  await payload.db.rollbackTransaction('audit-tx-delete-rollback');

  // Assert
  assert.equal(s.entries.length, 0);
});

const STAFF = { collection: 'staff', id: 3 };

test('entries name the collection of the user', () => {
  // Arrange
  const s = setup();
  const [posts, users] = s.collections;
  const auth = { collection: { slug: 'users', auth: true } };
  const user = { collection: 'users', email: 'secret@example.com', id: 5 };

  // Act
  posts.hooks.afterChange[0](args({ operation: 'create', req: { user: STAFF } }));
  posts.hooks.afterDelete[0](args({ req: { user: STAFF } }));
  for (const operation of ['login', 'resetPassword']) {
    users.hooks.afterOperation[0](args({ ...auth, operation, result: { token: 'secret', user } }));
  }

  // Assert
  assert.deepStrictEqual(
    s.entries.map(({ event, userCollection, userId }) => ({ event, userCollection, userId })),
    [
      { event: 'payload.document.created', userCollection: 'staff', userId: 3 },
      { event: 'payload.document.deleted', userCollection: 'staff', userId: 3 },
      { event: 'payload.auth.logged_in', userCollection: 'users', userId: 5 },
      { event: 'payload.auth.password_reset', userCollection: 'users', userId: 5 },
    ],
  );
  assert.equal(JSON.stringify(s.entries).includes('secret'), false);
});

test('find and findByID name the user', () => {
  // Arrange
  const s = setup({ operations: ['read'] });
  const hook = s.collections[0].hooks.afterOperation[0];
  const req = { user: STAFF };

  // Act
  hook(args({ operation: 'find', req, result: { docs: [{ id: 1 }] } }));
  hook(args({ operation: 'findByID', req, result: { id: 9 } }));

  // Assert
  assert.deepStrictEqual(entry(s.entries, 0), {
    event: 'payload.documents.listed',
    collection: 'posts',
    operation: 'find',
    count: 1,
    userId: 3,
    userCollection: 'staff',
  });
  assert.deepStrictEqual(entry(s.entries, 1), {
    event: 'payload.document.read',
    collection: 'posts',
    operation: 'findByID',
    id: 9,
    userId: 3,
    userCollection: 'staff',
  });
});

test('a change names the status of the document', () => {
  // Arrange
  const s = setup();
  const statuses = ['draft', 'published', { en: 'draft', fa: 'published' }, undefined];

  // Act
  for (const _status of statuses) {
    s.collections[0].hooks.afterChange[0](args({ doc: { _status, id: 7 } }));
  }

  // Assert
  const change = {
    event: 'payload.document.updated',
    collection: 'posts',
    operation: 'update',
    id: 7,
  };
  assert.deepStrictEqual(
    s.entries.map((_, index) => entry(s.entries, index)),
    [{ ...change, status: 'draft' }, { ...change, status: 'published' }, change, change],
  );
});

const setupGlobals = (options = {}, globals = [{ slug: 'settings', fields: [] }, { slug: 'banner', fields: [] }]) => {
  const capture = createTestLogger();
  const result = api.auditPlugin({ logger: capture.logger, ...options })({ ...config(), globals });

  return { ...capture, globals: result.globals };
};

const globalArgs = (extra = {}) => ({
  global: { slug: 'settings' },
  req: { user: STAFF },
  doc: { _status: 'published', globalType: 'settings', id: 1 },
  previousDoc: {},
  ...extra,
});

test('a global update is logged after commit and not after a rollback', async () => {
  // Arrange
  const payload = await commitAwarePayload();
  const s = setupGlobals();
  const hook = s.globals[0].hooks.afterChange[0];
  const call = (transactionID) => {
    const given = globalArgs({ req: { payload, transactionID, user: STAFF } });
    assert.equal(hook(given), given.doc);
  };

  // Act
  call('audit-global-rollback');
  await payload.db.rollbackTransaction('audit-global-rollback');
  call('audit-global-commit');

  // Assert
  assert.equal(s.entries.length, 0);
  await payload.db.commitTransaction('audit-global-commit');
  assert.equal(s.entries.length, 1);
  assert.equal(s.entries[0].msg, 'Payload global updated');
  assert.deepStrictEqual(entry(s.entries), {
    event: 'payload.global.updated',
    global: 'settings',
    operation: 'update',
    userId: 3,
    userCollection: 'staff',
    status: 'published',
  });
});

test('a global hook returns the document when the logger throws', () => {
  // Arrange
  const logger = {
    info() {
      throw new Error('log down');
    },
  };
  const given = globalArgs();

  // Act & Assert
  assert.equal(setupGlobals({ logger }).globals[0].hooks.afterChange[0](given), given.doc);
});

test('globals: false, a list, and an unknown slug', () => {
  // Arrange
  const host = () => {};
  const counts = (options) =>
    setupGlobals(options, [
      { slug: 'settings', fields: [], hooks: { afterChange: [host] } },
      { slug: 'banner', fields: [] },
    ]).globals.map(({ hooks }) => hooks?.afterChange.length ?? 0);

  // Act & Assert
  assert.deepEqual(counts({}), [2, 1]);
  assert.deepEqual(counts({ globals: 'all' }), [2, 1]);
  assert.deepEqual(counts({ globals: false }), [1, 0]);
  assert.deepEqual(counts({ globals: ['banner'] }), [1, 1]);
  assert.deepEqual(counts({ globals: [] }), [1, 0]);
  assert.throws(() => counts({ globals: ['missing'] }), /auditPlugin: unknown global "missing"/);
  assert.throws(() => setup({ globals: ['missing'] }), /auditPlugin: unknown global "missing"/);
});

test('no global hook when operations has no update', () => {
  // Arrange & Act
  const { globals } = setupGlobals({ operations: ['create', 'delete', 'read', 'auth'] });

  // Assert
  assert.deepEqual(globals.map(({ hooks }) => hooks), [undefined, undefined]);
});

const DELETED_AT = '2026-01-01T00:00:00.000Z';
const draft = { _status: 'draft', deletedAt: null, id: 7 };
const published = { ...draft, _status: 'published' };
const { deletedAt: _, ...draftWithoutTrash } = draft;

for (const [title, change, isSkipped] of [
  ['a draft over a draft', { doc: draft, previousDoc: draft }, true],
  ['a draft of a collection without a trash', { doc: draftWithoutTrash, previousDoc: draft }, true],
  ['a draft in the trash', { doc: { ...draft, deletedAt: DELETED_AT }, previousDoc: { ...draft, deletedAt: DELETED_AT } }, true],
  ['a new draft', { doc: draft, operation: 'create', previousDoc: {} }, false],
  ['a publish', { doc: published, previousDoc: draft }, false],
  ['a draft over a published document', { doc: draft, previousDoc: published }, false],
  ['a move to the trash', { doc: { ...draft, deletedAt: DELETED_AT }, previousDoc: draft }, false],
  ['a move out of the trash', { doc: draft, previousDoc: { ...draft, deletedAt: DELETED_AT } }, false],
  [
    'a move to the trash whose result leaves out deletedAt',
    { data: { deletedAt: DELETED_AT }, doc: draftWithoutTrash, previousDoc: draft },
    false,
  ],
  ['a status per locale', { doc: { ...draft, _status: { en: 'draft' } }, previousDoc: draft }, false],
  // Payload marks the request of a restore. Its version can replace a published document that has newer drafts.
  ['a restored version', { context: { isRestoringVersion: true }, doc: draft, previousDoc: draft }, false],
  ['a change without a previous document', { doc: draft, previousDoc: undefined }, false],
]) {
  test(`skipDrafts ${isSkipped ? 'leaves out' : 'keeps'} ${title}`, () => {
    // Arrange
    const skipping = setup({ skipDrafts: true });
    const usual = setup();

    // Act
    for (const s of [skipping, usual]) {
      assert.equal(s.collections[0].hooks.afterChange[0](args(change)), change.doc);
    }

    // Assert
    assert.equal(skipping.entries.length, isSkipped ? 0 : 1);
    assert.equal(usual.entries.length, 1);
  });
}

test('skipDrafts leaves out a draft save of a global only', () => {
  // Arrange
  const s = setupGlobals({ skipDrafts: true });
  const hook = s.globals[0].hooks.afterChange[0];

  // Act
  hook(globalArgs({ doc: draft, previousDoc: draft }));
  hook(globalArgs({ doc: draft, previousDoc: published }));
  hook(globalArgs({ doc: published, previousDoc: draft }));

  // Assert
  assert.deepEqual(
    s.entries.map(({ status }) => status),
    ['draft', 'published'],
  );
});

test('two copies of the package in one transaction write both entries', async () => {
  // Arrange
  const payload = await commitAwarePayload();
  const req = { payload, transactionID: 'audit-two-copies' };
  const capture = createTestLogger();
  // Both are fresh, so that neither has written an entry before.
  const copies = [await importCopy('audit-1'), await importCopy('audit-2')];
  assert.notEqual(copies[0].auditPlugin, copies[1].auditPlugin);

  // Act
  for (const [index, { auditPlugin }] of copies.entries()) {
    const [posts] = auditPlugin({ logger: capture.logger })(config()).collections;
    posts.hooks.afterChange[0](args({ doc: { id: index + 1 }, req }));
  }
  await payload.db.commitTransaction('audit-two-copies');

  // Assert
  assert.deepEqual(capture.entries.map(({ id }) => id), [1, 2]);
});
