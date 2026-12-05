import { posix } from "node:path";

import type { Violation } from "./types.js";

import { manifest } from "./manifest.js";
import { formatMessage } from "./message.js";

export interface ParsedName {
  ext: "ts" | "tsx";
  private: boolean;
  role: string;
  runtime?: "client" | "server";
  test?: "e2e" | "integration" | "unit";
  what: string;
}

const KEBAB = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const ROLE_NAMES = new Set(manifest.roles.map((spec) => spec.role));
const SYNONYMS: Readonly<Record<string, string>> = {
  component: "comp",
  const: "constants",
  helper: "util",
  helpers: "util",
  spec: "test",
  svc: "service",
  utils: "util",
  view: "page",
};
const CONFIG_FILE = /\.config\.(?:ts|mts|js|mjs)$/;
const BANNED_STEMS = new Set(["common", "helpers", "utils"]);

/** Parses `[_]<what>.<role>[.client|.server][.[integration|e2e.]test].<ts|tsx>`. */
export function parseFileName(basename: string): ParsedName | null {
  const parsed = splitName(basename);

  return parsed !== null && parsed.kind === "ok" ? parsed.name : null;
}

type Split =
  | { kind: "no-role" }
  | { kind: "ok"; name: ParsedName }
  | { kind: "unknown-role"; role: string };

function splitName(basename: string): Split | null {
  const isPrivate = basename.startsWith("_");
  const parts = (isPrivate ? basename.slice(1) : basename).split(".");
  const ext = parts.pop();

  if (ext !== "ts" && ext !== "tsx") return null;

  let test: ParsedName["test"];
  let runtime: ParsedName["runtime"];

  if (parts.at(-1) === "test") {
    parts.pop();
    test = "unit";
    const marker = parts.at(-1);

    if (marker === "integration" || marker === "e2e") {
      parts.pop();
      test = marker;
    }
  }

  const last = parts.at(-1);

  if (last === "server" || last === "client") {
    parts.pop();
    runtime = last;
  }

  const what = parts[0];

  if (parts.length === 1) return { kind: "no-role" };

  if (parts.length !== 2 || what === undefined || !KEBAB.test(what)) {
    return null;
  }

  const role = parts[1] ?? "";

  if (!ROLE_NAMES.has(role)) return { kind: "unknown-role", role };

  return {
    kind: "ok",
    name: {
      ext,
      private: isPrivate,
      role,
      what,
      ...(runtime === undefined ? {} : { runtime }),
      ...(test === undefined ? {} : { test }),
    },
  };
}

function normalize(filePath: string): string {
  return filePath.replaceAll("\\", "/");
}

/** Finds the nearest ancestor `src` directory: its index among the dir segments. */
function findSrc(segments: readonly string[]): number {
  return segments.slice(0, -1).lastIndexOf("src");
}

function singular(name: string): string {
  if (name.endsWith("ies")) return `${name.slice(0, -3)}y`;
  if (/(?:ss|x|ch|sh)es$/.test(name)) return name.slice(0, -2);
  if (name.endsWith("s")) return name.slice(0, -1);

  return name;
}

function violation(
  file: string,
  ruleId: string,
  detail?: string,
): Violation {
  return { file, message: formatMessage(ruleId, detail), ruleId };
}

function isExemptFile(basename: string): boolean {
  return (
    manifest.exemptBasenames.includes(basename) ||
    basename.endsWith(".d.ts") ||
    CONFIG_FILE.test(basename)
  );
}

/** Checks a file path against the doctrine structure and naming rules. */
export function checkPath(filePath: string): Violation[] {
  const file = normalize(filePath);
  const segments = file.split("/");
  const srcIndex = findSrc(segments);

  if (srcIndex === -1) return [];

  const basename = segments.at(-1) ?? "";
  const inner = segments.slice(srcIndex + 1, -1);
  const out: Violation[] = [];

  if (inner.length === 0) {
    if (!manifest.exemptBasenames.includes(basename)) {
      out.push(violation(filePath, "ST-01"));
    }

    return out;
  }

  const [root, second] = inner;

  if (root === undefined || !manifest.srcRoots.includes(root)) {
    out.push(violation(filePath, "ST-01"));
  }

  if (inner.includes("__tests__") || inner.includes("tests")) {
    out.push(violation(filePath, "ST-10"));
  }

  if (
    root === "shared" &&
    second !== undefined &&
    !manifest.sharedDirs.includes(second)
  ) {
    out.push(violation(filePath, "ST-11", `shared/${second}`));
  }

  if (
    (root !== undefined && manifest.exemptDirs.includes(root)) ||
    isExemptFile(basename)
  ) {
    return out;
  }

  const stem = basename.split(".")[0] ?? "";

  if (BANNED_STEMS.has(stem)) {
    out.push(violation(filePath, "ST-11", stem));

    return out;
  }

  if (!/\.tsx?$/.test(basename)) return out;

  const split = splitName(basename);

  if (split === null || split.kind === "no-role") {
    out.push(violation(filePath, "ST-06"));

    return out;
  }

  if (split.kind === "unknown-role") {
    const replacement = SYNONYMS[split.role];

    out.push(
      violation(
        filePath,
        "ST-07",
        replacement === undefined
          ? split.role
          : `${split.role} -> ${replacement}`,
      ),
    );

    return out;
  }

  if (root === "modules" && second !== undefined && inner.length >= 1) {
    const { what } = split.name;
    const one = singular(second);

    if (what.startsWith(`${second}-`) || what.startsWith(`${one}-`)) {
      out.push(violation(filePath, "ST-06", `repeats folder ${second}`));
    }
  }

  return out;
}

