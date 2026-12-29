import { execFile } from "node:child_process";
import { copyFile, mkdir, readFile, rm } from "node:fs/promises";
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

/** Writes the declarations with the compiler that the package itself resolves. */
async function writeDeclarations(cwd) {
  const compiler = createRequire(path.join(cwd, "package.json")).resolve("typescript/bin/tsc");

  try {
    await run(process.execPath, [compiler, "--project", "tsconfig.json", "--pretty", "false"], {
      cwd,
      maxBuffer: 64 * 1024 * 1024,
    });
  } catch (error) {
    // The compiler writes its diagnostics to stdout and leaves stderr empty.
    throw new Error(`TypeScript declarations failed in ${cwd}\n${error.stdout ?? ""}${error.stderr ?? ""}`, { cause: error });
  }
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

  await rm(path.join(cwd, outdir), { recursive: true, force: true });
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
    const file = path.join(cwd, outdir, target);
    await mkdir(path.dirname(file), { recursive: true });
    await copyFile(path.join(cwd, source), file);
  }

  await writeDeclarations(cwd);
}

/** Builds a package that still ships CommonJS next to ESM. New packages use `buildPackage`. */
export function createBundler(entryFile = "src/index.ts", outDir = "dist", baseDir = process.cwd(), esbuildOptions = {}) {
  async function build() {
    const { banner, external } = await readPackage(baseDir);
    const options = {
      entryPoints: [entryFile].flat(),
      outdir: outDir,
      bundle: true,
      platform: "node",
      sourcemap: true,
      external,
      banner,
      ...esbuildOptions,
    };

    await rm(outDir, { recursive: true, force: true });
    await esbuild.build({ ...options, format: "esm", outExtension: { ".js": ".mjs" }, target: "esnext" });
    await esbuild.build({ ...options, format: "cjs", outExtension: { ".js": ".cjs" }, target: "node16" });
    await writeDeclarations(baseDir);
  }

  return () => {
    build().catch((error) => {
      console.error(error);
      process.exit(1);
    });
  };
}
