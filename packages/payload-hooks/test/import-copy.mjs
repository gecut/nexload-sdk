import { cp, rm } from 'node:fs/promises';
import { URL } from 'node:url';

/** Imports the built package from a second folder, as when an application has two installed copies. */
export async function importCopy(name) {
  const root = new URL('../', import.meta.url);
  const copy = new URL(`node_modules/.cache/copies/${name}/`, root);
  await rm(copy, { recursive: true, force: true });
  await cp(new URL('dist', root), new URL('dist', copy), { recursive: true });
  await cp(new URL('package.json', root), new URL('package.json', copy));

  return import(new URL('dist/index.js', copy));
}
