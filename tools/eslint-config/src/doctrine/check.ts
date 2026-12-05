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
const GENERATED_FILE = /\.(?:d|gen)\.ts$/;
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

/** Nouns with no separate plural form, such as Payload's `Media` collection. */
const UNCOUNTABLE = new Set([
  "analytics",
  "content",
  "data",
  "feedback",
  "information",
  "media",
  "metadata",
  "news",
  "series",
  "species",
]);

function singular(name: string): string {
  if (UNCOUNTABLE.has(name)) return name;
  if (/[^aeiou]ies$/.test(name)) return `${name.slice(0, -3)}y`;
  if (/(?:ss|x|z|ch|sh)es$/.test(name)) return name.slice(0, -2);
  if (/(?:ss|us|is)$/.test(name)) return name;
  if (name.endsWith("s")) return name.slice(0, -1);

  return name;
}

const ABSOLUTE = /^(?:\/|[A-Za-z]:\/)/;

/** Drops the `cwd` prefix of an absolute path so a `src` above the project is ignored. */
function relativize(file: string, cwd: string | undefined): string {
  if (cwd === undefined || !ABSOLUTE.test(file)) return file;

  const base = normalize(cwd).replace(/\/+$/, "");

  return file.startsWith(`${base}/`) ? file.slice(base.length + 1) : file;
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
    GENERATED_FILE.test(basename) ||
    CONFIG_FILE.test(basename)
  );
}

/**
 * Returns `true` when a file is exempt from the doctrine name and size rules:
 * an exempt basename (framework convention files), a declaration, generated or
 * config file, or a file under an exempt directory of `src/`.
 */
export function isExemptPath(filePath: string, cwd?: string): boolean {
  const segments = relativize(normalize(filePath), cwd).split("/");

  if (isExemptFile(segments.at(-1) ?? "")) return true;

  const srcIndex = findSrc(segments);
  const root = srcIndex === -1 ? undefined : segments[srcIndex + 1];

  return (
    root !== undefined &&
    srcIndex + 1 < segments.length - 1 &&
    manifest.exemptDirs.includes(root)
  );
}

