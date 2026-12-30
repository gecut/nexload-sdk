import { cp, rm } from "node:fs/promises";

const packageRoot = new URL("../", import.meta.url);

/**
 * Installs a copy of this package and gives the URL of its Node entry.
 * Each call site needs its own name, because test files run at the same time.
 */
export async function installCopy(name) {
  const copy = new URL(`node_modules/.cache/copies/${name}/`, packageRoot);

  await rm(copy, { recursive: true, force: true });
  for (const part of ["dist", "package.json"]) {
    await cp(new URL(part, packageRoot), new URL(part, copy), { recursive: true });
  }

  return new URL("dist/index.js", copy);
}

/**
 * Imports an installed copy of this package with a module state of its own.
 * A query on the entry is not enough: the entry would be new, but the chunks behind it would be shared.
 */
export async function importCopy(name) {
  return import(await installCopy(name));
}
