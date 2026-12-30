import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

import { apiPackages } from "../../apps/docs/scripts/api-packages.mjs";

const root = fileURLToPath(new URL("../../", import.meta.url));
const readJson = (file) => JSON.parse(readFileSync(path.join(root, file), "utf8"));
const { tasks } = readJson("turbo.json");

function listFiles(dir) {
  return readdirSync(path.join(root, dir), { withFileTypes: true })
    .filter(({ name }) => !["node_modules", "dist", ".next", ".turbo"].includes(name))
    .flatMap((entry) => {
      const file = path.posix.join(dir, entry.name);

      return entry.isDirectory() ? listFiles(file) : [file];
    });
}

const files = [...listFiles("packages"), ...listFiles("tools")];

/** The manifests of the workspace packages in `packages` and `tools`, without test fixtures. */
const manifests = files
  .filter((file) => path.basename(file) === "package.json" && !/\/(?:tests?|skills)\//u.test(file))
  .map((file) => ({ ...readJson(file), file }));

const testScripts = manifests.flatMap(({ name, scripts = {} }) => Object.entries(scripts)
  .filter(([script]) => /^test(?::|$)/u.test(script))
  .map(([script, command]) => ({ command, name, script })));

/** What turbo plans to run for one package, without running it. */
function planTasks(scripts, name) {
  const args = ["exec", "turbo", "run", ...scripts, `--filter=${name}`, "--dry=json"];

  return JSON.parse(execFileSync("pnpm", args, { cwd: root, encoding: "utf8", maxBuffer: 64 * 1024 * 1024, stdio: ["ignore", "pipe", "ignore"] })).tasks;
}

function planTask(task, name) {
  const planned = planTasks([task], name).find(({ taskId }) => taskId === `${name}#${task}`);

  assert.ok(planned, `turbo does not know ${name}#${task}`);

  return planned;
}

/** The text that follows each `buildConfig({` with a database: a config that a test boots. */
function bootedConfigs(source) {
  return source.split(/\bbuildConfig\(\{/u).slice(1).filter((config) => /\bdb\s*[:,}]/u.test(config));
}

/** The scripts of a package whose files run `pnpm pack`. */
function packingScripts({ file: manifest, scripts = {} }) {
  const own = files.filter((file) => file.startsWith(`${path.posix.dirname(manifest)}/`));
  const reads = (word) => own.filter((file) => path.posix.matchesGlob(file, path.posix.join(path.posix.dirname(manifest), word)));

  return Object.entries(scripts)
    .filter(([, command]) => command.split(" ").filter((word) => /\.[cm]?js$/u.test(word)).flatMap(reads)
      .some((file) => /"pack"/u.test(readFileSync(path.join(root, file), "utf8"))))
    .map(([script]) => script);
}

test("no test script builds", () => {
  assert.ok(testScripts.length > 0);

  const builds = testScripts.filter(({ command }) => /\bbuild\b/u.test(command)).map(({ name, script }) => `${name} ${script}`);

  assert.deepEqual(builds, []);
});

test("every test script has a turbo task that depends on build", () => {
  const missing = [...new Set(testScripts.map(({ script }) => script))].filter((script) => {
    const dependsOn = tasks[script]?.dependsOn ?? [];

    return !dependsOn.includes("build") || !dependsOn.includes("^build");
  });

  assert.deepEqual(missing, []);
});

test("every Postgres URL that a suite reads reaches it through turbo", () => {
  const suites = files.filter((file) => /\/tests?\/.*\.[cm]?[jt]s$/u.test(file));
  const urls = [...new Set(suites.flatMap((file) => readFileSync(path.join(root, file), "utf8").match(/\b[A-Z][A-Z_]*_POSTGRES_URL\b/gu) ?? []))];

  assert.ok(urls.length > 0);

  for (const task of ["test:integration", "test:postgres"]) {
    // `env` also puts the value into the hash, so a run with a database never replays a run without one.
    assert.deepEqual(urls.filter((url) => !tasks[task]?.env?.includes(url)), [], task);
  }
});

test("a suite that installs packages reaches the registry behind a proxy", () => {
  for (const task of ["test:integration", "test:consumer", "test:compat", "test:compat:latest"]) {
    for (const name of ["HTTPS_PROXY", "https_proxy", "NO_PROXY", "NODE_EXTRA_CA_CERTS"]) {
      assert.ok(tasks[task]?.passThroughEnv?.includes(name), `${task} ${name}`);
    }
  }

  // These check what the registry gives today, so an old result proves nothing.
  for (const task of ["test:consumer", "test:compat", "test:compat:latest"]) {
    assert.equal(tasks[task].cache, false, task);
  }
});

test("the tasks of one package that pack it run one after the other", () => {
  // `pnpm pack` first refills the skills folder of the package, so two at once read each other's half-filled folder.
  const packages = manifests.map((manifest) => ({ name: manifest.name, scripts: packingScripts(manifest) })).filter(({ scripts }) => scripts.length > 1);

  assert.ok(packages.length > 0);

  const together = packages.flatMap(({ name, scripts }) => {
    const plan = new Map(planTasks(scripts, name).map(({ dependencies, taskId }) => [taskId, dependencies]));
    const waitsFor = (from, to) => (plan.get(from) ?? []).some((id) => id === to || waitsFor(id, to));

    return scripts.flatMap((a, index) => scripts.slice(index + 1)
      .filter((b) => !waitsFor(`${name}#${a}`, `${name}#${b}`) && !waitsFor(`${name}#${b}`, `${name}#${a}`))
      .map((b) => `${name}: ${a} and ${b}`));
  });

  assert.deepEqual(together, []);
});

test("each consumer check names its versions, and no two check the same", () => {
  const checks = testScripts.filter(({ command }) => command.includes("consumer-smoke"));

  assert.ok(checks.length > 0);
  assert.deepEqual(checks.filter(({ command }) => !/consumer-smoke\.mjs \S/u.test(command)).map(({ name, script }) => `${name} ${script}`), []);

  const keys = checks.map(({ command, name }) => `${name} ${command}`);

  assert.deepEqual(keys.filter((key, index) => keys.indexOf(key) !== index), []);
});

test("the docs build reacts to the source of every documented package", () => {
  const { dependencies, inputs: hashed } = planTask("build", "docs");
  const inputs = Object.keys(hashed);

  assert.ok(inputs.includes("astro.config.mjs"));

  for (const { sourcePath } of apiPackages) {
    assert.ok(inputs.some((input) => input.startsWith(`../../${sourcePath}/src/`)), sourcePath);
    assert.ok(inputs.includes(`../../${sourcePath}/package.json`), sourcePath);
  }

  // Tests of some packages write packages into their module cache.
  assert.deepEqual(inputs.filter((input) => input.includes("node_modules")), []);

  // Some documented packages bundle an internal one, and the docs read its built types.
  const internal = manifests.filter(({ file, name }) => file.startsWith("packages/") && !apiPackages.some((entry) => entry.name === name));

  assert.ok(internal.length > 0);
  assert.deepEqual(internal.filter(({ name }) => !dependencies.includes(`${name}#build`)).map(({ name }) => name), []);
});

test("eslint-config lints only after its own build", () => {
  const { dependencies } = planTask("lint", "@nexload-sdk/eslint-config");

  assert.ok(dependencies.includes("@nexload-sdk/eslint-config#build"), dependencies.join(", "));
});

test("the release script versions, builds, tests and commits the generated docs, then publishes", () => {
  const { cublish } = readJson("package.json").scripts;
  // The docs carry the versions, so their build changes tracked files after `changeset version` has made its commit.
  // The commit comes before the publish step, which puts the release tags on the last commit.
  const steps = ["changeset version", "pnpm build", "pnpm test", "git add apps/docs/public apps/docs/src/generated", "git commit", "changeset publish", "git push"].map((step) => cublish.indexOf(step));

  assert.ok(steps.every((position) => position >= 0), cublish);
  assert.deepEqual(steps, steps.toSorted((a, b) => a - b), cublish);
});

test("a config with a database is found however it is written", () => {
  const booted = [
    "{ db }",
    "{ db, secret }",
    "{ secret, db }",
    '{ secret: "x", db: sqliteAdapter({}) }',
    '{\n  secret: "x",\n  db: sqliteAdapter({}),\n}',
    '{\n  secret: "x",\n  db\n}',
  ];

  assert.deepEqual(booted.filter((config) => bootedConfigs(`await buildConfig(${config});`).length !== 1), []);
  assert.deepEqual(bootedConfigs('await buildConfig({ secret: "x", collections: [] });'), []);
});

test("a test that boots Payload turns the type generator off", () => {
  // Without it, Payload starts `generate:types` in a child process on every boot. That process looks for a
  // payload.config file upwards from the `rootDir` of the package, and it never ends when that path is relative.
  const configs = files
    .filter((file) => /\/tests?\/.*\.m?js$/u.test(file))
    .flatMap((file) => bootedConfigs(readFileSync(path.join(root, file), "utf8")).map((config) => ({ config, file })));

  assert.ok(configs.length > 0);
  assert.deepEqual(configs.filter(({ config }) => !config.includes("autoGenerate: false")).map(({ file }) => file), []);
});
