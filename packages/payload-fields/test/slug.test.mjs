import assert from 'node:assert/strict';
import test from 'node:test';
import { slugField } from '../dist/slug/index.js';

const numbered = (base) => [base, ...Array.from({ length: 49 }, (_, index) => `${base}-${index + 2}`)];
/** Runs the hook of the slug against a collection that holds the slugs `taken`. */
const lookUp = async ({ taken = [], own, shown = (slug) => slug, name = 'slug', ...args }) => {
  const [slug] = slugField({ name });
  const calls = [];
  const req = {
    locale: 'fa', i18n: { language: 'fa' }, ...args.req,
    payload: {
      find: async (query) => {
        calls.push(query);
        const wanted = query.where.and[0][name].in;

        return { docs: taken.filter((entry) => wanted.includes(entry)).map((entry) => ({ id: entry === own ? 7 : `of ${entry}`, [name]: shown(entry) })) };
      },
    },
  };
  const result = await slug.hooks.beforeValidate.at(-1)({ operation: 'create', data: { title: 'ketab' }, siblingData: {}, collection: { slug: 'posts' }, path: name, ...args, req });

  return { result, calls, req };
};

test('suffixes collisions and preserves request context', async () => {
  const { result, calls, req } = await lookUp({ taken: ['ketab', 'ketab-2', 'ketab-4'], operation: 'update', originalDoc: { id: 7 } });
  assert.equal(result, 'ketab-3');
  assert.equal(calls.length, 1);
  const [{ req: usedReq, ...query }] = calls;
  assert.equal(usedReq, req);
  assert.deepEqual(query, {
    collection: 'posts',
    where: { and: [{ slug: { in: numbered('ketab') } }] },
    select: { slug: true },
    limit: 50,
    pagination: false,
    depth: 0,
    trash: true,
    locale: 'fa',
    fallbackLocale: undefined,
    overrideAccess: true,
    showHiddenFields: true,
  });
});
test('a free slug is stored as it is, also under another name', async () => {
  for (const id of [undefined, null]) {
    const { result, calls } = await lookUp({ taken: ['ketab-2'], name: 'link', id });
    assert.equal(result, 'ketab');
    assert.deepEqual(calls[0].where, { and: [{ link: { in: numbered('ketab') } }] });
    assert.deepEqual(calls[0].select, { link: true });
  }
});
test('the lookup leaves the fallback locale of the request as it is', async () => {
  for (const fallbackLocale of [false, 'en', ['en', 'fa']]) {
    const { calls } = await lookUp({ req: { fallbackLocale } });
    assert.deepEqual(calls[0].fallbackLocale, fallbackLocale);
  }
});
test('a random suffix follows when every number is taken', async () => {
  const { result, calls } = await lookUp({ taken: numbered('ketab') });
  assert.match(result, /^ketab-[0-9a-f]{8}$/);
  assert.equal(calls.length, 1);
});
test('the slug in the row of the document itself is its own', async () => {
  for (const id of [7, '7']) {
    const save = { operation: 'update', originalDoc: { id } };
    assert.equal((await lookUp({ ...save, taken: ['ketab'], own: 'ketab' })).result, 'ketab');
    assert.equal((await lookUp({ ...save, taken: ['ketab', 'ketab-2'], own: 'ketab-2' })).result, 'ketab-2');
    // A read hook shows it in another form, and no other document has the slug.
    assert.equal((await lookUp({ ...save, taken: ['ketab'], own: 'ketab', shown: (slug) => `/${slug}` })).result, 'ketab');
  }
});
test('a slug that a read hook changes is not taken for a free one', async () => {
  const { result } = await lookUp({ taken: ['ketab'], shown: (slug) => `/${slug}` });
  assert.match(result, /^ketab-[0-9a-f]{8}$/);
});
test('an update looks a slug up only when it could be taken', async () => {
  const save = async ({ stored = {}, data = {}, query, routeParams = { collection: 'posts', id: '7' } }) => {
    const originalDoc = { id: 7, title: 'ketab', slug: 'ketab', ...stored };
    const { result, calls } = await lookUp({
      taken: ['ketab'], operation: 'update', originalDoc, previousSiblingDoc: originalDoc, data, siblingData: data, value: data.slug ?? originalDoc.slug, req: { query, routeParams },
    });

    return [result, calls.length];
  };
  const draftSave = { draft: 'true' };

  // The row of the document holds the slug already.
  for (const _status of [undefined, null, 'published']) {
    for (const next of [undefined, 'draft', 'published']) {
      assert.deepEqual(await save({ stored: { _status }, data: { stock: 3, _status: next } }), ['ketab', 0]);
    }
  }
  assert.deepEqual(await save({ data: { title: 'ketab' } }), ['ketab', 0]);
  assert.deepEqual(await save({ stored: { slugLock: false }, data: { slug: 'ketab' } }), ['ketab', 0]);

  // Only the versions hold the slug of a draft. A draft save leaves it there, and every other save writes the row.
  const draft = { _status: 'draft' };
  for (const query of [draftSave, { draft: true }]) {
    assert.deepEqual(await save({ stored: draft, data: { stock: 3, _status: 'draft' }, query }), ['ketab', 0]);
  }
  assert.deepEqual(await save({ stored: draft, data: { _status: 'published' } }), ['ketab-2', 1]);
  assert.deepEqual(await save({ stored: draft, data: { _status: 'published' }, query: draftSave }), ['ketab-2', 1]);
  assert.deepEqual(await save({ stored: draft, data: { stock: 3 } }), ['ketab-2', 1]);
  for (const query of [undefined, {}, { draft: 'false' }]) {
    assert.deepEqual(await save({ stored: draft, data: { _status: 'draft' }, query }), ['ketab-2', 1]);
  }
  // The query of a request is about the document in its address. A hook can save another one in the same request.
  for (const routeParams of [{ collection: 'posts', id: '8' }, { collection: 'pages', id: '7' }, { collection: 'posts' }, {}, null]) {
    assert.deepEqual(await save({ stored: draft, data: { stock: 3, _status: 'draft' }, query: draftSave, routeParams }), ['ketab-2', 1]);
  }

  // Another slug.
  assert.deepEqual(await save({ stored: { slug: 'daftar', title: 'daftar' }, data: { title: 'ketab' } }), ['ketab-2', 1]);
  assert.deepEqual(await save({ stored: { slug: null, ...draft }, data: { title: 'ketab', _status: 'draft', slug: 'ketab', slugLock: false }, query: draftSave }), ['ketab-2', 1]);
});
test('unique false skips query', async () => {
  const [slug] = slugField({ unique: false });
  assert.equal(slug.unique, false);
  assert.equal(await slug.hooks.beforeValidate.at(-1)({ operation: 'create', data: { title: 'ketab' }, siblingData: {}, req: { payload: { find: () => { throw Error('unexpected'); } } }, collection: { slug: 'posts' } }), 'ketab');
});
test('nested slugs skip collision query', async () => {
  const [slug] = slugField();
  const result = await slug.hooks.beforeValidate.at(-1)({ operation: 'create', data: { title: 'ketab' }, siblingData: {}, path: ['group', 'slug'], req: { payload: { find: () => { throw Error('unexpected'); } } }, collection: { slug: 'posts' } });
  assert.equal(result, 'ketab');
});

