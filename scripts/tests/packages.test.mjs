import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

import ts from "typescript";

const root = fileURLToPath(new URL("../../", import.meta.url));
// The bundler owns the esbuild version of the repository.
const esbuild = createRequire(path.join(root, "tools/bundler/package.json"))("esbuild");

// A consumer brings these, and they load only inside their framework.
const frameworks = ["payload", "@payloadcms/*", "next", "next/*", "react", "react/*", "react-dom", "react-dom/*"];

function readPackages(dir) {
  const manifestFile = path.join(dir, "package.json");

  if (existsSync(manifestFile)) {
    const manifest = JSON.parse(readFileSync(manifestFile, "utf8"));

    return manifest.private ? [] : [{ dir, manifest }];
  }

  return readdirSync(dir, { withFileTypes: true })
    .filter((entry) => entry.isDirectory() && entry.name !== "node_modules")
    .flatMap((entry) => readPackages(path.join(dir, entry.name)));
}

/** Every export that is code, with the names that its built file exports. */
async function readEntries({ dir, manifest }) {
  const targets = Object.entries(manifest.exports).filter(([, target]) => typeof target === "object");

  return Promise.all(targets.map(async ([subpath, target]) => {
    const { metafile } = await esbuild.build({ entryPoints: [path.join(dir, target.default)], absWorkingDir: dir, outdir: "out", metafile: true, write: false });
    const [{ exports: names }] = Object.values(metafile.outputs);

    assert.ok(names.length > 0, `${subpath} exports nothing`);

    return { specifier: path.posix.join(manifest.name, subpath), names };
  }));
}

/** The problems a strict NodeNext consumer sees in its own files and in the declarations of the package. */
function checkTypes({ dir }, entries) {
  const uses = ({ names }, index) => names.map((name) => `void m${index}[${JSON.stringify(name)}];`).join("\n");
  const consumers = new Map([
    [path.join(dir, "dist/consumer.mts"), entries.map((entry, index) => `import * as m${index} from "${entry.specifier}";\n${uses(entry, index)}\n`).join("")],
    [path.join(dir, "dist/consumer.cts"), entries.map((entry, index) => `import m${index} = require("${entry.specifier}");\n${uses(entry, index)}\n`).join("")],
  ]);
  const options = {
    jsx: ts.JsxEmit.ReactJSX,
    module: ts.ModuleKind.NodeNext,
    moduleResolution: ts.ModuleResolutionKind.NodeNext,
    noEmit: true,
    strict: true,
    target: ts.ScriptTarget.ES2022,
    typeRoots: [path.join(root, "packages/logger/node_modules/@types")],
    types: ["node"],
  };
  const host = ts.createCompilerHost(options);
  const { fileExists, readFile } = host;
  // The two consumers live in memory, inside the package, so that its own name resolves through its exports.
  host.fileExists = (file) => consumers.has(file) || fileExists(file);
  host.readFile = (file) => consumers.get(file) ?? readFile(file);

  const program = ts.createProgram([...consumers.keys()], options, host);
  const own = program.getSourceFiles().filter(({ fileName }) => fileName.startsWith(path.join(dir, "dist/")));
  const problems = [...program.getOptionsDiagnostics(), ...own.flatMap((file) => [...program.getSyntacticDiagnostics(file), ...program.getSemanticDiagnostics(file)])];

  return ts.formatDiagnostics(problems, { getCanonicalFileName: (file) => file, getCurrentDirectory: () => dir, getNewLine: () => "\n" });
}

/** Bundles a consumer file that stands in the package, with all it imports except the frameworks. */
function bundleConsumer(dir, contents) {
  return esbuild.build({
    stdin: { contents, resolveDir: dir },
    absWorkingDir: dir,
    bundle: true,
    external: frameworks,
    format: "esm",
    loader: { ".css": "empty" },
    logLevel: "silent",
    metafile: true,
    minify: true,
    platform: "node",
    write: false,
  });
}

/** True when the entry, with everything it imports, loads without a framework. A dynamic import runs later. */
async function runsAlone(dir, specifier) {
  const { metafile } = await bundleConsumer(dir, `export * from "${specifier}";`);
  const external = Object.values(metafile.inputs).flatMap(({ imports }) => imports.filter((item) => item.external && item.kind !== "dynamic-import").map((item) => item.path));

  return external.every((name) => !/^(?:payload|@payloadcms|next|react|react-dom)(?:\/|$)/.test(name));
}

const packages = readPackages(path.join(root, "packages"));

test("the repository publishes packages", () => {
  assert.ok(packages.length > 15, `found ${packages.length}`);
});

test("the published tools ship no declaration maps, because their sources are not in the package", () => {
  const built = readPackages(path.join(root, "tools")).map(({ dir }) => path.join(dir, "dist")).filter((dist) => existsSync(dist));

  assert.ok(built.length > 0);
  assert.deepEqual(built.flatMap((dist) => readdirSync(dist, { recursive: true }).filter((file) => file.endsWith(".d.ts.map"))), []);
});

for (const item of packages) {
  const { dir, manifest } = item;

  test(manifest.name, async (t) => {
    await t.test("ships ES modules only", () => {
      assert.equal(manifest.type, "module");
      for (const field of ["main", "module", "types"]) assert.equal(field in manifest, false, field);
      assert.equal(JSON.stringify(manifest.exports).includes('"require"'), false);

      const files = readdirSync(path.join(dir, "dist"), { recursive: true });
      assert.deepEqual(files.filter((file) => /\.(?:cjs|mjs|d\.ts\.map)$/.test(file)), []);
    });

    await t.test("every export has declarations first, one module and existing files", () => {
      for (const [subpath, target] of Object.entries(manifest.exports)) {
        const files = typeof target === "string" ? [target] : Object.values(target);

        for (const file of files) assert.ok(existsSync(path.join(dir, file)), `${subpath}: ${file}`);
        if (typeof target === "string") continue;

        const conditions = Object.keys(target);
        assert.equal(conditions[0], "types", subpath);
        assert.deepEqual(conditions.slice(-2), ["import", "default"], subpath);
        assert.equal(target.import, target.default, subpath);
        assert.equal(target.types, target.default.replace(/\.js$/, ".d.ts"), subpath);
      }
    });

    const entries = await readEntries(item);

    await t.test("its declarations resolve under NodeNext for import and for require()", () => {
      assert.equal(checkTypes(item, entries), "");
    });

    await t.test("require() gives the same names as import()", async () => {
      const alone = [];

      for (const { specifier } of entries) if (await runsAlone(dir, specifier)) alone.push(specifier);

      const script = `(async () => {
        for (const specifier of ${JSON.stringify(alone)}) {
          // Node adds __esModule for a module with a default export.
          const required = Object.keys(require(specifier)).filter((name) => name !== "__esModule");
          const imported = Object.keys(await import(specifier)).filter((name) => name !== "__esModule");
          require("node:assert/strict").deepEqual(required, imported, specifier);
        }
      })()`;
      execFileSync(process.execPath, ["--input-type=commonjs", "--eval", script], { cwd: dir, stdio: "pipe" });
    });

    await t.test("an unused import leaves no code in a bundle", async () => {
      assert.ok(manifest.sideEffects === false || JSON.stringify(manifest.sideEffects) === '["*.css"]', "sideEffects");

      const imports = entries.map(({ specifier, names }, index) => `import { ${names[0]} as unused${index} } from "${specifier}";`);
      const { outputFiles } = await bundleConsumer(dir, imports.join("\n"));
      assert.equal(outputFiles[0].text.trim(), "");
    });
  });
}
