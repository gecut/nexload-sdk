import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { existsSync } from "node:fs";
import { mkdtemp, mkdir, realpath, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";

const execFileAsync = promisify(execFile);

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const seoDir = path.resolve(__dirname, "../..");
const repoRoot = path.resolve(seoDir, "../..");
const loggerDir = path.join(repoRoot, "packages/logger");
const persianDir = path.join(repoRoot, "packages/persian");

async function runCmd(cmd, args, cwd) {
  return execFileAsync(cmd, args, {
    cwd,
    maxBuffer: 10 * 1024 * 1024,
  });
}

async function packPackage(pkgDir, destDir) {
  await runCmd("pnpm", ["pack", "--pack-destination", destDir], pkgDir);
  const pkgJson = JSON.parse(
    await import("node:fs/promises").then((fs) =>
      fs.readFile(path.join(pkgDir, "package.json"), "utf8"),
    ),
  );
  const safeName = pkgJson.name.replace(/^@/, "").replaceAll("/", "-");
  const tgzPath = path.join(destDir, `${safeName}-${pkgJson.version}.tgz`);
  assert.ok(existsSync(tgzPath), `Expected tarball at ${tgzPath}`);
  return tgzPath;
}

async function installIsolated(dir) {
  try {
    await runCmd("pnpm", ["install", "--ignore-workspace", "--offline"], dir);
  } catch {
    await runCmd("pnpm", ["install", "--ignore-workspace"], dir);
  }
}

test("packed package import smoke test", { timeout: 600_000 }, async (t) => {
  const tmpDir = await mkdtemp(path.join(os.tmpdir(), "seo-pack-test-"));

  t.after(async () => {
    await rm(tmpDir, { recursive: true, force: true });
  });

  const [seoTgz, loggerTgz, persianTgz] = await Promise.all([
    packPackage(seoDir, tmpDir),
    packPackage(loggerDir, tmpDir),
    packPackage(persianDir, tmpDir),
  ]);

  const { stdout: packedPkgRaw } = await runCmd(
    "tar",
    ["-xOzf", seoTgz, "package/package.json"],
    tmpDir,
  );
  const packedPkg = JSON.parse(packedPkgRaw);
  assert.equal(
    packedPkg.dependencies["@nexload-sdk/logger"].startsWith("workspace:"),
    false,
    "packed @nexload-sdk/logger dependency must not use workspace: protocol",
  );
  assert.equal(
    packedPkg.dependencies["@nexload-sdk/persian"].startsWith("workspace:"),
    false,
    "packed @nexload-sdk/persian dependency must not use workspace: protocol",
  );
  assert.match(packedPkg.dependencies["@nexload-sdk/logger"], /^\^?\d+\.\d+\.\d+/);
  assert.match(packedPkg.dependencies["@nexload-sdk/persian"], /^\^?\d+\.\d+\.\d+/);

  const tscBin = await realpath(path.join(seoDir, "node_modules/typescript/bin/tsc"));

  await t.test("root and next resolve without Payload peers", { timeout: 600_000 }, async () => {
    const webDir = path.join(tmpDir, "web");
    await mkdir(webDir, { recursive: true });

    const [nextPath, reactPath, reactDomPath] = await Promise.all([
      realpath(path.join(seoDir, "node_modules/next")),
      realpath(path.join(seoDir, "node_modules/react")),
      realpath(path.join(seoDir, "node_modules/react-dom")),
    ]);

    await writeFile(
      path.join(webDir, "package.json"),
      JSON.stringify(
        {
          name: "seo-smoke-web",
          private: true,
          type: "module",
          dependencies: {
            "@nexload-sdk/seo": `file:${seoTgz}`,
            "@nexload-sdk/logger": `file:${loggerTgz}`,
            "@nexload-sdk/persian": `file:${persianTgz}`,
            next: `file:${nextPath}`,
            react: `file:${reactPath}`,
            "react-dom": `file:${reactDomPath}`,
          },
        },
        null,
        2,
      ),
    );

    await installIsolated(webDir);

    await runCmd(
      process.execPath,
      [
        "--input-type=module",
        "-e",
        "await import('@nexload-sdk/seo'); await import('@nexload-sdk/seo/next')",
      ],
      webDir,
    );

    assert.equal(
      existsSync(path.join(webDir, "node_modules/payload")),
      false,
      "payload must not be installed in web fixture",
    );

    await writeFile(
      path.join(webDir, "check.ts"),
      [
        'import { toSeoSite } from "@nexload-sdk/seo";',
        'import { resolveSeo, createSitemap, createRobots } from "@nexload-sdk/seo/next";',
        "",
        "export { toSeoSite, resolveSeo, createSitemap, createRobots };",
        "",
      ].join("\n"),
    );

    await runCmd(
      process.execPath,
      [
        tscBin,
        "--noEmit",
        "--moduleResolution",
        "bundler",
        "--module",
        "esnext",
        "--strict",
        "--target",
        "es2022",
        // Library declarations (Next, logger) need @types/node, which a consumer
        // installs; this check only proves our public types resolve.
        "--skipLibCheck",
        "check.ts",
      ],
      webDir,
    );
  });

  await t.test("payload entry resolves without next", { timeout: 600_000 }, async () => {
    const cmsDir = path.join(tmpDir, "cms");
    await mkdir(cmsDir, { recursive: true });

    const [payloadPath, pluginSeoPath] = await Promise.all([
      realpath(path.join(seoDir, "node_modules/payload")),
      realpath(path.join(seoDir, "node_modules/@payloadcms/plugin-seo")),
    ]);

    await writeFile(
      path.join(cmsDir, "package.json"),
      JSON.stringify(
        {
          name: "seo-smoke-cms",
          private: true,
          type: "module",
          dependencies: {
            "@nexload-sdk/seo": `file:${seoTgz}`,
            "@nexload-sdk/logger": `file:${loggerTgz}`,
            "@nexload-sdk/persian": `file:${persianTgz}`,
            payload: `file:${payloadPath}`,
            "@payloadcms/plugin-seo": `file:${pluginSeoPath}`,
          },
        },
        null,
        2,
      ),
    );

    await installIsolated(cmsDir);

    await runCmd(
      process.execPath,
      ["--input-type=module", "-e", "await import('@nexload-sdk/seo/payload')"],
      cmsDir,
    );

    assert.equal(
      existsSync(path.join(cmsDir, "node_modules/next")),
      false,
      "next must not be installed in cms fixture",
    );

    assert.ok(
      existsSync(path.join(cmsDir, "node_modules/@nexload-sdk/seo/dist/payload/admin.css")),
      "admin.css must exist in packed @nexload-sdk/seo",
    );
  });
});
