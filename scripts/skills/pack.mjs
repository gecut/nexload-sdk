#!/usr/bin/env node
// Copy the skills that document this package into ./skills/ before `npm pack` /
// `pnpm publish`, so the published tarball carries skills that match its version.
//
// Run from a package directory (wired as that package's `prepack` script). A skill is
// copied when its frontmatter `metadata.package` names this package and its
// `metadata.audience` is not `maintainer`. Eval suites are left out: they test the
// skill, not the package. The generated ./skills/ folder is git-ignored.
import fs from "node:fs";
import path from "node:path";

import { findRepoRoot, isShipped, listSkills } from "./lib.mjs";

const packageDir = process.cwd();
const { name } = JSON.parse(fs.readFileSync(path.join(packageDir, "package.json"), "utf8"));
const target = path.join(packageDir, "skills");
const root = findRepoRoot(packageDir);

fs.rmSync(target, { recursive: true, force: true });

const skills = listSkills(root).filter((skill) => isShipped(skill) && skill.packages.includes(name));

for (const skill of skills) {
  fs.cpSync(skill.dir, path.join(target, skill.name), {
    recursive: true,
    filter: (source) => path.basename(source) !== "evals",
  });
}

process.stdout.write(`${name}: packed ${skills.length} skill(s)${skills.length ? `: ${skills.map((s) => s.name).join(", ")}` : ""}\n`);
