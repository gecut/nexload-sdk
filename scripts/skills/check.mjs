#!/usr/bin/env node
// Static contract check for skills/. Fails (exit 1) when a skill drifts from the
// packages it documents or from the repository's skill conventions.
//
// Checks:
//   1. frontmatter: kebab-case unique name, description present and short
//   2. metadata.package names real workspace packages; audience is known
//   3. shipped skills that cite packages/ paths also say where to read in node_modules
//   4. relative markdown links resolve
//   5. evals/evals.json and evals/trigger-evals.json exist with minimum coverage
//   6. every @nexload-sdk import specifier exists in the package export map, and every
//      imported name is exported by that entry's built declarations (needs `pnpm build`)
//   7. `--skill <name>` and <SkillInstall skill="..."> in docs name a real skill
//   8. the nexload-sdk router skill lists every other skill
//   9. generated doctrine files are fresh (gen-doctrine.mjs --check)
//  10. every doctrine rule ID cited in skills/**/*.md exists in the manifest
//      (skills/nexload-reasoning/** is skipped: its AP-NN is a different namespace)
//  11. rules with prose have a `### <ID>` heading in their hand reference; lint-enforced
//      rules without prose are not restated in any hand reference
//  12. example paths in fenced code blocks pass the doctrine path rules (checkPath)
//  13. the coding-rules draft and the manifest list the same IDs, and the way skill
//      stays inside its size caps
//
// Checks 10-13 read tools/eslint-config/dist/doctrine (needs `pnpm build`).
//
// Usage: node scripts/skills/check.mjs
import fs from "node:fs";
import { spawnSync } from "node:child_process";
import { createRequire } from "node:module";
import path from "node:path";
import { pathToFileURL } from "node:url";

import { findRepoRoot, isShipped, listSkills, listWorkspacePackages, parseFrontmatter, walkFiles } from "./lib.mjs";

const MAX_DESCRIPTION = 350;
const MIN_QUALITY_EVALS = 3;
const MIN_TRIGGER_EVALS = 10;
const MIN_TRIGGER_SIDE = 3;
const ROUTER_SKILL = "nexload-sdk";

const root = findRepoRoot();
const require = createRequire(path.join(root, "package.json"));
const skills = listSkills(root);
const packages = listWorkspacePackages(root);
const errors = [];

const rel = (file) => path.relative(root, file);
const fail = (file, message) => errors.push(`${rel(file)}: ${message}`);

// 1-3. Frontmatter, package metadata, install-location guidance.
const names = new Map();

