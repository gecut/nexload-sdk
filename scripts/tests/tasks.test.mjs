import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

import { parse } from "yaml";

import { apiPackages } from "../../apps/docs/scripts/api-packages.mjs";

const root = fileURLToPath(new URL("../../", import.meta.url));
const readJson = (file) => JSON.parse(readFileSync(path.join(root, file), "utf8"));
const { tasks } = readJson("turbo.json");
const workflows = Object.fromEntries(["test", "docs"].map((name) => [name, parse(readFileSync(path.join(root, `.github/workflows/${name}.yml`), "utf8"))]));

function listFiles(dir) {
  return readdirSync(path.join(root, dir), { withFileTypes: true })
    .filter(({ name }) => !["node_modules", "dist", ".next", ".turbo"].includes(name))
    .flatMap((entry) => {
      const file = path.posix.join(dir, entry.name);

      return entry.isDirectory() ? listFiles(file) : [file];
    });
}

const files = [...listFiles("packages"), ...listFiles("tools"), ...listFiles("apps/next-fixture")];

/** The manifests of the workspace packages in `packages` and `tools` and of the fixture app, without test fixtures. */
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

/** The Postgres URLs that the test files of the packages read. */
function readPostgresUrls() {
  const suites = files.filter((file) => /\/tests?\/.*\.[cm]?[jt]s$/u.test(file));

  return [...new Set(suites.flatMap((file) => readFileSync(path.join(root, file), "utf8").match(/\b[A-Z][A-Z_]*_POSTGRES_URL\b/gu) ?? []))];
}

const isTurboRun = ({ run = "" }) => /\bturbo run\b/u.test(run);

/** The task names and the filters of each `turbo run` step of a job. */
function turboRuns({ steps = [] }) {
  return steps.filter(isTurboRun).map(({ run }) => {
    const words = run.slice(run.indexOf("turbo run") + "turbo run".length).trim().split(/\s+/u);

    return { filters: words.filter((word) => word.startsWith("--filter")), scripts: words.filter((word) => !word.startsWith("-")) };
  });
}