interface Located {
  appRoot: string;
  parts: string[];
  srcDir: string;
}

function locateImporter(importer: string): Located | null {
  const segments = importer.split("/");
  const srcIndex = findSrc(segments);

  if (srcIndex === -1) return null;

  const srcDir = segments.slice(0, srcIndex + 1).join("/");

  return {
    appRoot: segments.slice(0, srcIndex).join("/") || ".",
    parts: segments.slice(srcIndex + 1),
    srcDir,
  };
}

function resolveTarget(
  importer: string,
  located: Located,
  specifier: string,
): string | null {
  if (specifier.startsWith("./") || specifier.startsWith("../")) {
    return posix.join(posix.dirname(importer), specifier);
  }

  if (specifier.startsWith("@/") || specifier.startsWith("~/")) {
    return posix.join(located.srcDir, specifier.slice(2));
  }

  return null;
}

function moduleOf(parts: readonly string[]): string | undefined {
  return parts[0] === "modules" ? parts[1] : undefined;
}

/** Checks an import from `importerFile` against module and layer boundaries. */
export function checkImport(
  importerFile: string,
  specifier: string,
): Violation[] {
  const importer = normalize(importerFile);
  const located = locateImporter(importer);

  if (located === null) return [];

  const target = resolveTarget(importer, located, specifier);

  if (target === null) return [];

  const escaped = posix.relative(located.appRoot, target).startsWith("..");

  if (escaped) {
    return [violation(importerFile, "ST-13", `${specifier} leaves the app`)];
  }

  const targetParts = posix.relative(located.srcDir, target).split("/");
  const importerParts = located.parts;
  const importerRoot = importerParts[0];
  const targetRoot = targetParts[0];

  if (
    (importerRoot === "shared" && targetRoot === "modules") ||
    ((importerRoot === "modules" || importerRoot === "shared") &&
      (targetRoot === "app" || targetRoot === "routes"))
  ) {
    return [
      violation(importerFile, "ST-13", `${importerRoot} -> ${targetRoot}`),
    ];
  }

  const importerModule = moduleOf(importerParts);
  const targetModule = moduleOf(targetParts);
  const isPrivate = (targetParts.at(-1) ?? "").startsWith("_");

  if (isPrivate) {
    const crossModule =
      targetModule !== undefined && targetModule !== importerModule;
    const outsideModule =
      importerModule !== undefined && targetModule !== importerModule;

    if (crossModule || outsideModule) {
      return [violation(importerFile, "ST-05", specifier)];
    }
  }

  if (targetModule !== undefined && targetModule !== importerModule) {
    const rest = targetParts.slice(2);

    if (rest.length > 0 && !(rest.length === 1 && rest[0] === "index")) {
      return [violation(importerFile, "ST-04", specifier)];
    }
  }

  return [];
}

function words(value: string): string[] {
  return value
    .replaceAll(/([a-z0-9])([A-Z])/g, "$1 $2")
    .split(/[^A-Za-z0-9]+/)
    .filter((word) => word !== "")
    .map((word) => word.toLowerCase());
}

function pascal(value: string): string {
  return words(value)
    .map((word) => word.charAt(0).toUpperCase() + word.slice(1))
    .join("");
}

function camel(value: string): string {
  const result = pascal(value);

  return result.charAt(0).toLowerCase() + result.slice(1);
}

const PASCAL_ROLES_WITH_SUFFIX = new Set([
  "layout",
  "page",
  "provider",
  "skeleton",
]);

/** Suggests the doctrine file name and export symbol for a file in a role. */
export function suggestName(
  filePath: string,
  role: string,
): { file: string; symbol: string } {
  const file = normalize(filePath);
  const dir = posix.dirname(file);
  const basename = posix.basename(file);
  const isPrivate = basename.startsWith("_");
  const ext = basename.endsWith(".tsx") ? "tsx" : "ts";
  const stem = (isPrivate ? basename.slice(1) : basename).split(".")[0] ?? "";
  const segments = dir.split("/");
  const modulesIndex = segments.lastIndexOf("modules");
  const folder =
    modulesIndex !== -1 && segments[modulesIndex + 1] !== undefined
      ? (segments[modulesIndex + 1] ?? "")
      : (segments.at(-1) ?? "");
  const one = singular(folder);

  let what = words(stem).join("-");

  for (const prefix of [`${folder}-`, `${one}-`]) {
    if (what.startsWith(prefix) && what.length > prefix.length) {
      what = what.slice(prefix.length);
      break;
    }
  }

  const base = what === one ? what : `${one}-${what}`;
  let symbol: string;

  if (role === "hook") symbol = `use${pascal(base)}`;
  else if (role === "comp") symbol = pascal(base);
  else if (PASCAL_ROLES_WITH_SUFFIX.has(role)) symbol = pascal(`${base}-${role}`);
  else symbol = camel(`${what}-${role}`);

  const name = `${isPrivate ? "_" : ""}${what}.${role}.${ext}`;

  return {
    file: dir === "." ? name : `${dir}/${name}`,
    symbol,
  };
}
