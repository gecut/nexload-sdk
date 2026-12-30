import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { test } from 'node:test';

function run(code, env = {}) {
  const result = spawnSync(process.execPath, ['--input-type=module', '-e', `import { configureLogger } from './dist/index.js'; ${code}`], { cwd: new URL('..', import.meta.url), env: { ...process.env, ...env }, encoding: 'utf8' });
  assert.equal(result.status, 0, result.stderr);

  return result.stdout;
}

test('formats level, service and message without ANSI on a non-TTY', () => {
  const output = run(`configureLogger({ service: 'shop', pretty: true }).info({ orderId: 42 }, 'Order placed')`);
  assert.match(output, /^\d\d:\d\d:\d\d INFO shop Order placed .*orderId=42/m);
  assert.equal(output.includes(String.fromCharCode(27)), false);
});

test('prints error type, message and stack', () => {
  const output = run(`configureLogger({ service: 'shop', pretty: true }).error({ err: new TypeError('broken') }, 'Failed')`);
  assert.match(output, /TypeError: broken/);
  assert.match(output, /\n\s+at /);
});

const FAILED_QUERY = `
  const cause = Object.assign(new Error('duplicate key value violates unique constraint'), { code: '23505' });
  const error = Object.assign(new Error('Failed query: update "x"\\nsecond line', { cause }), { code: 'ECODE' });
`;

test('prints the code and the cause of an error, and a message with line breaks once', () => {
  const output = run(`${FAILED_QUERY} configureLogger({ service: 'shop', pretty: true }).error({ err: error }, 'Failed')`);

  assert.match(output, /Error \[ECODE\]: Failed query: update "x"\nsecond line\n\s+at /);
  assert.equal(output.split('second line').length - 1, 1);
  assert.match(output, /\nCaused by: Error \[23505\]: duplicate key value violates unique constraint\n\s+at /);
});

test('prints an error without a code as before', () => {
  const output = run(`configureLogger({ service: 'shop', pretty: true }).error({ err: new Error('m') }, 'Failed')`);

  assert.match(output, / Failed pid=\d+ Error: m\n {4}at /);
  assert.equal(output.includes('Caused by'), false);
  assert.equal(output.includes('undefined'), false);
});

test('prints each cause of a chain, also one that is not an error', () => {
  const output = run(`
    const error = new Error('outer', { cause: new TypeError('middle', { cause: 'plain reason' }) });
    configureLogger({ service: 'shop', pretty: true }).error({ err: error }, 'Failed');
  `);

  assert.equal(output.split('\nCaused by: ').length - 1, 2);
  assert.match(output, /Error: outer\n[^]*\nCaused by: TypeError: middle\n[^]*\nCaused by: string: plain reason\n$/);
});

test('prints the errors of an AggregateError, with their own causes', () => {
  const output = run(`
    const refused = (port) => Object.assign(new Error('connect ' + port + '\\nretry later'), { code: 'ECONNREFUSED' });
    const errors = [refused(1), Object.assign(refused(2), { cause: new Error('inner cause') })];
    const error = new AggregateError(errors, 'All failed', { cause: new Error('outer cause') });
    configureLogger({ service: 'shop', pretty: true }).error({ err: error }, 'Failed');
  `);

  assert.match(output, /AggregateError: All failed\n {4}at /);
  assert.match(output, /\n {2}- Error \[ECONNREFUSED\]: connect 1\n {4}retry later\n {8}at /);
  assert.match(output, /\n {2}- Error \[ECONNREFUSED\]: connect 2\n {4}retry later\n {8}at /);
  assert.match(output, /\n {4}Caused by: Error: inner cause\n {8}at /);
  assert.match(output, /\nCaused by: Error: outer cause\n {4}at /);
});

test('prints the code and the cause without a stack in production', () => {
  const output = run(
    `${FAILED_QUERY} configureLogger({ service: 'shop', pretty: true }).error({ err: error }, 'Failed')`,
    { NODE_ENV: 'production' },
  );

  assert.match(output, /Error \[ECODE\]: Failed query: update "x"\nsecond line\nCaused by: Error \[23505\]: duplicate key value violates unique constraint\n$/);
});

test('a message that holds stack frames of its own is printed once', () => {
  const output = run(`
    const error = new Error('Worker failed: Error: broken\\n    at job (worker.js:1:1)\\nend of worker');
    configureLogger({ service: 'shop', pretty: true }).error({ err: error }, 'Failed');
  `);

  assert.match(output, /end of worker\n {4}at /);
  assert.equal(output.split('worker.js:1:1').length - 1, 1);
  assert.equal(output.split('end of worker').length - 1, 1);
});

test('a message that starts with a line break is printed once', () => {
  const output = run(`configureLogger({ service: 'shop', pretty: true }).error({ err: new Error('\\nInvalid call') }, 'Failed')`);

  assert.match(output, / Error: \nInvalid call\n {4}at /);
});

