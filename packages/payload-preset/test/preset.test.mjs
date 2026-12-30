import assert from 'node:assert/strict';
import { test } from 'node:test';

import { configureLogger } from '@nexload-sdk/logger';
import { createTestLogger } from '@nexload-sdk/logger/testing';
import { moneyField } from '@nexload-sdk/payload-fields';
import { afterCommitPlugin, flushAfterCommit, isAfterCommitInstalled, runAfterCommit } from '@nexload-sdk/payload-hooks';

import { nexloadPreset } from '../dist/index.js';

test('nexloadPreset() returns five plugins by default', () => {
  const plugins = nexloadPreset();
  assert.equal(plugins.length, 5);
});

test('afterCommit: false leaves the after-commit plugin out', () => {
  assert.equal(nexloadPreset({ afterCommit: false }).length, 4);
});

test('the default preset installs after-commit on init', async () => {
  let config = { collections: [] };

  for (const plugin of nexloadPreset()) config = await plugin(config);
  const payload = { db: { commitTransaction: async () => {}, rollbackTransaction: async () => {} } };

  await config.onInit(payload);
  assert.equal(isAfterCommitInstalled(payload), true);
});

/** Builds the config, creates its adapter as Payload does and lets one callback fail. */
async function failOneCallback(plugins) {
  const db = { commitTransaction: async () => {}, rollbackTransaction: async () => {} };
  const config = plugins.reduce((current, plugin) => plugin(current), { collections: [], db: { init: () => db } });
  const payload = {};
  payload.db = config.db.init({ payload });
  assert.equal(isAfterCommitInstalled(payload), true, 'installed with the adapter, before any onInit');

  runAfterCommit({ payload, transactionID: 'tx1' }, 'fails', () => {
    throw new Error('callback failed');
  });
  await payload.db.commitTransaction('tx1');
  assert.equal(await flushAfterCommit(payload), true);
}

const failures = (entries) => entries
  .filter((entry) => entry.event === 'payload-hooks.after_commit.callback_failed')
  .map((entry) => entry.err.message);

test('the default preset installs when Payload creates the adapter', async () => {
  await failOneCallback(nexloadPreset());
});

test('afterCommit options reach the plugin', async () => {
  const { logger, entries } = createTestLogger();

  await failOneCallback(nexloadPreset({ afterCommit: { logger } }));

  assert.deepEqual(failures(entries), ['callback failed']);
});

for (const [name, options] of [
  ['no option', {}],
  ['afterCommit: undefined', { afterCommit: undefined }],
  ['afterCommit: true', { afterCommit: true }],
  ['afterCommit: {}', { afterCommit: {} }],
]) {
  test(`${name} installs with the default logger`, async () => {
    const entries = [];
    configureLogger({
      service: 'preset-default',
      destination: { write: (line) => entries.push(JSON.parse(line)) },
      force: true,
    });

    await failOneCallback(nexloadPreset(options));

    assert.deepEqual(failures(entries), ['callback failed']);
    assert.equal(entries[0].module, 'payload-hooks');
  });
}

test('the logger of the preset wins over a plugin listed later', async () => {
  const preset = createTestLogger();
  const later = createTestLogger();

  await failOneCallback([
    ...nexloadPreset({ afterCommit: { logger: preset.logger } }),
    afterCommitPlugin({ logger: later.logger }),
  ]);

  assert.deepEqual(failures(preset.entries), ['callback failed']);
  assert.deepEqual(later.entries, []);
});

test('omits disabled capabilities', () => {
  assert.equal(nexloadPreset({ persian: false }).length, 4);
  assert.equal(nexloadPreset({ logger: false }).length, 4);
  assert.equal(nexloadPreset({ fields: false }).length, 4);
  assert.equal(nexloadPreset({ audit: false }).length, 4);
  assert.deepEqual(
    nexloadPreset({
      persian: false,
      logger: false,
      afterCommit: false,
      fields: false,
      audit: false,
    }),
    [],
  );
});

test('passes fields and audit options through', () => {
  const customGenerator = async () => 'custom-slug';
  const plugins = nexloadPreset({
    fields: { slugGenerators: { custom: customGenerator } },
    audit: { collections: ['targeted'], operations: ['delete'] },
  });

  const baseConfig = {
    collections: [
      { slug: 'targeted', fields: [] },
      { slug: 'other', fields: [] },
    ],
  };

  const config = plugins.reduce((c, plugin) => plugin(c), baseConfig);

  // Proves fields options reached payloadFieldsPlugin:
  const endpoint = config.endpoints?.find((e) => e.path === '/payload-fields/generate-slug');
  assert.ok(endpoint, 'generate-slug endpoint should be registered');

  // Proves audit options took effect:
  const targeted = config.collections.find((c) => c.slug === 'targeted');
  const other = config.collections.find((c) => c.slug === 'other');
  assert.ok(targeted.hooks?.afterDelete, 'targeted collection gets afterDelete hook');
  assert.equal(targeted.hooks?.afterChange, undefined, 'targeted collection omits afterChange hook');
  assert.equal(other.hooks?.afterDelete, undefined, 'other collection is excluded from audit hooks');
  assert.equal(other.hooks?.afterChange, undefined, 'other collection is excluded from audit hooks');
});

test('collection added by a host plugin listed after the preset gets audit and field hooks', () => {
  const late = (config) => ({
    ...config,
    collections: [
      ...(config.collections ?? []),
      {
        slug: 'late-posts',
        fields: [moneyField({ name: 'price', currency: 'IRT' })],
      },
    ],
  });

  const presetPlugins = nexloadPreset();
  const allPlugins = [...presetPlugins, late];

  // Sort a COPY of the array by order
  const sorted = allPlugins.slice().sort((a, b) => (a.order ?? 0) - (b.order ?? 0));
  const config = sorted.reduce((c, plugin) => plugin(c), {});

  const latePosts = config.collections?.find((c) => c.slug === 'late-posts');
  assert.ok(latePosts, 'late-posts collection must exist');
  assert.ok(
    latePosts.hooks?.afterChange,
    'late-posts must have audit afterChange hook',
  );
  assert.ok(
    latePosts.hooks?.beforeOperation,
    'late-posts must have fields beforeOperation hook',
  );
  assert.deepEqual(
    sorted.map((p) => p.order ?? 0),
    [0, 0, 0, 0, 900, 1000],
  );
});