const update = (options, { stored, data = { title: 'نو' }, lock = true, value = stored.slug }) => {
  const [slug] = slugField({ unique: false, ...options });

  return slug.hooks.beforeValidate.at(-1)({
    operation: 'update', data: { ...data, slugLock: lock }, siblingData: { slugLock: lock }, originalDoc: stored, previousSiblingDoc: stored, value,
  });
};
const beforePublishing = (doc) => !doc.publishedAt;

test('a follow rule reads the stored document', async () => {
  const stored = { title: 'کهنه', slug: 'کهنه' };
  const publishedAt = '2026-01-01T00:00:00.000Z';
  const options = { regenerateOnSourceChange: beforePublishing };

  assert.equal(await update(options, { stored }), 'نو');
  assert.equal(await update(options, { stored: { ...stored, publishedAt } }), 'کهنه');
  // This save publishes the document, but the stored one is not published yet.
  assert.equal(await update(options, { stored, data: { title: 'نو', publishedAt } }), 'نو');
  // The document saved itself before it had a title.
  assert.equal(await update(options, { stored: { title: '', slug: null } }), 'نو');
});
test('the follow rule is asked only when a locked slug could follow a new source', async () => {
  const stored = { title: 'کهنه', slug: 'کهنه' };
  const asked = [];
  const options = { regenerateOnSourceChange: (doc) => { asked.push(doc); return false; } };

  assert.equal(await update(options, { stored, lock: false, value: 'لینک من' }), 'لینک-من');
  assert.equal(await update(options, { stored, data: { title: 'کهنه' } }), 'کهنه');
  assert.equal(await update(options, { stored, data: { title: '' } }), 'کهنه');
  const [slug] = slugField({ unique: false, ...options });
  assert.equal(await slug.hooks.beforeValidate.at(-1)({ operation: 'create', data: { title: 'نو' }, siblingData: {} }), 'نو');
  assert.deepEqual(asked, []);

  assert.equal(await update(options, { stored }), 'کهنه');
  assert.deepEqual(asked, [stored]);
});
test('the Admin gets the labels and never the follow rule', () => {
  const labels = { change: { fa: 'تغییر لینک', en: 'Change link' } };
  const clientProps = (slug) => slug.admin.components.Field.clientProps;

  const [slug] = slugField({ regenerateOnSourceChange: beforePublishing, labels });
  assert.deepEqual(clientProps(slug).labels, labels);
  for (const metadata of [clientProps(slug), slug.custom.nexload.slug]) {
    assert.ok(Object.values(metadata).every((entry) => typeof entry !== 'function'));
  }
  assert.equal('labels' in clientProps(slugField()[0]), false);
});

