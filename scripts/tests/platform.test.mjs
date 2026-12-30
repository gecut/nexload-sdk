import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import path from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("../../", import.meta.url));

/** The platform matrix. `peer` is what a package accepts, `develop` is what the repository builds and tests with. */
const platform = {
  payload: { peer: ">=3.95.0 <4.0.0", develop: "3.97.0" },
  react: { peer: "~19.0.9 || ~19.1.10 || ~19.2.9 || ^19.3.1", develop: "19.3.1" },
  next: { peer: ">=16.4.5 <17.0.0", develop: "16.5.3" },
  zod: { peer: ">=4.6.0 <5.0.0", develop: "4.6.7" },
};
const engines = { payload: "^22.23.5 || ^24.22.3 || >=26.13.1", other: ">=22.12.0" };

function familyOf(name) {
  if (name === "payload" || name.startsWith("@payloadcms/")) return "payload";
  if (name === "react" || name === "react-dom") return "react";

  return name === "next" || name === "zod" ? name : undefined;
}

const isReactTypes = (name) => name === "@types/react" || name === "@types/react-dom";

const readManifest = (file) => ({ file, ...JSON.parse(readFileSync(path.join(root, file), "utf8")) });
const manifests = execFileSync("git", ["ls-files", "package.json", "apps/*/package.json", "packages/**/package.json", "tools/*/package.json"], { cwd: root, encoding: "utf8" })
  .trim()
  .split("\n")
  .map(readManifest);
const packages = manifests.filter(({ file }) => file.startsWith("packages/"));

/** The catalog of the workspace, as the package manager reads it. */
const { catalog } = JSON.parse(execFileSync("pnpm", ["config", "list", "--json"], { cwd: root, encoding: "utf8" }));

test("the workspace has packages", () => {
  assert.ok(packages.length > 15, `found ${packages.length}`);
});

test("the catalog holds the versions of the platform", () => {
  const versions = Object.entries(catalog).filter(([name]) => familyOf(name));

  for (const name of ["payload", "@payloadcms/ui", "react", "react-dom", "next", "zod"]) assert.ok(name in catalog, name);
  assert.deepEqual(Object.fromEntries(versions), Object.fromEntries(versions.map(([name]) => [name, platform[familyOf(name)].develop])));
  assert.ok("@types/react" in catalog && "@types/react-dom" in catalog, "types of React");
});

test("the repository runs on the Node range of Payload", () => {
  assert.equal(manifests.find(({ file }) => file === "package.json").engines?.node, engines.payload);
});

for (const { name, file, dependencies = {}, devDependencies = {} } of manifests) {
  test(`${name} (${file}) takes the platform from the catalog`, () => {
    const literal = Object.entries({ ...dependencies, ...devDependencies })
      .filter(([dependency, version]) => (familyOf(dependency) ?? isReactTypes(dependency)) && version !== "catalog:");

    assert.deepEqual(literal, []);
  });
}

for (const { name, engines: declared, peerDependencies = {} } of packages) {
  test(`${name} declares the peers and the Node range of the platform`, () => {
    const peers = Object.entries(peerDependencies).filter(([peer]) => familyOf(peer));

    assert.deepEqual(Object.fromEntries(peers), Object.fromEntries(peers.map(([peer]) => [peer, platform[familyOf(peer)].peer])));
    assert.equal(declared?.node, "payload" in peerDependencies ? engines.payload : engines.other);
  });
}

test("payload-fields accepts only the payload-schema of its own major", () => {
  const { peerDependencies } = packages.find(({ name }) => name === "@nexload-sdk/payload-fields");

  assert.equal(peerDependencies["@nexload-sdk/payload-schema"], "workspace:^");
});

test("payload-fields pins both packages of the calendar to one exact version", () => {
  const { dependencies } = packages.find(({ name }) => name === "@nexload-sdk/payload-fields");

  assert.match(dependencies["react-day-picker"], /^\d+\.\d+\.\d+$/u);
  assert.equal(dependencies["@daypicker/persian"], dependencies["react-day-picker"]);
});
