import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import process from 'node:process';
import { test } from 'node:test';
import { fileURLToPath, URL } from 'node:url';

import { configureLogger } from '@nexload-sdk/logger';

import { payloadLoggerPlugin } from '../dist/index.js';

test('sets config.logger when unset', () => {
  const plugin = payloadLoggerPlugin();
  const destination = { write() {} };
  configureLogger({ service: 'cms-test', destination });

  const result = plugin({});

  assert.ok(result.logger);
  assert.equal(result.logger.options.base.service, 'cms-test');
  assert.equal(result.logger.destination, destination);
});

test('keeps host config.logger', () => {
  const plugin = payloadLoggerPlugin();
  const hostLogger = { custom: true };
  const config = { logger: hostLogger };
  const result = plugin(config);

  assert.equal(result, config);
  assert.equal(result.logger, hostLogger);
});

// `payload run` and `payload migrate` load the config without the entry point that calls `configureLogger`.
test('works when configureLogger was never called', () => {
  const script = `
    import { createRequire } from 'node:module';
    import { payloadLoggerPlugin } from './dist/index.js';

    const { logger } = payloadLoggerPlugin()({});
    if ('destination' in logger) throw new Error('unexpected destination');
    // Payload builds its logger the same way, with its own pino.
    const pino = createRequire(import.meta.resolve('payload'))('pino');
    pino(logger.options, logger.destination).info({ event: 'payload.script.started', password: 'fixture' }, 'Started');
  `;
  const output = execFileSync(process.execPath, ['--input-type=module', '--eval', script], {
    cwd: fileURLToPath(new URL('../', import.meta.url)),
    encoding: 'utf8',
    // No LOG_LEVEL and no SERVICE_NAME, so that only the defaults count.
    env: {},
  });
  const lines = output.trim().split('\n');

  assert.equal(lines.length, 1, output);
  const entry = JSON.parse(lines[0]);
  assert.equal(entry.level, 'info');
  assert.equal(entry.service, 'unknown');
  assert.equal(entry.event, 'payload.script.started');
  assert.equal(entry.msg, 'Started');
  assert.equal(entry.password, '[REDACTED]');
});
