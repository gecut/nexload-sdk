import { rmSync } from 'node:fs';
import { cp } from 'node:fs/promises';
import process from 'node:process';
import { URL } from 'node:url';

/**
 * Imports the built package from a second folder, as when an application has two installed copies. The process has a
 * folder of its own, because the runner starts the test files at the same time, and keeps it to its end, because the
 * package loads a part of itself later.
 */
export async function importCopy(name) {
  const root = new URL('../', import.meta.url);
  const copy = new URL(`node_modules/.cache/copies/${name}-${process.pid}/`, root);
  process.once('exit', () => rmSync(copy, { recursive: true, force: true }));
  await cp(new URL('dist', root), new URL('dist', copy), { recursive: true });
  await cp(new URL('package.json', root), new URL('package.json', copy));

  return import(new URL('dist/index.js', copy));
}
