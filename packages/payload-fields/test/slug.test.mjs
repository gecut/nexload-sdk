import assert from 'node:assert/strict';
import test from 'node:test';
import { slugField } from '../dist/slug/index.js';

test('suffixes collisions and preserves request context', async () => {
  const [slug] = slugField({ source: 'title' });
  const taken = new Set(['ketab', 'ketab-2']);
  const calls = [];
  const req = { locale: 'fa', i18n: { language: 'fa' }, payload: { find: async (args) => { calls.push(args); return { docs: taken.has(args.where.and[0].slug.equals) ? [{}] : [] }; } } };
  assert.equal(await slug.hooks.beforeValidate.at(-1)({ operation: 'update', originalDoc: { id: 7 }, data: { title: 'ketab' }, siblingData: {}, req, collection: { slug: 'posts' }, path: 'slug' }), 'ketab-3');
  assert.equal(calls[0].locale, 'fa');
  assert.equal(calls[0].req, req);
  assert.deepEqual(calls[0].where.and[1], { id: { not_equals: 7 } });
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
