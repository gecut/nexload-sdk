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

/** What turbo plans to run, without running it. */
function planTask(task, name) {
  const args = ["exec", "turbo", "run", task, `--filter=${name}`, "--dry=json"];
  const plan = JSON.parse(execFileSync("pnpm", args, { cwd: root, encoding: "utf8", maxBuffer: 64 * 1024 * 1024, stdio: ["ignore", "pipe", "ignore"] }));
  const planned = plan.tasks.find(({ taskId }) => taskId === `${name}#${task}`);

  assert.ok(planned, `turbo does not know ${name}#${task}`);

  return planned;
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

test("the release script versions, then builds and tests, then publishes", () => {
  const { cublish } = readJson("package.json").scripts;
  const steps = ["changeset version", "pnpm build", "pnpm test", "changeset publish"].map((step) => cublish.indexOf(step));

  assert.ok(steps.every((position) => position >= 0), cublish);
  assert.deepEqual(steps, steps.toSorted((a, b) => a - b), cublish);
});
