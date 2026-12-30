import fs, { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { syncBuiltinESMExports } from "node:module";
import os from "node:os";
import { dirname, join } from "node:path";

export const MiB = 2 ** 20;
export const GiB = 2 ** 30;

/** A folder with these files, removed after the test. */
export async function fixture(t, files) {
  const root = await mkdtemp(join(os.tmpdir(), "healthcheck-"));
  t.after(() => rm(root, { recursive: true, force: true }));

  for (const [name, content] of Object.entries(files)) {
    const path = join(root, name);
    await mkdir(dirname(path), { recursive: true });
    await writeFile(path, `${content}\n`);
  }

  return root;
}

/** cgroup v2, 512 MiB: 500 MiB in use, 380 MiB of it reclaimable page cache. */
export const fullOfCache = {
  "memory.current": 500 * MiB,
  "memory.max": 512 * MiB,
  "memory.stat": `anon 1\ninactive_file ${380 * MiB}\nactive_file 7`,
};

export const usage = {
  rss: 256 * MiB,
  heapTotal: 80 * MiB,
  heapUsed: 60 * MiB,
  external: 4 * MiB,
  arrayBuffers: MiB,
};

/** Replaces properties of an object until the test ends. */
export function stub(t, target, values) {
  for (const [name, value] of Object.entries(values)) {
    const descriptor = Object.getOwnPropertyDescriptor(target, name);
    Object.defineProperty(target, name, { configurable: true, enumerable: true, writable: true, value });
    t.after(() => {
      if (descriptor) Object.defineProperty(target, name, descriptor);
      else delete target[name];
    });
  }
}

/** Makes this file unreadable for the package until the test ends, also when root runs the test. */
export function denyRead(t, path) {
  const { readFile } = fs;
  t.after(() => {
    fs.readFile = readFile;
    syncBuiltinESMExports();
  });
  fs.readFile = async (file, ...rest) => {
    if (file === path) throw Object.assign(new Error("permission denied"), { code: "EACCES" });

    return readFile(file, ...rest);
  };
  syncBuiltinESMExports();
}
