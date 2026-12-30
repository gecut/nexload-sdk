import process from 'node:process';
import { test } from 'node:test';

import { postgresAdapter } from '@payloadcms/db-postgres';

import { runComposition } from './composition.mjs';

const databaseURL = process.env.PAYLOAD_PRESET_POSTGRES_URL;

test('preset, after-commit, seo, revalidate and fields compose on Postgres', { skip: !databaseURL }, async () => {
  const schemaName = `payload_preset_${Date.now()}`;

  await runComposition({
    db: postgresAdapter({ pool: { connectionString: databaseURL }, schemaName }),
    dialect: 'postgres',
    dropDb: (payload) => payload.db.pool.query(`DROP SCHEMA IF EXISTS "${schemaName}" CASCADE`),
  });
});
