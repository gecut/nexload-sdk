import assert from "node:assert/strict";
import { readdir, readFile } from "node:fs/promises";
import test from "node:test";

const dist = new URL("../../dist/", import.meta.url);

async function files(suffix) {
  const entries = await readdir(dist, { recursive: true });

  return entries.filter((path) => path.endsWith(suffix));
}

// @nexload-sdk/payload-db is private and unpublished: it must be bundled, never imported or named in types.
test("no built file imports or names the internal @nexload-sdk/payload-db package", async () => {
  for (const path of [...(await files(".js")), ...(await files(".d.ts"))]) {
    assert.doesNotMatch(await readFile(new URL(path, dist), "utf8"), /(?:from\s*|import\s*\(\s*|require\s*\(\s*)["']@nexload-sdk\/payload-db["']/, path);
  }
});

test("payload-db is a devDependency only", async () => {
  const pkg = JSON.parse(await readFile(new URL("../../package.json", import.meta.url), "utf8"));
  assert.equal(pkg.devDependencies["@nexload-sdk/payload-db"], "workspace:*");
  assert.equal(pkg.dependencies?.["@nexload-sdk/payload-db"], undefined);
  assert.equal(pkg.peerDependencies?.["@nexload-sdk/payload-db"], undefined);
});
