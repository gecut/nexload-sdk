import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import {
  chmodSync,
  mkdirSync,
  mkdtempSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { test } from "node:test";
import { fileURLToPath, pathToFileURL } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const BINARIES = [
  join(root, "dist/doctrine/doctrine.bundle.mjs"),
  join(root, "dist/doctrine/cli.js"),
];

const ESLINT_JS = join(
  dirname(createRequire(import.meta.url).resolve("eslint/package.json")),
  "bin/eslint.js",
);
const DOCTRINE_INDEX = pathToFileURL(join(root, "dist/doctrine/index.js")).href;
// PATH without enola, so verify's enola step is "not run" and counts stay exact.
const NO_ENOLA_PATH = [dirname(process.execPath), "/usr/bin", "/bin"].join(":");

function run(bin, args, cwd = root, env = {}) {
  const result = spawnSync(process.execPath, [bin, ...args], {
    cwd,
    encoding: "utf8",
    env: {
      ...process.env,
      GIT_CONFIG_GLOBAL: "/dev/null",
      GIT_CONFIG_NOSYSTEM: "1",
      ...env,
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

/** Creates a git repo whose node_modules/.bin/eslint runs this repo's ESLint. */
function eslintRepo(prefix, config, files, shim) {
  const dir = mkdtempSync(join(tmpdir(), prefix));
  const binDir = join(dir, "node_modules/.bin");

  git(dir, "init", "-q");
  mkdirSync(binDir, { recursive: true });
  writeFileSync(join(dir, ".gitignore"), "node_modules/\n");
  writeFileSync(
    join(binDir, "eslint"),
    shim ?? `#!/bin/sh\nexec "${process.execPath}" "${ESLINT_JS}" "$@"\n`,
  );
  chmodSync(join(binDir, "eslint"), 0o755);
  writeFileSync(join(dir, "eslint.config.mjs"), config);

  for (const [path, text] of Object.entries(files)) {
    write(dir, path, text);
  }

  return dir;
}

const DOCTRINE_CONFIG = `import { doctrineConfig } from "${DOCTRINE_INDEX}";\nexport default doctrineConfig;\n`;
const DEBUGGER_CONFIG = 'export default [{ files: ["**/*.ts"], rules: { "no-debugger": "error" } }];\n';

function write(dir, path, text) {
  mkdirSync(join(dir, dirname(path)), { recursive: true });
  writeFileSync(join(dir, path), text);
}

/** Commits the whole tree and returns the new commit. */
function commitAll(dir, message) {
  git(dir, "add", ".");
  git(dir, "commit", "-q", "-m", message);

  return git(dir, "rev-parse", "HEAD").trim();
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

for (const bin of BINARIES) {
  const label = bin.endsWith(".mjs") ? "bundle" : "cli.js";
  const verify = (dir, ...args) => run(bin, ["verify", ...args], dir, { PATH: NO_ENOLA_PATH });

  test(`${label}: verify reports an installed ESLint violation`, () => {
    const dir = eslintRepo("doctrine-eslint-", DOCTRINE_CONFIG, {
      "src/modules/products/card.comp.tsx":
        "export default function Card() {\n  return null;\n}\n",
    });

    try {
      const result = verify(dir);

      assert.equal(result.status, 1, result.stdout + result.stderr);
      assert.match(
        result.stdout,
        /^src\/modules\/products\/card\.comp\.tsx:1:\d+: \[NM-06\]/m,
      );
      assert.doesNotMatch(result.stdout, /eslint: (?:not run|failed)/);
      assert.match(result.stdout, /verify: 1 violation\(s\); not run: enola$/m);
    } finally {
      rmSync(dir, { force: true, recursive: true });
    }
  });

  test(`${label}: verify fails when installed ESLint crashes`, () => {
    const dir = eslintRepo(
      "doctrine-eslint-broken-",
      'throw new Error("broken config");\n',
      { "src/modules/products/card.comp.tsx": "export const x = 1;\n" },
    );

    try {
      const result = verify(dir);

      assert.equal(result.status, 1, result.stdout + result.stderr);
      assert.match(result.stdout, /^eslint: failed \(eslint exit 2\)$/m);
      assert.match(result.stdout, /broken config/);
      assert.doesNotMatch(result.stdout, /eslint: not run/);
      assert.match(result.stdout, /verify: 1 violation\(s\); not run: enola$/m);
    } finally {
      rmSync(dir, { force: true, recursive: true });
    }
  });

  test(`${label}: verify fails on unparsable ESLint output`, () => {
    const dir = eslintRepo(
      "doctrine-eslint-garbage-",
      DOCTRINE_CONFIG,
      { "src/modules/products/card.comp.tsx": "export const x = 1;\n" },
      "#!/bin/sh\necho not-json\nexit 1\n",
    );

    try {
      const result = verify(dir);

      assert.equal(result.status, 1, result.stdout + result.stderr);
      assert.match(result.stdout, /^eslint: failed \(eslint exit 1\)$/m);
    } finally {
      rmSync(dir, { force: true, recursive: true });
    }
  });

  test(`${label}: verify prints and counts a path violation once with doctrine on`, () => {
    const dir = eslintRepo("doctrine-eslint-dedupe-", DOCTRINE_CONFIG, {
      "src/modules/products/ProductCard.tsx": "export const x = 1;\n",
    });

    try {
      const result = verify(dir);

      assert.equal(result.status, 1, result.stdout + result.stderr);
      assert.equal(result.stdout.match(/\[ST-06\]/g)?.length, 1, result.stdout);
      assert.match(result.stdout, /verify: 1 violation\(s\); not run: enola$/m);
    } finally {
      rmSync(dir, { force: true, recursive: true });
    }
  });

  test(`${label}: verify --base skips a file that was deleted but not committed`, () => {
    const dir = eslintRepo("doctrine-deleted-", DEBUGGER_CONFIG, { "a.txt": "a\n" });

    try {
      const base = commitAll(dir, "first");

      write(dir, "src/modules/orders/total.util.ts", "debugger;\n");
      write(dir, "src/modules/orders/tax.util.ts", "export const x = 1;\n");
      commitAll(dir, "second");
      rmSync(join(dir, "src/modules/orders/tax.util.ts"));

      const result = verify(dir, "--base", base);

      assert.equal(result.status, 1, result.stdout + result.stderr);
      assert.doesNotMatch(result.stdout, /eslint: failed/);
      assert.match(result.stdout, /^src\/modules\/orders\/total\.util\.ts:1:1: .*debugger/m);
      assert.match(result.stdout, /verify: 1 violation\(s\); not run: enola$/m);
    } finally {
      rmSync(dir, { force: true, recursive: true });
    }
  });

  test(`${label}: verify checks a file with a Persian name, committed or not`, () => {
    const dir = eslintRepo("doctrine-persian-", DOCTRINE_CONFIG, { "a.txt": "a\n" });

    try {
      const base = commitAll(dir, "first");

      write(dir, "src/modules/orders/سفارش.ts", "export const x = 1;\n");

      const untracked = verify(dir);

      commitAll(dir, "second");

      const committed = verify(dir, "--base", base);

      for (const result of [untracked, committed]) {
        assert.equal(result.status, 1, result.stdout + result.stderr);
        assert.match(result.stdout, /^src\/modules\/orders\/سفارش\.ts: \[ST-06\]/m);
      }
    } finally {
      rmSync(dir, { force: true, recursive: true });
    }
  });

  test(`${label}: verify checks a renamed file under its new name`, () => {
    const dir = eslintRepo("doctrine-renamed-", DOCTRINE_CONFIG, {
      "src/modules/orders/total.util.ts": "export const x = 1;\n",
    });

    try {
      const base = commitAll(dir, "first");

      git(dir, "mv", "src/modules/orders/total.util.ts", "src/modules/orders/OrderTotal.ts");

      const staged = verify(dir);

      commitAll(dir, "second");

      const committed = verify(dir, "--base", base);

      for (const result of [staged, committed]) {
        assert.equal(result.status, 1, result.stdout + result.stderr);
        assert.match(result.stdout, /^src\/modules\/orders\/OrderTotal\.ts: \[ST-06\]/m);
        assert.doesNotMatch(result.stdout, /total\.util\.ts/);
      }
    } finally {
      rmSync(dir, { force: true, recursive: true });
    }
  });
}
