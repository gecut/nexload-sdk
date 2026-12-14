import assert from "node:assert/strict";
import { readdir, readFile } from "node:fs/promises";
import test from "node:test";

const dist = new URL("../../dist/", import.meta.url);

async function files(suffix) {
  const entries = await readdir(dist, { recursive: true });

  return entries.filter((path) => path.endsWith(suffix));
}

// @nexload-sdk/payload-db and @nexload-sdk/plugin-kit are private and unpublished: they must be bundled, never imported or named in types.
test("no built file imports or names an internal @nexload-sdk package", async () => {
  for (const path of [...(await files(".js")), ...(await files(".d.ts"))]) {
    assert.doesNotMatch(
      await readFile(new URL(path, dist), "utf8"),
      /(?:from\s*|import\s*\(\s*|require\s*\(\s*)["']@nexload-sdk\/(?:payload-db|plugin-kit)(?:\/[\w-]+)*["']/,
      path,
    );
  }
});

test("payload-db and plugin-kit are devDependencies only", async () => {
  const pkg = JSON.parse(await readFile(new URL("../../package.json", import.meta.url), "utf8"));

  for (const name of ["@nexload-sdk/payload-db", "@nexload-sdk/plugin-kit"]) {
    assert.equal(pkg.devDependencies[name], "workspace:*", name);
    assert.equal(pkg.dependencies?.[name], undefined, name);
    assert.equal(pkg.peerDependencies?.[name], undefined, name);
  }
});