test('a message that changed after the stack was made does not hide the frames', () => {
  const output = run(`
    const error = new Error('first\\nold line');
    // Node makes the text of the stack on the first read.
    if (!error.stack.includes('old line')) throw new Error('The stack has no old message');
    error.message = 'changed';
    configureLogger({ service: 'shop', pretty: true }).error({ err: error }, 'Failed');
  `);

  assert.match(output, /Error: changed\n {4}at /);
  assert.equal(output.includes('old line'), false);
});

test('a changed message that is also the name of a frame does not hide that frame', () => {
  const output = run(`
    function load() {
      const error = new Error('first\\nold line');
      if (!error.stack.includes('old line')) throw new Error('The stack has no old message');
      error.message = 'load';
      return error;
    }
    configureLogger({ service: 'shop', pretty: true }).error({ err: load() }, 'Failed');
  `);

  assert.match(output, / Error: load\n {4}at load /);
  assert.equal(output.includes('old line'), false);
});

test('keeps a stack that has no frames in the format of Node', () => {
  const output = run(`
    const log = configureLogger({ service: 'shop', pretty: true });
    const failed = (stack) => log.error({ err: Object.assign(new Error('two\\nlines'), { stack }) }, 'Failed');
    failed('Error: two\\nlines\\n\\tat tab (a.js:1:2)');
    failed('Error: two\\nlines\\nstep one\\nstep two');
    failed('Error: two\\nlines');
    failed('load@a.js:1:2\\nmain@a.js:3:4');
  `).replaceAll(/^\S+ ERROR shop Failed pid=\d+ /gm, '');

  assert.equal(output, [
    'Error: two\nlines\n\tat tab (a.js:1:2)\n',
    'Error: two\nlines\nstep one\nstep two\n',
    'Error: two\nlines\n',
    'Error: two\nlines\nload@a.js:1:2\nmain@a.js:3:4\n',
  ].join(''));
});

test('keeps the position that Node writes before the message of a syntax error', () => {
  const output = run(`
    const { mkdtempSync, rmSync, writeFileSync } = await import('node:fs');
    const { createRequire } = await import('node:module');
    const { tmpdir } = await import('node:os');
    const { join } = await import('node:path');
    const folder = mkdtempSync(join(tmpdir(), 'nexload-logger-'));
    const file = join(folder, 'broken.cjs');
    writeFileSync(file, 'const a = 1;\\nconst b = ;\\n');
    try {
      createRequire(file)(file);
    } catch (error) {
      configureLogger({ service: 'shop', pretty: true }).error({ err: error }, 'Failed');
    } finally {
      rmSync(folder, { recursive: true });
    }
  `);

  assert.match(output, /SyntaxError: Unexpected token ';'\n\S*broken\.cjs:2\nconst b = ;\n\s+\^\n {4}at /);
  assert.equal(output.split('Unexpected token').length - 1, 1);
});

test('prints the censor of a redacted error or a redacted part of it', () => {
  const output = run(`
    const log = (paths) => configureLogger({ service: 'shop', pretty: true, force: true, redact: { paths } })
      .error({ err: new Error('hidden reason\\nhidden line', { cause: new Error('hidden cause') }) }, 'Failed');
    log(['err']);
    log(['err.message', 'err.cause']);
  `);

  assert.match(output, /^\S+ ERROR shop Failed pid=\d+ \[REDACTED\]\n/);
  assert.match(output, /Error: \[REDACTED\]\n {4}at [^]*\nCaused by: \[REDACTED\]\n$/);
  assert.equal(output.includes('hidden'), false);
});

test('prints the censor of redacted errors of an AggregateError', () => {
  const output = run(`
    const error = new AggregateError([new Error('hidden reason')], 'All failed');
    configureLogger({ service: 'shop', pretty: true, redact: { paths: ['err.errors'] } }).error({ err: error }, 'Failed');
  `);

  assert.match(output, /AggregateError: All failed\n {4}at [^]*\n {2}- \[REDACTED\]\n$/);
  assert.equal(output.includes('hidden'), false);
});

test('a redacted message is not printed from a stack without frames', () => {
  for (const censor of ['[REDACTED]', '']) {
    const output = run(`
      Error.stackTraceLimit = 0;
      configureLogger({ service: 'shop', pretty: true, redact: { paths: ['err.message'], censor: '${censor}' } })
        .error({ err: new Error('hidden reason\\nhidden line') }, 'Failed');
    `);

    assert.equal(output.endsWith(` Error: ${censor}\n`), true, output);
  }
});

test('colours a known level on a TTY only', () => {
  const output = run(`
    process.stdout.isTTY = true;
    const logger = configureLogger({ service: 'shop', pretty: true });
    logger.error('Failed');
    logger.info({ level: 'notice', time: 'soon' }, 'Odd line');
  `);

  assert.equal(output.slice(8).startsWith(' \u001b[31mERROR\u001b[0m shop Failed '), true);
  assert.match(output, /\n--:--:-- NOTICE shop Odd line /);
});

test('production defaults to JSON', () => {
  const output = run(`configureLogger({ service: 'shop' }).info('ready')`, { NODE_ENV: 'production' });
  assert.equal(JSON.parse(output).msg, 'ready');
});
