// Shared helpers for the skill scripts: repository discovery, skill listing,
// frontmatter parsing and workspace package lookup. No third-party dependencies.
import fs from "node:fs";
import path from "node:path";

/** Walk up from `start` until the directory that holds pnpm-workspace.yaml. */
export function findRepoRoot(start = process.cwd()) {
  let dir = path.resolve(start);

  while (!fs.existsSync(path.join(dir, "pnpm-workspace.yaml"))) {
    const parent = path.dirname(dir);

    if (parent === dir) {
      throw new Error(`pnpm-workspace.yaml not found above ${start}`);
    }

    dir = parent;
  }

  return dir;
}

function parseScalar(raw) {
  const value = raw.trim();

  if (value.startsWith('"')) {
    return JSON.parse(value);
  }

  if (value.startsWith("'")) {
    return value.slice(1, -1).replaceAll("''", "'");
  }

  return value;
}

/**
 * Parse the YAML frontmatter subset used by SKILL.md files: top-level scalars and
 * one level of nested string maps (for `metadata`).
 */
export function parseFrontmatter(text) {
  const lines = text.split("\n");

  if (lines[0].trim() !== "---") {
    return { data: undefined, body: text };
  }

  const end = lines.indexOf("---", 1);

  if (end === -1) {
    return { data: undefined, body: text };
  }

  const data = {};
  let currentMap;

  for (const line of lines.slice(1, end)) {
    if (line.trim() === "") {
      continue;
    }

    const nested = /^\s+([\w-]+):\s*(.*)$/.exec(line);

    if (nested && currentMap) {
      currentMap[nested[1]] = parseScalar(nested[2]);
      continue;
    }

    const top = /^([\w-]+):\s*(.*)$/.exec(line);

    if (!top) {
      throw new Error(`Unsupported frontmatter line: ${line}`);
    }

    if (top[2] === "") {
      currentMap = {};
      data[top[1]] = currentMap;
    } else {
      currentMap = undefined;
      data[top[1]] = parseScalar(top[2]);
    }
  }

  return { data, body: lines.slice(end + 1).join("\n") };
}

function walk(dir, predicate, out = []) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);

    if (entry.isDirectory()) {
      if (entry.name !== "node_modules" && entry.name !== "dist") {
        walk(full, predicate, out);
      }
    } else if (predicate(full)) {
      out.push(full);
    }
  }

  return out;
}

export { walk as walkFiles };

/** Every skill under skills/: its directory, parsed frontmatter and body. */
export function listSkills(root) {
  const skillsDir = path.join(root, "skills");

  return walk(skillsDir, (file) => path.basename(file) === "SKILL.md")
    .sort()
    .map((file) => {
      const text = fs.readFileSync(file, "utf8");
      const { data, body } = parseFrontmatter(text);
      const metadata = data?.metadata ?? {};

      return {
        dir: path.dirname(file),
        file,
        text,
        body,
        name: data?.name,
        description: data?.description,
        frontmatter: data,
        packages: metadata.package ? metadata.package.split(/\s+/) : [],
        audience: metadata.audience,
      };
    });
}

/** A skill ships inside its npm package(s) unless it is marked for maintainers. */
export function isShipped(skill) {
  return skill.packages.length > 0 && skill.audience !== "maintainer";
}

/** Map of workspace package name to { dir, manifest }. */
export function listWorkspacePackages(root) {
  const manifests = [
    ...walk(path.join(root, "packages"), (file) => path.basename(file) === "package.json"),
    ...walk(path.join(root, "tools"), (file) => path.basename(file) === "package.json"),
  ];
  const packages = new Map();

  for (const file of manifests) {
    const manifest = JSON.parse(fs.readFileSync(file, "utf8"));

    if (manifest.name) {
      packages.set(manifest.name, { dir: path.dirname(file), manifest });
    }
  }

  return packages;
}