for (const skill of skills) {
  if (!skill.frontmatter) {
    fail(skill.file, "missing frontmatter");
    continue;
  }

  if (!skill.name || !/^[a-z0-9]+(-[a-z0-9]+)*$/.test(skill.name) || skill.name.length > 64) {
    fail(skill.file, `name "${skill.name}" must be kebab-case and at most 64 characters`);
  }

  if (names.has(skill.name)) {
    fail(skill.file, `name "${skill.name}" duplicates ${rel(names.get(skill.name))}`);
  }

  names.set(skill.name, skill.file);

  if (!skill.description) {
    fail(skill.file, "description is missing");
  } else if (skill.description.length > MAX_DESCRIPTION) {
    fail(skill.file, `description is ${skill.description.length} characters (max ${MAX_DESCRIPTION})`);
  }

  for (const name of skill.packages) {
    if (!packages.has(name)) {
      fail(skill.file, `metadata.package "${name}" is not a workspace package`);
    }
  }

  if (skill.audience && !["consumer", "maintainer"].includes(skill.audience)) {
    fail(skill.file, `metadata.audience "${skill.audience}" must be consumer or maintainer`);
  }

  if (isShipped(skill) && /`packages\//.test(skill.body) && !skill.body.includes("node_modules/")) {
    fail(
      skill.file,
      "cites packages/ source paths but never says what to read in node_modules/ outside this repository",
    );
  }
}

// 4. Relative links.
for (const skill of skills) {
  for (const file of walkFiles(skill.dir, (f) => f.endsWith(".md"))) {
    const text = fs.readFileSync(file, "utf8");

    for (const match of text.matchAll(/\]\(([^)\s]+)\)/g)) {
      const target = match[1].split("#")[0];

      if (!target || /^[a-z]+:/.test(target)) {
        continue;
      }

      const resolved = path.resolve(path.dirname(file), target);

      if (!fs.existsSync(resolved)) {
        fail(file, `broken link ${match[1]}`);
      } else if (!resolved.startsWith(skill.dir + path.sep)) {
        // Skills are copied into npm packages on their own, so links must stay inside.
        fail(file, `link ${match[1]} leaves the skill folder`);
      }
    }
  }
}

// 5. Eval coverage.
function readJson(file) {
  try {
    return JSON.parse(fs.readFileSync(file, "utf8"));
  } catch (error) {
    fail(file, fs.existsSync(file) ? `invalid JSON: ${error.message}` : "missing");
    return undefined;
  }
}

for (const skill of skills) {
  const quality = readJson(path.join(skill.dir, "evals", "evals.json"));

  if (quality) {
    const cases = quality.evals ?? quality.test_cases ?? [];

    if (cases.length < MIN_QUALITY_EVALS) {
      fail(skill.file, `evals/evals.json has ${cases.length} cases (min ${MIN_QUALITY_EVALS})`);
    }

    if (cases.some((c) => typeof c.prompt !== "string" || c.prompt.trim() === "")) {
      fail(skill.file, "evals/evals.json has a case without a prompt");
    }
  }

  const triggers = readJson(path.join(skill.dir, "evals", "trigger-evals.json"));

  if (triggers) {
    const list = Array.isArray(triggers) ? triggers : [];
    const positive = list.filter((t) => t.should_trigger === true).length;
    const negative = list.filter((t) => t.should_trigger === false).length;

    if (list.some((t) => typeof t.query !== "string" || typeof t.should_trigger !== "boolean")) {
      fail(skill.file, "evals/trigger-evals.json entries need a query and a boolean should_trigger");
    }

    if (list.length < MIN_TRIGGER_EVALS || positive < MIN_TRIGGER_SIDE || negative < MIN_TRIGGER_SIDE) {
      fail(
        skill.file,
        `evals/trigger-evals.json has ${positive} positive and ${negative} negative queries ` +
          `(min ${MIN_TRIGGER_EVALS} total, ${MIN_TRIGGER_SIDE} each side)`,
      );
    }
  }
}

// 6. Import specifiers and imported names against package exports.
function resolveSpecifier(specifier, { imported }) {
  const match = /^(@nexload-sdk\/[a-z0-9-]+)(\/.*)?$/.exec(specifier);

  if (!match) {
    return { error: "not a package specifier" };
  }

  const pkg = packages.get(match[1]);

  if (!pkg) {
    return { error: `package ${match[1]} does not exist in this workspace` };
  }

  const subpath = `.${match[2] ?? ""}`;
  const { exports } = pkg.manifest;

  // A bare package name in prose only has to name a real package.
  if (subpath === "." && !imported) {
    return { pkg };
  }

  if (!exports) {
    return subpath === "." ? { pkg } : { error: `${match[1]} has no export map for ${subpath}` };
  }

  const entry = typeof exports === "string" ? (subpath === "." ? exports : undefined) : exports[subpath];

  if (entry === undefined) {
    return { error: `subpath ${subpath} is not in ${match[1]} exports` };
  }

  const types = typeof entry === "string" ? undefined : entry.types;

  return { pkg, types: types ? path.join(pkg.dir, types) : undefined };
}

const usages = [];

for (const skill of skills) {
  const files = walkFiles(
    skill.dir,
    (f) => /\.(md|mdx|ts|tsx)$/.test(f) && !f.includes(`${path.sep}evals${path.sep}`),
  );

  for (const file of files) {
    const text = fs.readFileSync(file, "utf8");

    for (const match of text.matchAll(
      /import\s+(type\s+)?\{([^}]*)\}\s+from\s+["'](@nexload-sdk\/[^"']+)["']/g,
    )) {
      const imported = match[2]
        .split(",")
        .map((part) => part.trim().replace(/^type\s+/, "").split(/\s+as\s+/)[0])
        .filter(Boolean);

      usages.push({ file, specifier: match[3], names: imported, imported: true });
    }

    // Bare specifiers in prose. Lines marked `skills-check-ignore` (for example a
    // migration table naming a removed subpath) and Symbol.for keys are skipped.
    for (const line of text.split("\n")) {
      if (line.includes("skills-check-ignore")) {
        continue;
      }

      for (const match of line.matchAll(
        /(?<![\w./-]|Symbol\.for\(["'])(@nexload-sdk\/[a-z0-9-]+(?:\/[a-z0-9-]+(?:\.[a-z0-9]+)*)*)(?![\w*-])/g,
      )) {
        usages.push({ file, specifier: match[1], names: [], imported: false });
      }
    }
  }
}

const declarations = new Map();

for (const usage of usages) {
  const resolved = resolveSpecifier(usage.specifier, usage);

  if (resolved.error) {
    fail(usage.file, `${usage.specifier}: ${resolved.error}`);
    continue;
  }

  if (usage.names.length > 0 && resolved.types) {
    const list = declarations.get(resolved.types) ?? [];

    list.push(usage);
    declarations.set(resolved.types, list);
  }
}

if (declarations.size > 0) {
  const missing = [...declarations.keys()].filter((file) => !fs.existsSync(file));

  if (missing.length > 0) {
    errors.push(`declarations missing (run \`pnpm build\` first): ${missing.map(rel).join(", ")}`);
  } else {
    const ts = require("typescript");
    const program = ts.createProgram([...declarations.keys()], {
      noEmit: true,
      skipLibCheck: true,
      module: ts.ModuleKind.ESNext,
      moduleResolution: ts.ModuleResolutionKind.Bundler,
      target: ts.ScriptTarget.ES2022,
    });
    const checker = program.getTypeChecker();

    for (const [file, list] of declarations) {
      const source = program.getSourceFile(file);
      const symbol = source && checker.getSymbolAtLocation(source);
      const exported = new Set(symbol ? checker.getExportsOfModule(symbol).map((s) => s.getName()) : []);

      for (const usage of list) {
        for (const name of usage.names) {
          if (!exported.has(name)) {
            fail(usage.file, `${usage.specifier} does not export ${name}`);
          }
        }
      }
    }
  }
}

