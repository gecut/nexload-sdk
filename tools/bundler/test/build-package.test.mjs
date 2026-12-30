import assert from "node:assert/strict";
import { mkdir, mkdtemp, readdir, readFile, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";

import { buildPackage } from "../index.js";

// Below the repository, so that a fixture finds the same `typescript` as a real package.
const cache = fileURLToPath(new URL("../node_modules/.cache/", import.meta.url));

const manifest = { name: "fixture", version: "1.2.3", type: "module" };
const tsconfig = {
  compilerOptions: {
    declaration: true,
    declarationMap: true,
    emitDeclarationOnly: true,
    jsx: "react-jsx",
    module: "ESNext",
    moduleResolution: "Bundler",
    outDir: "./dist",
    rootDir: "./src",
    strict: true,
    target: "ES2022",
    types: [],
  },
  include: ["src"],
};

/** Writes a package and returns its folder. `files` maps a path to its text. */
async function fixture(t, files) {
  await mkdir(cache, { recursive: true });
  const cwd = await mkdtemp(path.join(cache, "bundler-"));
  t.after(() => rm(cwd, { recursive: true, force: true }));

  const all = { "package.json": JSON.stringify(manifest), "tsconfig.json": JSON.stringify(tsconfig), ...files };
  for (const [file, text] of Object.entries(all)) {
    await mkdir(path.dirname(path.join(cwd, file)), { recursive: true });
    await writeFile(path.join(cwd, file), text);
  }

  return cwd;
}

/** Every file below `dist`, sorted, as a map of path to text. */
async function output(cwd, dir = "dist") {
  const root = path.join(cwd, dir);
  const entries = await readdir(root, { recursive: true, withFileTypes: true });
  const files = entries
    .filter((entry) => entry.isFile())
    .map((entry) => path.relative(root, path.join(entry.parentPath, entry.name)))
    .sort();

  return Object.fromEntries(await Promise.all(files.map(async (file) => [file, await readFile(path.join(root, file), "utf8")])));
}

const scripts = (files) => Object.keys(files).filter((file) => file.endsWith(".js"));
const holding = (files, marker) => scripts(files).filter((file) => files[file].includes(marker));

const shared = {
  "src/shared.ts": 'export const table = (key: string) => ["shared marker", key];\n',
  "src/a.ts": 'import { table } from "./shared.js";\nexport const a = () => table("a");\n',
  "src/b/index.ts": 'import { table } from "../shared.js";\nexport const b = () => table("b");\n',
};
const sharedEntries = ["src/a.ts", "src/b/index.ts"];

test("a type error rejects with file, line and code", async (t) => {
  const cwd = await fixture(t, { "src/index.ts": 'export const broken: number = "text";\n' });

  await assert.rejects(buildPackage({ cwd, entryPoints: ["src/index.ts"] }), /src\/index\.ts\(1,14\): error TS2322/);
});

test("a declaration with an extensionless relative import rejects", async (t) => {
  const cwd = await fixture(t, {
    "src/index.ts": 'export * from "./other";\nexport * as named from "./named";\nexport type Value = import("./more/other").Other;\n',
    "src/other.ts": "export const other = 1;\n",
    "src/named.ts": "export const one = 1;\n",
    "src/more/other.ts": "export type Other = string;\n",
  });

  await assert.rejects(buildPackage({ cwd, entryPoints: ["src/index.ts"] }), (error) => {
    assert.match(error.message, /dist\/index\.d\.ts: "\.\/other" has no file extension/);
    assert.match(error.message, /dist\/index\.d\.ts: "\.\/named" has no file extension/);
    assert.match(error.message, /dist\/index\.d\.ts: "\.\/more\/other" has no file extension/);

    return true;
  });
});

test("a syntax error rejects", async (t) => {
  const cwd = await fixture(t, { "src/index.ts": "export const = 1;\n" });

  await assert.rejects(buildPackage({ cwd, entryPoints: ["src/index.ts"], esbuild: { logLevel: "silent" } }), /src\/index\.ts:1:13/);
});

test("two builds of one source are byte-identical", async (t) => {
  const [first, second] = [await fixture(t, shared), await fixture(t, shared)];
  await buildPackage({ cwd: first, entryPoints: sharedEntries });
  await buildPackage({ cwd: second, entryPoints: sharedEntries });
  const expected = await output(first);

  assert.ok(Object.keys(expected).some((file) => file.endsWith(".js.map")));
  assert.ok(Object.keys(expected).some((file) => file.endsWith(".d.ts.map")));
  // The second fixture proves that the folder of a checkout does not reach the output.
  assert.deepEqual(await output(second), expected);

  await buildPackage({ cwd: first, entryPoints: sharedEntries });
  assert.deepEqual(await output(first), expected);
});

test("the banner holds name and version only", async (t) => {
  const cwd = await fixture(t, shared);
  await buildPackage({ cwd, entryPoints: sharedEntries });
  const files = await output(cwd);

  for (const file of scripts(files)) assert.equal(files[file].split("\n")[0], "// fixture v1.2.3", file);
});

test("shared code goes to one internal chunk", async (t) => {
  const cwd = await fixture(t, shared);
  await buildPackage({ cwd, entryPoints: sharedEntries });
  const files = await output(cwd);
  const copies = holding(files, "shared marker");

  assert.equal(copies.length, 1, String(copies));
  assert.match(copies[0], /^internal\//);
  assert.ok(files["a.js"] && files["b/index.js"], "entries keep their path below src");
  assert.ok(files["a.d.ts"] && files["b/index.d.ts"], "declarations stand next to the entries");
  const { b } = await import(path.join(cwd, "dist/b/index.js"));
  assert.deepEqual(b(), ["shared marker", "b"]);
});

test("a \"use client\" entry keeps its directive as first statement and chunks carry none", async (t) => {
  const cwd = await fixture(t, {
    ...shared,
    "src/a.ts": `"use client";\n${shared["src/a.ts"]}`,
    "src/b/index.ts": `"use client";\n${shared["src/b/index.ts"]}`,
  });
  await buildPackage({ cwd, entryPoints: sharedEntries });
  const files = await output(cwd);

  assert.equal(scripts(files).length, 3);
  for (const file of scripts(files)) {
    if (file.startsWith("internal/")) assert.doesNotMatch(files[file], /use client/, file);
    else assert.match(files[file], /^\/\/ fixture v1\.2\.3\n"use client";\n/, file);
  }
});

test("dependencies and peer dependencies stay external, dev dependencies are bundled", async (t) => {
  const installed = (name) => ({
    [`node_modules/${name}/package.json`]: JSON.stringify({ name, type: "module", exports: { ".": { types: "./index.d.ts", default: "./index.js" } } }),
    [`node_modules/${name}/index.js`]: `export const value = "${name} marker";\n`,
    [`node_modules/${name}/index.d.ts`]: "export declare const value: string;\n",
  });
  const cwd = await fixture(t, {
    ...installed("runtime"),
    ...installed("peer"),
    ...installed("inlined"),
    "package.json": JSON.stringify({
      ...manifest,
      dependencies: { runtime: "1.0.0" },
      peerDependencies: { peer: "1.0.0" },
      devDependencies: { inlined: "1.0.0" },
    }),
    "src/index.ts": ["runtime", "peer", "inlined"].map((name) => `export { value as ${name} } from "${name}";\n`).join(""),
  });
  await buildPackage({ cwd, entryPoints: ["src/index.ts"] });
  const code = (await output(cwd))["index.js"];

  assert.match(code, /from "runtime"/);
  assert.match(code, /from "peer"/);
  assert.doesNotMatch(code, /from "inlined"/);
  assert.match(code, /inlined marker/);
  assert.doesNotMatch(code, /(?:runtime|peer) marker/);
});

test("copy puts a file into outdir and a missing source rejects", async (t) => {
  const cwd = await fixture(t, { "src/index.ts": "export const one = 1;\n", "src/admin/style.css": ".a { color: red; }\n" });
  await buildPackage({ cwd, entryPoints: ["src/index.ts"], copy: { "src/admin/style.css": "admin/style.css" } });

  assert.equal((await output(cwd))["admin/style.css"], ".a { color: red; }\n");
  await assert.rejects(
    buildPackage({ cwd, entryPoints: ["src/index.ts"], copy: { "src/missing.css": "missing.css" } }),
    { code: "ENOENT" },
  );
});

test("an extra build writes its own outfile", async (t) => {
  const cwd = await fixture(t, {
    "src/index.ts": 'export const where: string = "server";\n',
    "src/index.browser.ts": 'export const where: string = "browser";\n',
  });
  await buildPackage({
    cwd,
    entryPoints: ["src/index.ts"],
    extraBuilds: [{ entryPoints: ["src/index.browser.ts"], outfile: "dist/index.browser.js", platform: "browser" }],
  });
  const files = await output(cwd);

  assert.deepEqual(scripts(files), ["index.browser.js", "index.js"]);
  assert.match(files["index.browser.js"], /^\/\/ fixture v1\.2\.3\n[^]*"browser"[^]*export \{/);
});

test("only ESM is written and files of an earlier build are gone", async (t) => {
  const cwd = await fixture(t, { ...shared, "out/old.cjs": "", "out/old.d.ts": "" });
  await buildPackage({ cwd, entryPoints: sharedEntries, outdir: "out" });
  const files = await output(cwd, "out");

  assert.deepEqual(Object.keys(files).filter((file) => /\.[cm]js(?:\.map)?$|old/.test(file)), []);
  for (const file of scripts(files)) assert.match(files[file], /^export \{/m, file);
});

test("declarations and copied files go to outdir, not to the outDir of tsconfig.json", async (t) => {
  const cwd = await fixture(t, { ...shared, "src/style.css": ".a {}\n" });

  for (const outdir of ["out", path.join(cwd, "absolute")]) {
    await buildPackage({ cwd, entryPoints: sharedEntries, outdir, copy: { "src/style.css": "style.css" } });
    const files = Object.keys(await output(cwd, path.basename(outdir)));

    for (const file of ["a.js", "a.d.ts", "b/index.d.ts", "style.css"]) assert.ok(files.includes(file), `${outdir}: ${file}`);
  }

  await assert.rejects(readdir(path.join(cwd, "dist")), { code: "ENOENT" });
});

test("esbuild options of the package replace the defaults", async (t) => {
  const cwd = await fixture(t, shared);
  await buildPackage({ cwd, entryPoints: sharedEntries, esbuild: { sourcemap: false, splitting: false } });
  const files = await output(cwd);

  assert.equal(holding(files, "shared marker").length, 2);
  assert.deepEqual(Object.keys(files).filter((file) => file.endsWith(".js.map")), []);
});
