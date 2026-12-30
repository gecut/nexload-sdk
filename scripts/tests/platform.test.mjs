import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { existsSync, readdirSync, readFileSync } from "node:fs";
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

/** The page of a major names the old version on almost each line. */
const isUpgradeGuide = (file) => /\/start\/upgrade-[^/]+\.mdx$/u.test(file);

/** Guides that say how to use or change the packages. Plans, research and scenarios of evaluations may name old versions. */
const guides = execFileSync(
  "git",
  ["ls-files", "--cached", "--others", "--exclude-standard", "README.md", "AGENTS.md", "docs/*.md", "packages/*README.md", "tools/*README.md", "skills/*.md", "apps/docs/src/content/*.md", "apps/docs/src/content/*.mdx", "apps/docs/src/lib/package-catalog.ts"],
  { cwd: root, encoding: "utf8" },
)
  .trim()
  .split("\n")
  .filter((file) => !/^docs\/(?:superpowers|research)\/|\/evals\//u.test(file) && !isUpgradeGuide(file) && existsSync(path.join(root, file)));

const readGuide = (file) => readFileSync(path.join(root, file), "utf8");

/** A table cell escapes the pipe of a range. */
const unescapePipes = (text) => text.replaceAll("\\|", "|");

/** The lines of a guide outside its "Migration" sections, which have to name the old platform. A title of a page opens none. */
function currentLines(text) {
  const lines = [];
  let migration = 0;
  let fence;

  for (const [index, line] of text.split("\n").entries()) {
    const [, marker] = /^\s*(`{3,}|~{3,})/u.exec(line) ?? [];
    if (marker && fence === undefined) fence = marker;
    else if (marker && line.trim().startsWith(fence)) fence = undefined;

    const [, hashes, title] = (fence === undefined && /^(#+)\s+(.*)/u.exec(line)) || [];
    if (hashes && (migration === 0 || hashes.length <= migration)) {
      migration = hashes.length > 1 && /\b(?:migrat|upgrad)/iu.test(title) ? hashes.length : 0;
    }
    if (migration === 0) lines.push({ line, number: index + 1 });
  }

  return lines;
}

const outdated = [
  ">=3.85", ">=3.68.5", ">=20.9.0", "^19.0.1", ">=4.1.0", ">=4.2.0", ">=16.0.0 <17", ">=14.0.0", "Next.js 14", "Next.js 15", "ESLint 9", "eslint@^9", "TypeScript 5+",
  "Dual ESM", "ESM + CJS", "ESM%20%2B%20CJS", "ESM/CJS", "ESM and CJS", "CJS/ESM", "index.cjs", "index.mjs", "createBundler", "react-day-picker/persian",
];

test("the old platform is allowed only below a migration heading", () => {
  const text = ["old", "## Migration", "old", "### Steps", "old", "```bash", "# old", "```", "## API", "old"].join("\n");

  assert.deepEqual(currentLines(text).map(({ number }) => number), [1, 9, 10]);
});

test("a page title about a migration does not open a migration section", () => {
  const text = ["# Migration and validation", "old", "## Upgrade from 1.x", "old", "## API", "old"].join("\n");

  assert.deepEqual(currentLines(text).map(({ number }) => number), [1, 2, 5, 6]);
});

test("no guide names an old platform", () => {
  const found = guides.flatMap((file) => currentLines(readGuide(file))
    .filter(({ line }) => outdated.some((value) => line.toLowerCase().includes(value.toLowerCase())))
    .map(({ line, number }) => `${file}:${number}: ${line.trim().slice(0, 160)}`));

  assert.ok(guides.length > 100, `found ${guides.length} guides`);
  assert.deepEqual(found, []);
});

test("no guide runs a package test without its build", () => {
  const found = guides.flatMap((file) => readGuide(file).split("\n")
    .filter((line) => /pnpm (?:-C|--dir) packages\/(?!<)\S+ test/u.test(line))
    .map((line) => `${file}: ${line.trim().slice(0, 160)}`));

  assert.deepEqual(found, []);
});

const published = manifests.filter(({ file, private: internal }) => /^(?:packages|tools)\//u.test(file) && !internal);

/** The release notes that wait in `.changeset`: package names with their bump, and the text. */
const changesets = readdirSync(path.join(root, ".changeset"))
  .filter((file) => file.endsWith(".md") && file !== "README.md")
  .map((file) => {
    const [, head, body] = /^---\n([\s\S]*?)\n---\n([\s\S]*)$/u.exec(readGuide(path.join(".changeset", file)));

    return { file, body, bumps: Object.fromEntries([...head.matchAll(/^["']?([^"'\n]+)["']?: (major|minor|patch)$/gmu)].map(([, name, bump]) => [name, bump])) };
  });

/**
 * The range of a peer from this repository, as the published manifest will have it. pnpm writes the new version of the
 * peer for `workspace:^`, so a waiting major counts already.
 */
function workspaceRange(name) {
  const [major] = published.find((manifest) => manifest.name === name).version.split(".");
  const waits = changesets.some(({ bumps }) => bumps[name] === "major");

  return `^${Number(major) + (waits ? 1 : 0)}.`;
}

const publishedRange = ([peer, range]) => [peer, range === "workspace:^" ? workspaceRange(peer) : range];

/** The API page of a package on the docs site. */
const apiPage = (name) => path.join("apps/docs/src/content/docs/packages", name.replace("@nexload-sdk/", "").replace(/^healthcheck(?:-|$)(.*)/u, (_, part) => `healthcheck/${part || "core"}`), "api.mdx");

for (const { name, file, engines: declared, peerDependencies = {} } of published) {
  for (const guide of [path.join(path.dirname(file), "README.md"), apiPage(name)].filter((candidate) => existsSync(path.join(root, candidate)))) {
    test(`${guide} states the peers and the Node range of ${name}`, () => {
      const lines = currentLines(readGuide(guide)).map(({ line }) => unescapePipes(line));
      const states = (subject, range) => lines.some((line) => new RegExp(`(?<![\\w@/-])${subject}(?![\\w/-])`, "u").test(line) && line.includes(range));
      const missing = Object.entries(peerDependencies)
        .map(publishedRange)
        .filter(([peer, range]) => !states(peer, range))
        .map(([peer, range]) => `${peer} ${range}`);

      assert.deepEqual(missing, []);
      assert.ok(states("Node(?:\\.js)?", declared.node), `Node ${declared.node}`);
    });
  }
}

for (const guide of ["apps/docs/src/content/docs/start/installation.mdx", "docs/architecture/PROJECT-KNOWLEDGE-BASE.md"]) {
  test(`${guide} has the platform matrix`, () => {
    const rows = unescapePipes(readGuide(guide)).split("\n").filter((line) => line.startsWith("| "));
    const expected = [
      ...Object.entries(platform).map(([item, { peer, develop }]) => [`\`${item}\``, `\`${peer}\``, develop]),
      ...Object.values(engines).map((range) => ["Node.js", `\`${range}\``]),
    ];

    assert.deepEqual(expected.filter((parts) => !rows.some((row) => parts.every((part) => row.includes(part)))), []);
  });
}

test("the notes of the platform change break each package at its own level", () => {
  for (const { file, bumps } of changesets.filter(({ file: name }) => name.startsWith("next-platform-"))) {
    const expected = Object.keys(bumps).map((name) => [name, published.find((manifest) => manifest.name === name)?.version.startsWith("0.") ? "minor" : "major"]);

    assert.deepEqual(bumps, Object.fromEntries(expected), file);
  }
});

for (const { name, file, engines: declared, peerDependencies = {} } of published) {
  // A changeset moves into the changelog when its version is written.
  test(`the release notes of ${name} announce its Node range and its peers from this repository`, () => {
    const changelog = path.join(root, path.dirname(file), "CHANGELOG.md");
    const notes = [
      ...changesets.filter(({ bumps }) => name in bumps).map(({ body }) => body),
      existsSync(changelog) ? readFileSync(changelog, "utf8") : "",
    ];

    const workspacePeers = Object.entries(peerDependencies).filter(([, range]) => range.startsWith("workspace:")).map(publishedRange);

    assert.ok(notes.some((text) => unescapePipes(text).includes(declared.node)), declared.node);
    for (const [peer, range] of workspacePeers) {
      const [, shortName] = peer.split("/");

      assert.ok(notes.some((text) => text.split("\n").some((line) => line.includes(shortName) && line.includes(range))), `${peer} ${range}`);
    }
  });
}

test("an API page claims a test on the lowest Payload only for a package that has one", () => {
  // CI runs the database suites and `test:compat` on the lowest peer, and the unit tests only on the version of the lockfile.
  const found = published
    .filter(({ scripts = {} }) => !["test:sqlite", "test:integration", "test:postgres", "test:compat"].some((script) => script in scripts))
    .map(({ name }) => apiPage(name))
    .filter((page) => existsSync(path.join(root, page)) && readGuide(page).split("\n").some((line) => /tested on 3\.95\.0/iu.test(line)));

  assert.deepEqual(found, []);
});

test("the guides of payload-fields name the calendar package and the limit of localized numbers", () => {
  const expected = {
    "packages/payload-fields/README.md": ["@daypicker/persian", 'locale: "all"'],
    "apps/docs/src/content/docs/packages/payload-fields/guides.mdx": ["@daypicker/persian", 'locale: "all"'],
    "skills/payload-fields/jalali-date/references/picker-modes.md": ["@daypicker/persian", 'locale: "all"'],
    "skills/payload-fields/money/references/minor-unit-contract.md": ['locale: "all"'],
  };
  const missing = Object.entries(expected).flatMap(([file, texts]) => texts.filter((text) => !readGuide(file).includes(text)).map((text) => `${file}: ${text}`));

  assert.deepEqual(missing, []);
});

test("the pages of healthcheck-next show the cache header that the routes send", () => {
  const sent = new Set(Array.from(readGuide("packages/healthcheck/core/src/route/route.ts").matchAll(/"cache-control": "([^"]+)"/gu), ([, value]) => value));
  const pages = guides.filter((file) => file.startsWith("apps/docs/src/content/docs/packages/healthcheck/next/"));
  const shown = pages.flatMap((file) => Array.from(readGuide(file).matchAll(/`cache-control: ([^`]+)`/giu), ([, value]) => value));

  assert.equal(sent.size, 1);
  assert.deepEqual(shown.filter((value) => !sent.has(value)), []);
  assert.ok(shown.length > 0, "a page shows the header");
});

test("no guide asks for declaration maps, which the packages do not ship", () => {
  const found = guides.filter((file) => /\bverify [^.\n]*declaration maps/iu.test(readGuide(file)));

  assert.deepEqual(found, []);
});