test('an update without the lock uses the stored lock', async () => {
  const typed = { title: 'کهنه', slug: 'لینک-من', slugLock: false };
  // Payload gives the hook the stored slug when the save does not hold one.
  const save = (stored, data, rest) => {
    const [slug] = slugField({ unique: false });

    return slug.hooks.beforeValidate.at(-1)({
      operation: 'update', data, siblingData: data, originalDoc: stored, previousSiblingDoc: stored, value: data.slug ?? stored.slug, ...rest,
    });
  };

  assert.equal(await save(typed, { title: 'نو' }), 'لینک-من');
  assert.equal(await save(typed, { slug: 'لینک دوم' }), 'لینک-دوم');
  assert.equal(await save(typed, { title: 'نو' }, { previousSiblingDoc: undefined }), 'لینک-من');

  // A lock in the save wins, and a stored lock that is on or missing keeps the slug locked.
  assert.equal(await save(typed, { title: 'نو', slugLock: true }), 'نو');
  for (const slugLock of [true, undefined]) {
    assert.equal(await save({ ...typed, slugLock }, { title: 'نو' }), 'نو');
    assert.equal(await save({ ...typed, slugLock }, { slug: 'لینک دوم' }), 'لینک-من');
  }

  // A new row has no stored lock; the one of the document belongs to another slug.
  const row = { title: 'ردیف', slug: 'از ردیف' };
  assert.equal(await save(typed, { title: 'نو', rows: [row] }, { siblingData: row, previousSiblingDoc: {}, value: row.slug }), 'نو');
});
test('a create never uses the lock of the document it copies', async () => {
  const [slug] = slugField({ unique: false });
  const source = { title: 'کهنه', slug: 'لینک-من', slugLock: false };
  const data = { title: 'نو' };
  assert.equal(await slug.hooks.beforeValidate.at(-1)({ operation: 'create', data, siblingData: data, originalDoc: source, previousSiblingDoc: source, value: 'لینک-من' }), 'نو');
});

test('a source without a letter or a digit gives no slug', async () => {
  const [slug] = slugField();
  const create = (data, rest) => slug.hooks.beforeValidate.at(-1)({ operation: 'create', data, siblingData: data, value: data.slug, ...rest });

  for (const title of ['!!!', '؟؟', ' - ']) {
    assert.equal(await create({ title }), null);
    assert.equal(await create({ title }, { originalDoc: { title: 'کهنه', slug: 'کهنه' } }), null);
    // As with an empty title, the slug that the save holds is used.
    assert.equal(await create({ title, slug: 'لینک من' }), 'لینک-من');
  }

  const stored = { title: 'کهنه', slug: 'کهنه' };
  assert.equal(await update({}, { stored, data: { title: '!!!' } }), 'کهنه');
  for (const none of ['', null]) {
    assert.equal(await update({}, { stored: { title: 'کهنه', slug: none }, data: { title: '!!!' } }), null);
    assert.equal(await update({}, { stored: { title: '!!!', slug: none }, data: { title: '!!!' } }), null);
    assert.equal(await update({}, { stored: { title: '!!!', slug: none }, data: { title: '' } }), null);
  }
  assert.equal(await update({}, { stored: { title: '!!!', slug: null }, data: { title: 'نو' } }), 'نو');
});
test('an open slug without a letter or a digit is stored as null', async () => {
  const stored = { title: 'کهنه', slug: 'لینک-من', slugLock: false };
  for (const value of ['', '---', '!!!', ' ']) {
    assert.equal(await update({}, { stored, data: {}, lock: false, value }), null);
    const [slug] = slugField();
    const data = { title: 'نو', slugLock: false };
    assert.equal(await slug.hooks.beforeValidate.at(-1)({ operation: 'create', data, siblingData: data, value }), null);
  }
  assert.equal(await update({}, { stored, data: {}, lock: false, value: null }), null);
  // Without a source and an entry, Payload decides.
  assert.equal(await slugField()[0].hooks.beforeValidate.at(-1)({ operation: 'create', data: {}, siblingData: {} }), undefined);
});
