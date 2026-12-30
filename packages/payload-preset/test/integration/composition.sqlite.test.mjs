import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';

import { sqliteAdapter } from '@payloadcms/db-sqlite';
import { redirectsPlugin } from '@payloadcms/plugin-redirects';
import { buildConfig, getPayload } from 'payload';

import { createTestLogger } from '@nexload-sdk/logger/testing';
import { jalaliDateField, moneyField, searchKeyField, slugField } from '@nexload-sdk/payload-fields';
import { flushAfterCommit, runAfterCommit } from '@nexload-sdk/payload-hooks';
import { createTestRevalidator } from '@nexload-sdk/payload-revalidate/testing';
import { nexloadSeo } from '@nexload-sdk/seo/payload';

import { nexloadPreset } from '../../dist/index.js';

test('preset, after-commit, seo, revalidate and fields compose on SQLite', async () => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'payload-preset-composition-'));
  const auditCapture = createTestLogger();
  let payload;

  try {
    const { revalidator, calls } = createTestRevalidator();
    const committed = [];
    const revalidateHooks = revalidator.hooks('posts', {
      tags: ({ doc }) => ['posts', `post:${doc.id}`],
      paths: ({ doc }) => [`/posts/${doc.slug}`],
    });
    const posts = {
      slug: 'posts',
      access: { read: () => true },
      versions: { drafts: true },
      fields: [
        { name: 'title', type: 'text' },
        ...slugField(),
        moneyField({ name: 'price', currency: 'IRT' }),
        jalaliDateField({ name: 'eventAt' }),
        searchKeyField({ name: 'searchKey', sources: ['title'] }),
      ],
      hooks: {
        afterChange: [
          ...revalidateHooks.afterChange,
          ({ doc, req }) => {
            runAfterCommit(req, `probe:${doc.id}`, () => {
              committed.push(doc.id);
            });

            return doc;
          },
        ],
        afterDelete: revalidateHooks.afterDelete,
      },
    };
    // Runs after the audit plugin (order 1000), so the audit afterChange hook has
    // already queued its entry when the write fails.
    const failAfterAudit = (incoming) => ({
      ...incoming,
      collections: incoming.collections.map((collection) =>
        collection.slug === 'posts'
          ? {
              ...collection,
              hooks: {
                ...collection.hooks,
                afterChange: [
                  ...(collection.hooks?.afterChange ?? []),
                  ({ doc }) => {
                    if (doc.title === 'boom') {
                      throw new Error('boom');
                    }

                    return doc;
                  },
                ],
              },
            }
          : collection,
      ),
    });
    failAfterAudit.order = 1001;
    const config = await buildConfig({
      secret: 'composition-secret-0000000000000000000000',
      typescript: { autoGenerate: false },
      db: sqliteAdapter({
        client: { url: `file:${path.join(directory, 'db.sqlite')}` },
        transactionOptions: {},
      }),
      collections: [posts, { slug: 'users', auth: true, fields: [] }],
      globals: [{ slug: 'announcement', fields: [{ name: 'text', type: 'text' }] }],
      plugins: [
        ...nexloadPreset({ audit: { logger: auditCapture.logger } }),
        redirectsPlugin({ collections: ['posts'] }),
        nexloadSeo({
          siteUrl: 'https://shop.example',
          settingsAccess: { update: () => true },
          collections: { posts: { path: (doc) => `/posts/${doc.slug}`, freshness: ['title'] } },
          redirects: true,
        }),
        failAfterAudit,
      ],
    });

    // 1. Persian defaults from the preset.
    assert.equal(config.i18n.fallbackLanguage, 'fa');
    assert.equal(config.admin.timezones.defaultTimezone, 'Asia/Tehran');

    payload = await getPayload({ config, key: 'preset-composition' });

    // 2. Fields normalise Persian input on create.
    const created = await payload.create({
      collection: 'posts',
      data: { title: 'کتاب خوب', price: '۱۲٬۰۰۰', _status: 'published' },
    });
    assert.equal(created.slug, 'کتاب-خوب');
    assert.equal(created.price, 12000);
    assert.equal(created.searchKey, 'کتاب خوب');
    assert.equal(typeof created.publishedAt, 'string');

    // 3. Update regenerates the slug and bumps freshness.
    const updated = await payload.update({
      collection: 'posts',
      id: created.id,
      data: { title: 'کتاب بهتر', _status: 'published' },
    });
    assert.equal(updated.slug, 'کتاب-بهتر');
    assert.equal(typeof updated.contentUpdatedAt, 'string');
    assert.notEqual(updated.contentUpdatedAt, created.contentUpdatedAt);

    // 4. SEO wrote a redirect from the old path.
    const redirects = await payload.find({ collection: 'redirects' });
    assert.deepEqual(redirects.docs.map((doc) => doc.from), ['/posts/کتاب-خوب']);

    // 5. One revalidate batch per committed operation.
    await payload.delete({ collection: 'posts', id: created.id });
    await revalidator.flush();
    assert.equal(calls.length, 3);
    assert.deepEqual(calls[1].paths, [
      { path: '/posts/%DA%A9%D8%AA%D8%A7%D8%A8-%D8%A8%D9%87%D8%AA%D8%B1' },
      { path: '/posts/%DA%A9%D8%AA%D8%A7%D8%A8-%D8%AE%D9%88%D8%A8' },
    ]);
    for (const call of calls) {
      assert.deepEqual(call.tags, ['posts', `post:${created.id}`]);
    }

    // 6. runAfterCommit callbacks ran once per committed change.
    assert.deepEqual(committed, [created.id, created.id]);

    // 7. Audit entries were written after commit, in order.
    const expected = [
      ['payload.document.created', 'posts'],
      ['payload.document.created', 'redirects'],
      ['payload.document.updated', 'posts'],
      ['payload.document.deleted', 'posts'],
    ];
    let cursor = 0;

    for (const entry of auditCapture.entries) {
      const [event, collection] = expected[cursor] ?? [];

      if (entry.event === event && entry.collection === collection) cursor += 1;
    }
    assert.equal(
      cursor,
      expected.length,
      `audit events: ${JSON.stringify(auditCapture.entries.map((e) => [e.event, e.collection]))}`,
    );

    // 8. A failed write leaves no revalidate call and no audit entry.
    const postEntriesBefore = auditCapture.entries.filter((e) => e.collection === 'posts').length;
    await assert.rejects(
      payload.create({
        collection: 'posts',
        data: { title: 'x', price: 'not-a-number', _status: 'published' },
      }),
    );
    await revalidator.flush();
    assert.equal(calls.length, 3);
    assert.equal(auditCapture.entries.filter((e) => e.collection === 'posts').length, postEntriesBefore);

    // 9. A write that fails after every hook, the audit hook included, queued work rolls everything back.
    const callsBeforeBoom = calls.length;
    const committedBeforeBoom = committed.length;
    const postEntriesBeforeBoom = auditCapture.entries.filter((e) => e.collection === 'posts').length;
    await assert.rejects(
      payload.create({
        collection: 'posts',
        data: { title: 'boom', price: '۱٬۰۰۰', _status: 'published' },
      }),
      /boom/,
    );
    await revalidator.flush();
    assert.equal(await flushAfterCommit(payload), true);
    assert.equal(calls.length, callsBeforeBoom);
    assert.equal(committed.length, committedBeforeBoom);
    assert.equal(auditCapture.entries.filter((e) => e.collection === 'posts').length, postEntriesBeforeBoom);
    const boomRows = await payload.find({ collection: 'posts', where: { title: { equals: 'boom' } } });
    assert.equal(boomRows.totalDocs, 0);

    // 10. An update of a global gives one audit entry, without its content.
    const entriesBeforeGlobal = auditCapture.entries.length;
    await payload.updateGlobal({ slug: 'announcement', data: { text: 'سلام' } });
    const globalEntries = auditCapture.entries.slice(entriesBeforeGlobal);
    assert.deepEqual(globalEntries.map(({ event, global }) => [event, global]), [['payload.global.updated', 'announcement']]);
    assert.doesNotMatch(JSON.stringify(globalEntries), /سلام/);
  } finally {
    try {
      await payload?.destroy?.();
    } finally {
      fs.rmSync(directory, { force: true, recursive: true });
    }
  }
});