/** Checks a file path against the doctrine structure and naming rules. */
export function checkPath(filePath: string, cwd?: string): Violation[] {
  const file = relativize(normalize(filePath), cwd);
  const segments = file.split("/");
  const srcIndex = findSrc(segments);

  if (srcIndex === -1) return [];

  const basename = segments.at(-1) ?? "";
  const inner = segments.slice(srcIndex + 1, -1);
  const out: Violation[] = [];

  if (inner.length === 0) {
    if (!isExemptFile(basename)) {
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

  if (root === "shared" && inner.length === 1) {
    out.push(violation(filePath, "ST-11", "file directly in shared"));
  } else if (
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

  const stem = (basename.split(".")[0] ?? "").replace(/^_/, "");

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

  if (root === "modules" && second !== undefined) {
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
  cwd?: string,
): Violation[] {
  const importer = relativize(normalize(importerFile), cwd);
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
    const entry = (rest[0] ?? "").replace(/\.(?:[cm]?js|tsx?|jsx)$/, "");

    if (rest.length > 1 || (rest.length === 1 && entry !== "index")) {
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

function pluralize(name: string): string {
  if (UNCOUNTABLE.has(name)) return name;
  if (/[^aeiou]y$/.test(name)) return `${name.slice(0, -1)}ies`;
  if (/(?:s|x|z|ch|sh)$/.test(name)) return `${name}es`;

  return `${name}s`;
}

/** Roles whose export is a verb-named function (role table: `formatSlug`). */
function isVerbRole(role: string): boolean {
  return role === "util" || role === "service" || /^(?:before|after)-/.test(role);
}

/** The role, its synonyms and their singular and plural forms. */
function roleWords(role: string): Set<string> {
  const names = [
    role,
    ...Object.keys(SYNONYMS).filter((name) => SYNONYMS[name] === role),
  ];

  return new Set(names.flatMap((name) => [name, singular(name), pluralize(name)]));
}

/**
 * Export symbol per role, following the role table's symbol column. Verb-named
 * roles get a `<verb><What>` hint: the verb depends on what the function does.
 */
function symbolFor(role: string, what: string, one: string): string {
  const prefixed = what === one || one === "" ? what : `${one}-${what}`;

  if (isVerbRole(role)) return `<verb>${pascal(what)}`;

  switch (role) {
    case "adapter":
      return `create${pascal(what)}Adapter`;
    case "collection":
      return pascal(pluralize(what));
    case "comp":
      return pascal(prefixed);
    case "dto":
      return `${pascal(what)}${pascal(one)}Dto`;
    case "errors":
      return `${pascal(what)}Error`;
    case "global":
      return pascal(what);
    case "hook":
      return `use${pascal(prefixed)}`;
    case "job":
      return camel(`${prefixed}-job`);
    case "endpoint":
      return camel(`${prefixed}-endpoint`);
    case "layout":
    case "page":
    case "provider":
    case "skeleton":
      return pascal(`${what}-${role}`);
    case "mapper":
      return `to${pascal(what)}Dto`;
    case "types":
      return `${pascal(prefixed)}Props`;
    default:
      return camel(`${what}-${role}`);
  }
}

/** Extension for the suggested name: the source one if the role allows it. */
function roleExt(role: string, sourceExt: "ts" | "tsx"): "ts" | "tsx" {
  const allowed = manifest.roles.find((spec) => spec.role === role)?.ext;

  return allowed === undefined || allowed.includes(sourceExt)
    ? sourceExt
    : (allowed[0] ?? sourceExt);
}

/** Pops the runtime and test markers off `parts`, in file-name order. */
function takeMarkers(parts: string[]): string[] {
  const suffix: string[] = [];

  if (parts.at(-1) === "test") {
    parts.pop();
    suffix.unshift("test");
    const marker = parts.at(-1);

    if (marker === "integration" || marker === "e2e") {
      parts.pop();
      suffix.unshift(marker);
    }
  }

  const runtime = parts.at(-1);

  if (parts.length > 1 && (runtime === "server" || runtime === "client")) {
    parts.pop();
    suffix.unshift(runtime);
  }

  return suffix;
}

/** Kebab-case `<what>` without a hook's `use` prefix or the folder prefix. */
function stripWhat(stem: string, role: string, folder: string): string {
  let whatWords = words(stem);

  if (whatWords[0] === "use" && whatWords.length > 1 && role === "hook") {
    whatWords = whatWords.slice(1);
  }

  const what = whatWords.join("-");
  const prefix = [`${folder}-`, `${singular(folder)}-`].find(
    (candidate) =>
      folder !== "" && what.startsWith(candidate) && what.length > candidate.length,
  );

  return prefix === undefined ? what : what.slice(prefix.length);
}

/** Resolves `<what>`: refuses junk-drawer stems, replaces a role-only name. */
function resolveWhat(what: string, role: string, one: string): string {
  if (BANNED_STEMS.has(what)) {
    throw new Error(
      `"${what}" is a junk-drawer name (ST-11); split the file by responsibility into one <what>.<role> file per concern`,
    );
  }

  let resolved = what;

  if (roleWords(role).has(what)) {
    if (one === "") {
      throw new Error(
        `"${what}" only repeats the role; name the file after what it holds, such as <what>.${role}.<ext>`,
      );
    }

    resolved = one;
  }

  return role === "collection" ? singular(resolved) : resolved;
}

/**
 * Suggests the doctrine file name and export symbol for a file in a role.
 *
 * @throws Error when the file name is a junk-drawer stem (`utils`, `helpers`,
 * `common`; the file must be split by responsibility) or names only the role
 * outside a module folder (no `<what>` can be derived).
 */
export function suggestName(
  filePath: string,
  role: string,
): { file: string; symbol: string } {
  const file = normalize(filePath);
  const dir = posix.dirname(file);
  const basename = posix.basename(file);
  const isPrivate = basename.startsWith("_");
  const parts = (isPrivate ? basename.slice(1) : basename).split(".");
  const ext = roleExt(role, parts.pop() === "tsx" ? "tsx" : "ts");
  const suffix = takeMarkers(parts);
  const segments = dir.split("/");
  const srcIndex = findSrc([...segments, ""]);
  const inner = srcIndex === -1 ? segments : segments.slice(srcIndex + 1);
  const folder = inner[0] === "modules" ? (inner[1] ?? "") : "";
  const one = singular(folder);
  const what = resolveWhat(stripWhat(parts[0] ?? "", role, folder), role, one);
  // Runtime marker precedes the test marker in the file name pattern.
  const marked = [role, ...suffix].join(".");
  const name = `${isPrivate ? "_" : ""}${what}.${marked}.${ext}`;

  return {
    file: dir === "." ? name : `${dir}/${name}`,
    symbol: symbolFor(role, what, one),
  };
}