// 7. `--skill <name>` in user-facing docs.
const docFiles = [
  path.join(root, "README.md"),
  ...walkFiles(path.join(root, "docs"), (f) => f.endsWith(".md")).filter(
    (f) => !f.includes(`${path.sep}superpowers${path.sep}`) && !f.includes(`${path.sep}research${path.sep}`),
  ),
  ...walkFiles(path.join(root, "apps", "docs", "src", "content"), (f) => /\.mdx?$/.test(f)),
  ...[...packages.values()].map((p) => path.join(p.dir, "README.md")).filter((f) => fs.existsSync(f)),
  ...skills.map((s) => s.file),
];

for (const file of docFiles) {
  const text = fs.readFileSync(file, "utf8");

  for (const match of text.matchAll(/(?:--skill\s+|<SkillInstall\s+skill=")([a-z0-9-]+)/g)) {
    if (!names.has(match[1])) {
      fail(file, `--skill ${match[1]} names no skill`);
    }
  }
}

// 8. Router completeness.
const router = skills.find((s) => s.name === ROUTER_SKILL);

if (!router) {
  errors.push(`router skill ${ROUTER_SKILL} is missing`);
} else {
  for (const name of names.keys()) {
    if (name !== ROUTER_SKILL && !router.body.includes(`\`${name}\``)) {
      fail(router.file, `does not route to \`${name}\``);
    }
  }
}

// 9-13. Doctrine drift. Checks 10-13 need the built eslint-config doctrine module.
const WAY_DIR = path.join(root, "skills", "nexload", "way");
const DRAFT_FILE = path.join(root, "docs", "superpowers", "specs", "2026-12-05-nexload-coding-rules-draft.md");
const DOCTRINE_ENTRY = path.join(root, "tools", "eslint-config", "dist", "doctrine", "index.js");
const MAX_WAY_BODY = 4200;
const MAX_WAY_REFERENCE = 3600;
const RULE_ID = /\b(?:TH|ST|CD|NM|TY|PM|ER|AS|AP|SC|LG|PK|TS|RE|UI|PL|FA)-\d{2}\b/g;
const GENERATED_MARK = "GENERATED by scripts/skills/gen-doctrine.mjs";

const generated = spawnSync(process.execPath, [path.join(root, "scripts", "skills", "gen-doctrine.mjs"), "--check"], {
  cwd: root,
  encoding: "utf8",
});

if (generated.status !== 0) {
  errors.push(
    generated.status === 1
      ? "generated doctrine files are stale; run pnpm skills:gen"
      : `gen-doctrine --check failed (exit ${generated.status}): ${(generated.stderr || generated.stdout).trim()}`,
  );
}

if (!fs.existsSync(DOCTRINE_ENTRY)) {
  errors.push("doctrine checks 10-13 skipped: build tools/eslint-config first (pnpm -C tools/eslint-config build)");
} else {
  const { manifest, checkPath } = await import(pathToFileURL(DOCTRINE_ENTRY).href);
  const ruleIds = new Set(manifest.rules.map((rule) => rule.id));
  const markdownFiles = walkFiles(path.join(root, "skills"), (f) => f.endsWith(".md"));
  const reasoningDir = path.join(root, "skills", "nexload-reasoning") + path.sep;

  // 10. Cited rule IDs exist.
  for (const file of markdownFiles) {
    if (file.startsWith(reasoningDir)) {
      continue;
    }

    const cited = new Set(fs.readFileSync(file, "utf8").match(RULE_ID) ?? []);

    for (const id of cited) {
      if (!ruleIds.has(id)) {
        fail(file, `cites unknown rule ${id}`);
      }
    }
  }

  // 11. Prose lives in the hand references, lint-enforced rules are not restated.
  const wayReferences = fs.existsSync(path.join(WAY_DIR, "references"))
    ? walkFiles(path.join(WAY_DIR, "references"), (f) => f.endsWith(".md"))
    : [];
  const handReferences = new Map();

  for (const file of wayReferences) {
    const text = fs.readFileSync(file, "utf8");

    if (!text.includes(GENERATED_MARK)) {
      handReferences.set(path.basename(file), text);
    }
  }

  const headingIds = (text) => new Set([...text.matchAll(/^###\s+([A-Z]{2}-\d{2})\b/gm)].map((m) => m[1]));
  const headingsByReference = new Map([...handReferences].map(([name, text]) => [name, headingIds(text)]));

  for (const rule of manifest.rules) {
    if (!rule.reference) {
      continue;
    }

    if (rule.prose) {
      const name = path.basename(rule.reference);

      if (!headingsByReference.get(name)?.has(rule.id)) {
        errors.push(`${rule.id}: missing prose in ${rule.reference}`);
      }
    } else {
      for (const [name, ids] of headingsByReference) {
        if (ids.has(rule.id)) {
          errors.push(`${rule.id}: lint-enforced rule restated in references/${name}`);
        }
      }
    }
  }

  // 12. Example paths in code fences obey the doctrine.
  const examplePath =
    /(?<![\w./@-])(?:(?:apps\/[\w-]+\/)?src\/[\w./@[\]()-]+|(?:modules|shared)\/[\w./@[\]()-]+)\.(?:ts|tsx)\b/g;
  const badMarker = /bad|Bad|\/\/ ✗|بد/;

  for (const file of markdownFiles) {
    let inFence = false;

    for (const [index, line] of fs.readFileSync(file, "utf8").split("\n").entries()) {
      if (/^\s*(```|~~~)/.test(line)) {
        inFence = !inFence;
        continue;
      }

      if (!inFence || badMarker.test(line)) {
        continue;
      }

      for (const match of line.matchAll(examplePath)) {
        const example = match[0];
        const prefixed = /^(?:apps\/[\w-]+\/)?src\//.test(example) ? example : `src/${example}`;
        const violations = checkPath(prefixed, root);

        if (violations.length > 0) {
          errors.push(`${rel(file)}:${index + 1}: example path ${example} violates ${violations[0].ruleId}`);
        }
      }
    }
  }

  // 13. Draft and manifest agree; the way skill stays small.
  if (fs.existsSync(DRAFT_FILE)) {
    const draftIds = headingIds(fs.readFileSync(DRAFT_FILE, "utf8"));
    const added = [...ruleIds].filter((id) => !draftIds.has(id)).sort();
    const removed = [...draftIds].filter((id) => !ruleIds.has(id)).sort();

    if (added.length > 0 || removed.length > 0) {
      errors.push(`draft/manifest ID mismatch: +[${added.join(", ")}] -[${removed.join(", ")}]`);
    }
  }

  const wayFile = path.join(WAY_DIR, "SKILL.md");

  if (fs.existsSync(wayFile)) {
    const { body } = parseFrontmatter(fs.readFileSync(wayFile, "utf8"));

    if (body.length > MAX_WAY_BODY) {
      errors.push(`${rel(wayFile)} is ${body.length} chars (max ${MAX_WAY_BODY})`);
    }
  }

  for (const [name, text] of handReferences) {
    if (text.length > MAX_WAY_REFERENCE) {
      errors.push(`skills/nexload/way/references/${name} is ${text.length} chars (max ${MAX_WAY_REFERENCE})`);
    }
  }
}

if (errors.length > 0) {
  process.stderr.write(`Skill check failed with ${errors.length} problem(s):\n`);

  for (const error of errors) {
    process.stderr.write(`  - ${error}\n`);
  }

  process.exit(1);
}

process.stdout.write(`Skill check passed: ${skills.length} skills, ${usages.length} package references.\n`);
