import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';

import { sqliteAdapter } from '@payloadcms/db-sqlite';

import { runComposition } from './composition.mjs';

test('preset, after-commit, seo, revalidate and fields compose on SQLite', async (t) => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'payload-preset-composition-'));
  t.after(() => fs.rmSync(directory, { force: true, recursive: true }));

  await runComposition({
    db: sqliteAdapter({
      client: { url: `file:${path.join(directory, 'db.sqlite')}` },
      transactionOptions: {},
    }),
    dialect: 'sqlite',
  });
});
