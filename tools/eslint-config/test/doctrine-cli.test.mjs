import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const BINARIES = [
  join(root, "dist/doctrine/doctrine.bundle.mjs"),
  join(root, "dist/doctrine/cli.js"),
];

function run(bin, args, cwd = root) {
  const result = spawnSync(process.execPath, [bin, ...args], {
    cwd,
    encoding: "utf8",
    env: {
      ...process.env,
      GIT_CONFIG_GLOBAL: "/dev/null",
      GIT_CONFIG_NOSYSTEM: "1",
    },
    timeout: 120_000,
  });

  return {
    status: result.status,
    stderr: result.stderr ?? "",
    stdout: result.stdout ?? "",
  };
}

function git(cwd, ...args) {
  const result = spawnSync("git", args, {
    cwd,
    encoding: "utf8",
    env: {
      ...process.env,
      GIT_AUTHOR_EMAIL: "t@example.com",
      GIT_AUTHOR_NAME: "t",
      GIT_COMMITTER_EMAIL: "t@example.com",
      GIT_COMMITTER_NAME: "t",
      GIT_CONFIG_GLOBAL: "/dev/null",
      GIT_CONFIG_NOSYSTEM: "1",
    },
  });

  assert.equal(result.status, 0, result.stderr);

  return result.stdout;
}

for (const bin of BINARIES) {
  const label = bin.endsWith(".mjs") ? "bundle" : "cli.js";

  test(`${label}: names reports ST-06 and exits 1`, () => {
    const result = run(bin, ["names", "src/modules/products/product-card.tsx"]);

    assert.equal(result.status, 1);
    assert.match(result.stdout, /\[ST-06\]/);
  });

  test(`${label}: names exits 0 when clean`, () => {
    const result = run(bin, ["names", "src/modules/products/card.comp.tsx"]);

    assert.equal(result.status, 0);
    assert.equal(result.stdout, "");
  });

  test(`${label}: suggest prints file and symbol`, () => {
    const result = run(bin, [
      "suggest",
      "src/modules/products/product-card.tsx",
      "--kind",
      "comp",
    ]);

    assert.equal(result.status, 0);
    assert.match(result.stdout, /^file: src\/modules\/products\/card\.comp\.tsx$/m);
    assert.match(result.stdout, /^symbol: ProductCard$/m);
  });

  test(`${label}: suggest fixes collection, constants and endpoint names`, () => {
    const cases = [
      ["src/modules/users/Users.ts", "collection", "src/modules/users/user.collection.ts", "Users"],
      ["src/modules/shop/constants.ts", "constants", "src/modules/shop/shop.constants.ts", "shopConstants"],
      ["src/modules/seo/endpoints.ts", "endpoint", "src/modules/seo/seo.endpoint.ts", "seoEndpoint"],
      ["src/shared/lib/slug.ts", "util", "src/shared/lib/slug.util.ts", "<verb>Slug"],
    ];

    for (const [path, kind, file, symbol] of cases) {
      const result = run(bin, ["suggest", path, "--kind", kind]);

      assert.equal(result.status, 0, result.stderr);
      assert.equal(result.stdout, `file: ${file}\nsymbol: ${symbol}\n`);
    }
  });

  test(`${label}: suggest exits 2 for a banned stem`, () => {
    const result = run(bin, [
      "suggest",
      "src/modules/orders/utils.ts",
      "--kind",
      "util",
    ]);

    assert.equal(result.status, 2);
    assert.equal(result.stdout, "");
    assert.match(result.stderr, /split the file by responsibility/);
  });

  test(`${label}: suggest rejects unknown role`, () => {
    const result = run(bin, ["suggest", "x", "--kind", "component"]);

    assert.equal(result.status, 2);
  });

  test(`${label}: no or unknown command exits 2 with usage`, () => {
    assert.equal(run(bin, []).status, 2);

    const unknown = run(bin, ["bogus"]);

    assert.equal(unknown.status, 2);
    assert.match(unknown.stderr, /usage/i);
  });

  test(`${label}: verify outside git exits 2`, () => {
    const dir = mkdtempSync(join(tmpdir(), "doctrine-nogit-"));

    try {
      const result = run(bin, ["verify"], dir);

      assert.equal(result.status, 2);
      assert.match(result.stderr, /not a git repository/);
    } finally {
      rmSync(dir, { force: true, recursive: true });
    }
  });

  test(`${label}: verify in empty fresh repo reports no changed files`, () => {
    const dir = mkdtempSync(join(tmpdir(), "doctrine-empty-"));

    try {
      git(dir, "init", "-q");

      const result = run(bin, ["verify"], dir);

      assert.equal(result.status, 0);
      assert.match(result.stdout, /no changed files/);
    } finally {
      rmSync(dir, { force: true, recursive: true });
    }
  });

  test(`${label}: verify flags untracked misnamed file`, () => {
    const dir = mkdtempSync(join(tmpdir(), "doctrine-dirty-"));

    try {
      git(dir, "init", "-q");
      mkdirSync(join(dir, "src/modules/products"), { recursive: true });
      writeFileSync(
        join(dir, "src/modules/products/ProductCard.tsx"),
        "export const x = 1;\n",
      );

      const result = run(bin, ["verify"], dir);

      assert.equal(result.status, 1);
      assert.match(result.stdout, /\[ST-06\]/);
      assert.match(result.stdout, /eslint: not run \(not installed\)/);
      assert.match(result.stdout, /enola: /);
      assert.match(result.stdout, /verify: \d+ violation\(s\); not run: /);
    } finally {
      rmSync(dir, { force: true, recursive: true });
    }
  });

  test(`${label}: verify with unknown --base exits 2`, () => {
    const dir = mkdtempSync(join(tmpdir(), "doctrine-badbase-"));

    try {
      git(dir, "init", "-q");
      writeFileSync(join(dir, "a.txt"), "a\n");
      git(dir, "add", "a.txt");
      git(dir, "commit", "-q", "-m", "first");

      const result = run(bin, ["verify", "--base", "nosuchref"], dir);

      assert.equal(result.status, 2);
      assert.match(result.stderr, /nosuchref/);
      assert.doesNotMatch(result.stdout, /no changed files/);
    } finally {
      rmSync(dir, { force: true, recursive: true });
    }
  });

  test(`${label}: verify --base reports file committed after base`, () => {
    const dir = mkdtempSync(join(tmpdir(), "doctrine-base-"));

    try {
      git(dir, "init", "-q");
      writeFileSync(join(dir, "a.txt"), "a\n");
      git(dir, "add", "a.txt");
      git(dir, "commit", "-q", "-m", "first");

      const first = git(dir, "rev-parse", "HEAD").trim();

      mkdirSync(join(dir, "src/modules/products"), { recursive: true });
      writeFileSync(
        join(dir, "src/modules/products/ProductCard.tsx"),
        "export const x = 1;\n",
      );
      git(dir, "add", ".");
      git(dir, "commit", "-q", "-m", "second");

      const result = run(bin, ["verify", "--base", first], dir);

      assert.equal(result.status, 1);
      assert.match(result.stdout, /\[ST-06\]/);
    } finally {
      rmSync(dir, { force: true, recursive: true });
    }
  });
}
