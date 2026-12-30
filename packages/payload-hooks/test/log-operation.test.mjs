import assert from 'node:assert/strict';
import { test } from 'node:test';

import { configureLogger } from '@nexload-sdk/logger';

import { logOperation } from '../dist/index.js';

const lines = [];
configureLogger({
  destination: { write: (line) => lines.push(JSON.parse(line)) },
  force: true,
  level: 'info',
  service: 'test',
});

const collection = { slug: 'posts' };
const data = { title: 'given' };
const doc = { id: 1, title: 'saved' };

for (const [title, hookType, args, expected] of [
  ['beforeChange returns data', 'beforeChange', { data, doc }, data],
  ['beforeChange without data returns null', 'beforeChange', { doc }, null],
  ...['afterChange', 'afterDelete', 'afterRead'].flatMap((hookType) => [
    [`${hookType} returns doc`, hookType, { doc }, doc],
    [`${hookType} returns doc also when data is present`, hookType, { data, doc }, doc],
    [`${hookType} without doc returns null`, hookType, { data }, null],
  ]),
]) {
  test(title, () => {
    assert.equal(logOperation(hookType)({ collection, ...args }), expected);
  });
}

test('one info entry has the slug of the collection and no document data', () => {
  lines.length = 0;

  logOperation('afterChange')({ collection, data, doc });

  assert.equal(lines.length, 1);
  const { collection: slug, msg } = lines[0];
  assert.deepEqual({ msg, slug }, { msg: 'afterChange', slug: 'posts' });
  assert.equal(JSON.stringify(lines).includes('saved'), false);
  assert.equal(JSON.stringify(lines).includes('given'), false);
});
