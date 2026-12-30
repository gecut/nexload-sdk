import { execFile } from "node:child_process";
import { copyFile, mkdir, readdir, readFile, rm } from "node:fs/promises";
import { createRequire } from "node:module";
import path from "node:path";
import { promisify } from "node:util";

import * as esbuild from "esbuild";

const run = promisify(execFile);

/** What every output of the package in `cwd` has in common. */
async function readPackage(cwd) {
  const manifest = JSON.parse(await readFile(path.join(cwd, "package.json"), "utf8"));

  return {
    // No build time here: two builds of one source must be byte-identical.
    banner: { js: `// ${manifest.name} v${manifest.version}` },
    external: Object.keys({ ...manifest.dependencies, ...manifest.peerDependencies }),
  };
}

/** Writes the declarations into `outdir` with the compiler that the package itself resolves. */
async function writeDeclarations(cwd, outdir) {
  const compiler = createRequire(path.join(cwd, "package.json")).resolve("typescript/bin/tsc");

  try {
    await run(process.execPath, [compiler, "--project", "tsconfig.json", "--outDir", outdir, "--pretty", "false"], {
      cwd,
      maxBuffer: 64 * 1024 * 1024,
    });
  } catch (error) {
    // The compiler writes its diagnostics to stdout and leaves stderr empty.
    throw new Error(`TypeScript declarations failed in ${cwd}\n${error.stdout ?? ""}${error.stderr ?? ""}`, { cause: error });
  }
}

/** Every module name that a declaration file imports, exports from, names in an `import()` type or augments. */
function moduleNames(ts, file, text) {
  const names = [];
  const visit = (node) => {
    // `ts.preProcessFile` would be shorter, but it leaves out `export * as name from "./x"`.
    const name = ts.isImportDeclaration(node) || ts.isExportDeclaration(node) ? node.moduleSpecifier
      : ts.isExternalModuleReference(node) ? node.expression
        : ts.isImportTypeNode(node) ? node.argument.literal
          : ts.isModuleDeclaration(node) ? node.name
            : undefined;

    if (name && ts.isStringLiteral(name)) names.push(name.text);
    ts.forEachChild(node, visit);
  };
  visit(ts.createSourceFile(file, text, ts.ScriptTarget.Latest));

  return names;
}

/**
 * Rejects when a declaration imports a relative path without an extension. A bundler finds such a file, but under
 * NodeNext every type behind it is lost, and a consumer with `skipLibCheck` sees no error.
 */
async function checkDeclarations(cwd, outdir) {
  const ts = createRequire(path.join(cwd, "package.json"))("typescript");
  const files = await readdir(path.resolve(cwd, outdir), { recursive: true });
  const problems = [];

  for (const file of files.filter((name) => name.endsWith(".d.ts")).sort()) {
    const text = await readFile(path.resolve(cwd, outdir, file), "utf8");
    for (const name of moduleNames(ts, file, text)) {
      if (/^\.\.?(?:\/|$)/.test(name) && !/\.(?:[cm]?js|json|css)$/.test(name)) {
        problems.push(`${path.posix.join(outdir, file)}: "${name}" has no file extension`);
      }
    }
  }

  if (problems.length > 0) throw new Error(`Declarations do not resolve under NodeNext in ${cwd}\n${problems.join("\n")}`);
}

/**
 * Builds a package into `outdir`: ESM entries, shared chunks below `internal/`, copied files and declarations.
 *
 * @param {{
 *   entryPoints: string[];
 *   cwd?: string;                          // default process.cwd()
 *   outdir?: string;                       // default "dist"; removed before the build
 *   esbuild?: import("esbuild").BuildOptions; // replaces the defaults of the main build
 *   extraBuilds?: import("esbuild").BuildOptions[]; // run after the main build, for example a browser entry
 *   copy?: Record<string, string>;         // source path -> path inside outdir
 * }} options
 * @returns {Promise<void>} rejects when bundling, copying or declarations fail
 */
export async function buildPackage({ entryPoints, cwd = process.cwd(), outdir = "dist", esbuild: overrides, extraBuilds = [], copy = {} }) {
  const { banner, external } = await readPackage(cwd);
  // An extra build names its own entry, output, platform and externals.
  const shared = { absWorkingDir: cwd, banner, bundle: true, format: "esm", sourcemap: true, target: "es2022" };

  await rm(path.resolve(cwd, outdir), { recursive: true, force: true });
  await esbuild.build({
    ...shared,
    chunkNames: "internal/[name]-[hash]",
    entryPoints,
    external,
    outbase: "src",
    outdir,
    platform: "node",
    splitting: true,
    ...overrides,
  });
  for (const options of extraBuilds) await esbuild.build({ ...shared, ...options });

  for (const [source, target] of Object.entries(copy)) {
    const file = path.resolve(cwd, outdir, target);
    await mkdir(path.dirname(file), { recursive: true });
    await copyFile(path.join(cwd, source), file);
  }

  await writeDeclarations(cwd, outdir);
  await checkDeclarations(cwd, outdir);
}
