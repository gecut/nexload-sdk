import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readdirSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";
import { after, describe, test } from "node:test";
import { fileURLToPath } from "node:url";

const packageRoot = fileURLToPath(new URL("../", import.meta.url));
const cache = path.join(packageRoot, "node_modules/.cache");
const { resolve } = createRequire(import.meta.url);

// Each compiler runs by its path: `tsc` on the PATH is only one of the two.
const compilers = [
  { version: "5.9.3", tsc: resolve("typescript-5/bin/tsc") },
  { version: "6.0.3", tsc: resolve("typescript/bin/tsc") },
];
const presets = ["base", "node", "react", "next", "vite"];
const directories = [];

/** A project that installed the presets as a link, the way pnpm does. */
function createProject({ config, files }) {
  mkdirSync(cache, { recursive: true });
  const directory = mkdtempSync(path.join(cache, "preset-"));
  directories.push(directory);

  mkdirSync(path.join(directory, "node_modules/@nexload-sdk"), { recursive: true });
  symlinkSync(packageRoot, path.join(directory, "node_modules/@nexload-sdk/typescript-config"), "dir");
  for (const [name, text] of Object.entries({ "tsconfig.json": JSON.stringify(config), ...files })) {
    mkdirSync(path.dirname(path.join(directory, name)), { recursive: true });
    writeFileSync(path.join(directory, name), text);
  }

  return directory;
}

function compile(tsc, directory, ...args) {
  const { status, stdout, stderr } = spawnSync(process.execPath, [tsc, "--project", "tsconfig.json", "--pretty", "false", ...args], {
    cwd: directory,
    encoding: "utf8",
  });
  return { status, output: stdout + stderr };
}

const preset = (name) => `@nexload-sdk/typescript-config/${name}.json`;
const answer = "export const answer: number = 42;\n";
const nodeUser = `import { readFileSync } from "node:fs";
export const home: string | undefined = process.env.HOME;
export const read = (file: string): string => readFileSync(file, "utf8");
`;

after(() => {
  for (const directory of directories) rmSync(directory, { recursive: true, force: true });
});

for (const { version, tsc } of compilers) {
  describe(`TypeScript ${version}`, () => {
    test("is the installed compiler", () => {
      const { stdout } = spawnSync(process.execPath, [tsc, "--version"], { encoding: "utf8" });
      assert.equal(stdout.trim(), `Version ${version}`);
    });

    for (const name of ["node", "react", "next", "vite"]) {
      test(`${name}: a project that only extends the preset compiles its own src`, () => {
        const directory = createProject({ config: { extends: preset(name) }, files: { "src/index.ts": answer } });

        const { status, output } = compile(tsc, directory, "--listFilesOnly");
        assert.equal(status, 0, output);
        assert.match(output, new RegExp(`^${directory}/src/index\\.ts$`, "m"));
      });
    }

    // The presets include only src, so their `exclude` matters once a project sets a wider include. The project also
    // sets its own outDir, because without an `exclude` TypeScript skips the outDir by itself. next is not here: it
    // has no dist, and TypeScript leaves node_modules out of a `**` include by itself.
    for (const name of ["node", "react", "vite"]) {
      test(`${name}: a project with its own wide include still skips its dist`, () => {
        const directory = createProject({
          config: { extends: preset(name), include: ["**/*.ts"], compilerOptions: { rootDir: ".", outDir: "build", noEmit: true } },
          files: { "src/index.ts": answer, "test/index.test.ts": answer, "dist/old.ts": 'export const wrong: number = "text";\n' },
        });

        const { status, output } = compile(tsc, directory, "--listFiles");
        assert.equal(status, 0, output);
        const own = output.split("\n").filter((file) => file.startsWith(`${directory}/`)).map((file) => path.relative(directory, file));
        assert.deepEqual(own.toSorted(), ["src/index.ts", "test/index.test.ts"]);
      });
    }

    for (const name of ["node", "react"]) {
      test(`${name}: emits into the dist of the project, without a src folder in it`, () => {
        const directory = createProject({
          config: { extends: preset(name) },
          files: { "src/index.ts": answer, "src/nested/more.ts": answer },
        });

        const { status, output } = compile(tsc, directory);
        assert.equal(status, 0, output);
        assert.ok(existsSync(path.join(directory, "dist/index.d.ts")), `dist holds ${readdirSync(directory)}`);
        assert.ok(existsSync(path.join(directory, "dist/nested/more.d.ts")));
        assert.equal(existsSync(path.join(directory, "dist/src")), false);
        assert.deepEqual(readdirSync(path.join(directory, "src")), ["index.ts", "nested"], "nothing is written into src");
      });
    }

    for (const name of presets) {
      test(`${name}: own include plus types ["node"] compiles process and node:fs`, () => {
        const directory = createProject({
          config: { extends: preset(name), include: ["src"], compilerOptions: { types: ["node"], noEmit: true } },
          files: { "src/index.ts": nodeUser },
        });

        const { status, output } = compile(tsc, directory);
        assert.equal(status, 0, output);
      });
    }

    for (const name of ["node", "react"]) {
      test(`${name}: rootDir "." accepts a test file outside src`, () => {
        const directory = createProject({
          config: { extends: preset(name), include: ["src", "test"], compilerOptions: { rootDir: ".", noEmit: true } },
          files: { "src/index.ts": answer, "test/index.test.ts": 'import { answer } from "../src/index";\nexport const same: number = answer;\n' },
        });

        const { status, output } = compile(tsc, directory);
        assert.equal(status, 0, output);
      });
    }

    test("next: includes the types that a build and the dev server write", () => {
      const generated = [".next/types/validator.ts", ".next/dev/types/validator.ts"];
      const directory = createProject({
        config: { extends: preset("next") },
        files: { "src/index.ts": answer, ...Object.fromEntries(generated.map((file) => [file, answer])) },
      });

      const { status, output } = compile(tsc, directory, "--listFilesOnly");
      assert.equal(status, 0, output);
      for (const file of generated) assert.ok(output.split("\n").includes(`${directory}/${file}`), `${file} in ${output}`);
    });
  });
}