/** The rows of a matrix, without the ones that a plain `exclude` entry takes out. An entry with an expression depends on the event. */
function matrixRows({ exclude = [], ...axes }) {
  const rows = Object.entries(axes).reduce((all, [name, values]) => all.flatMap((row) => values.map((value) => ({ ...row, [name]: value }))), [{}]);
  const plain = exclude.filter((entry) => !JSON.stringify(entry).includes("${{"));

  return rows.filter((row) => !plain.some((entry) => Object.entries(entry).every(([name, value]) => row[name] === value)));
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
  const urls = readPostgresUrls();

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

test("the fixture app runs again after a change of a skill file that it reads", () => {
  // A README of a package is part of the hash through the build of that package. A skill belongs to no package.
  const suites = files.filter((file) => file.startsWith("apps/next-fixture/test/"));
  const skills = new Set(suites.flatMap((file) => readFileSync(path.join(root, file), "utf8").match(/\bskills\/[\w./-]+\.md\b/gu) ?? []));
  const inputs = Object.keys(planTask("test:app", "next-fixture").inputs);

  assert.ok(skills.size > 0);
  assert.ok(inputs.includes("test/app.test.mjs"));
  assert.deepEqual([...skills].filter((file) => !inputs.includes(`../../${file}`)), []);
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

test("CI runs every test script through turbo", () => {
  const runs = Object.values(workflows.test.jobs).flatMap(turboRuns);
  const run = new Set(runs.flatMap(({ scripts }) => scripts));

  assert.deepEqual([...new Set(testScripts.map(({ script }) => script))].filter((script) => !run.has(script)), []);
  // A suite waits for the build of every app that no filter takes out, and the docs have a workflow of their own.
  // Any other filter could leave a package out.
  assert.deepEqual(runs.filter(({ filters }) => !["--filter='!docs'", "--filter='!./apps/*'"].includes(filters.join(" "))), []);
});

test("CI gives every suite that reads a Postgres URL a database", () => {
  const { env, services } = workflows.test.jobs.integration;
  const { env: account, image } = services.postgres;

  assert.match(image, /^postgres:\d+$/u);

  // Some suites skip without their URL, so a missing one would go unseen.
  for (const url of readPostgresUrls()) {
    assert.equal(env[url], `postgres://${account.POSTGRES_USER}:${account.POSTGRES_PASSWORD}@127.0.0.1:5432/${account.POSTGRES_DB}`, url);
  }
});

test("payment and sms run the same integration files on both databases", () => {
  for (const name of ["@nexload-sdk/payment", "@nexload-sdk/sms"]) {
    const { scripts } = manifests.find((manifest) => manifest.name === name);
    const filesOf = (script) => scripts[script]?.split(" ").filter((word) => word.endsWith(".mjs"));

    assert.ok(filesOf("test:integration").length > 0, name);
    assert.deepEqual(filesOf("test:postgres"), filesOf("test:integration"), name);
    assert.match(scripts["test:postgres"], /^NEXLOAD_TEST_DB=postgres /u, name);
  }
});

test("CI covers both Node versions, the lowest Payload peer and the latest Payload", () => {
  const { integration, unit } = workflows.test.jobs;
  const [, floor] = /^>=(\S+)/u.exec(manifests.find(({ name }) => name === "@nexload-sdk/payment").peerDependencies.payload);

  assert.deepEqual(unit.strategy.matrix.node, [22, 24]);
  assert.deepEqual(matrixRows(integration.strategy.matrix), [
    { node: 22, payload: "locked" },
    { node: 22, payload: floor },
    { node: 24, payload: "locked" },
    { node: 24, payload: "latest" },
  ]);

  // The latest Payload can break at any time, so it never fails a pull request.
  const conditions = integration.strategy.matrix.exclude.filter(({ payload }) => String(payload).includes("${{"));

  assert.deepEqual(conditions, [{ payload: "${{ (github.event_name == 'schedule' || github.event_name == 'workflow_dispatch') && 'none' || 'latest' }}" }]);
  assert.ok("workflow_dispatch" in workflows.test.on);
  assert.equal(workflows.test.on.schedule.length, 1);
});

test("every CI job has a time limit", () => {
  const jobs = Object.entries(workflows).flatMap(([workflow, { jobs: all }]) => Object.entries(all).map(([name, job]) => ({ id: `${workflow} ${name}`, limit: job["timeout-minutes"] })));

  assert.deepEqual(jobs.filter(({ limit }) => !(limit > 0)).map(({ id }) => id), []);
});

test("every CI job that runs turbo restores its cache first", () => {
  const jobs = Object.entries(workflows).flatMap(([workflow, { jobs: all }]) => Object.entries(all).map(([name, job]) => ({ id: `${workflow} ${name}`, job, name })))
    .filter(({ job }) => job.steps.some(isTurboRun));

  assert.deepEqual(jobs.map(({ id }) => id), ["test unit", "test integration", "test consumer", "docs validate"]);

  for (const { id, job, name } of jobs) {
    const position = job.steps.findIndex(({ uses, with: inputs }) => uses?.startsWith("actions/cache@") && inputs.path === ".turbo/cache");

    assert.ok(position >= 0 && position < job.steps.findIndex(isTurboRun), id);

    const { key, "restore-keys": prefix } = job.steps[position].with;
    const setup = job.steps.findIndex(({ uses }) => uses?.startsWith("actions/setup-node@"));

    // Turbo does not hash the version of Node, so the key holds the installed one: a new release of a major runs all
    // tests again. Of jobs that share a key, only the first one saves its results.
    assert.ok(setup >= 0 && setup < position, `${id}: Node before the cache`);
    assert.ok(prefix.includes(`-node\${{ steps.${job.steps[setup].id}.outputs.node-version }}-`), `${id}: Node in ${prefix}`);
    assert.ok(prefix.includes(`-${name}-`), `${id}: job in ${prefix}`);
    for (const axis of Object.keys(job.strategy?.matrix ?? {}).filter((word) => !["exclude", "node"].includes(word))) assert.ok(prefix.includes(`\${{ matrix.${axis} }}`), `${id}: ${axis} in ${prefix}`);
    assert.equal(key, `${prefix.trim()}\${{ github.sha }}`, id);
  }
});
