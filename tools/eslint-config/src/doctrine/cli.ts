#!/usr/bin/env node
import { spawnSync } from "node:child_process";
import { existsSync } from "node:fs";
import { isAbsolute, join, relative } from "node:path";

import { checkPath, suggestName } from "./check.js";
import { manifest } from "./manifest.js";

const USAGE = [
  "usage: nexload-doctrine <command>",
  "  names <path...>                    check file names",
  "  suggest <path> --kind <role>       suggest file name and symbol",
  "  verify [--base <ref>]              check changed files, eslint and enola",
  "",
].join("\n");

interface EslintMessage {
  column?: number;
  line?: number;
  message: string;
  severity: number;
}

interface EslintFileResult {
  filePath: string;
  messages: EslintMessage[];
}

function out(text: string): void {
  process.stdout.write(`${text}\n`);
}

function err(text: string): void {
  process.stderr.write(`${text}\n`);
}

function usageError(): number {
  process.stderr.write(USAGE);

  return 2;
}

function runNames(paths: string[]): number {
  const cwd = process.cwd();
  let violations = 0;

  for (const path of paths) {
    for (const violation of checkPath(path, cwd)) {
      out(`${path}: ${violation.message}`);
      violations += 1;
    }
  }

  return violations > 0 ? 1 : 0;
}

function runSuggest(args: string[]): number {
  const kindIndex = args.indexOf("--kind");
  const kind = kindIndex === -1 ? undefined : args[kindIndex + 1];
  const path = args.find(
    (arg, index) => !arg.startsWith("--") && index !== kindIndex + 1,
  );

  if (path === undefined || kind === undefined) {
    err("suggest: need <path> and --kind <role>");

    return 2;
  }

  const roles = manifest.roles.map((spec) => spec.role);

  if (!roles.includes(kind)) {
    err(`suggest: unknown role "${kind}"; known roles: ${roles.join(", ")}`);

    return 2;
  }

  let suggestion: { file: string; symbol: string };

  try {
    suggestion = suggestName(path, kind);
  } catch (error) {
    err(`suggest: ${error instanceof Error ? error.message : String(error)}`);

    return 2;
  }

  out(`file: ${suggestion.file}`);
  out(`symbol: ${suggestion.symbol}`);

  return 0;
}

function git(args: string[]): { status: number; stderr: string; stdout: string } {
  const result = spawnSync("git", args, { encoding: "utf8" });

  return {
    status: result.status ?? 2,
    stderr: result.stderr,
    stdout: result.stdout,
  };
}

/**
 * Runs a git command that lists paths and returns them; throws on a non-zero
 * exit. With `-z` git prints each path as it is, without quotes or escapes.
 */
function gitPaths(args: string[]): string[] {
  const result = git([...args, "-z"]);

  if (result.status !== 0) {
    throw new Error(
      `git ${args.join(" ")} failed: ${result.stderr.trim() || `exit ${String(result.status)}`}`,
    );
  }

  return result.stdout.split("\0").filter((path) => path.length > 0);
}

function lines(text: string): string[] {
  return text.split("\n").filter((line) => line.length > 0);
}

/**
 * Lists changed .ts/.tsx files relative to cwd. `--relative` keeps git paths
 * cwd-relative, so they are correct to pass to checkPath and eslint. A file that
 * the working tree no longer has is left out: ESLint fails on a missing path.
 */
function changedFiles(base: string | undefined): string[] {
  const hasHead = git(["rev-parse", "--verify", "--quiet", "HEAD"]).status === 0;
  const found = new Set<string>();
  const filter = "--diff-filter=ACMR";

  if (hasHead) {
    const range = base === undefined ? "HEAD" : `${base}...HEAD`;

    for (const file of gitPaths(["diff", "--name-only", "--relative", filter, range])) {
      found.add(file);
    }

    if (base !== undefined) {
      for (const file of gitPaths(["diff", "--name-only", "--relative", filter, "HEAD"])) {
        found.add(file);
      }
    }
  } else {
    for (const file of gitPaths(["diff", "--name-only", "--relative", filter, "--cached"])) {
      found.add(file);
    }
  }

  for (const file of gitPaths(["ls-files", "--others", "--exclude-standard"])) {
    found.add(file);
  }

  return [...found]
    .filter((file) => /\.tsx?$/.test(file) && existsSync(file))
    .sort();
}

const DOCTRINE_ID = /^\[([A-Z]{2}-\d{2})\]/;

/** Key that identifies one doctrine finding on one file, for deduplication. */
function findingKey(file: string, ruleId: string): string {
  return `${file}\u0000${ruleId}`;
}

/** Finds the installed ESLint bin; on Windows npm and pnpm install `eslint.cmd`. */
function findEslint(): string | undefined {
  const binDir = join(process.cwd(), "node_modules", ".bin");
  const names =
    process.platform === "win32" ? ["eslint.cmd", "eslint"] : ["eslint"];

  return names.map((name) => join(binDir, name)).find((bin) => existsSync(bin));
}

function spawnEslint(bin: string, files: string[]) {
  const args = ["--format", "json", ...files];
  const options = {
    cwd: process.cwd(),
    encoding: "utf8" as const,
    maxBuffer: 64 * 1024 * 1024,
  };

  // A .cmd shim only runs through the shell; quote each argument for cmd.exe.
  return bin.endsWith(".cmd")
    ? spawnSync(`"${bin}"`, args.map((arg) => `"${arg}"`), {
        ...options,
        shell: true,
      })
    : spawnSync(bin, args, options);
}

/** First stderr line that says what failed, skipping ESLint's crash banner. */
function failureLine(stderr: string): string | undefined {
  const found = lines(stderr)
    .map((line) => line.trim())
    .filter((line) => line.length > 0);

  return (
    found.find(
      (line) => !line.startsWith("Oops!") && !/^ESLint: \d/.test(line),
    ) ?? found[0]
  );
}

function parseEslint(stdout: string): EslintFileResult[] | undefined {
  try {
    const parsed: unknown = JSON.parse(stdout);

    return Array.isArray(parsed) ? (parsed as EslintFileResult[]) : undefined;
  } catch {
    return undefined;
  }
}

/**
 * Runs the installed ESLint on `files`. A finding already reported by the name
 * check (same file and rule ID, from the doctrine `file-role` rule) is skipped.
 * An ESLint crash or unparsable output counts as one failure.
 */
function runEslint(
  files: string[],
  notRun: string[],
  reported: ReadonlySet<string>,
): { violations: number } {
  const bin = findEslint();

  if (bin === undefined) {
    out("eslint: not run (not installed)");
    notRun.push("eslint");

    return { violations: 0 };
  }

  const result = spawnEslint(bin, files);
  const parsed =
    result.status === 0 || result.status === 1
      ? parseEslint(result.stdout)
      : undefined;

  if (parsed === undefined) {
    const reason = failureLine(result.stderr) ?? result.error?.message;

    out(`eslint: failed (eslint exit ${String(result.status ?? "unknown")})`);

    if (reason !== undefined) out(`  ${reason}`);

    return { violations: 1 };
  }

  let violations = 0;

  for (const file of parsed) {
    const name = (
      isAbsolute(file.filePath)
        ? relative(process.cwd(), file.filePath)
        : file.filePath
    ).replaceAll("\\", "/");

    for (const message of file.messages) {
      const id = DOCTRINE_ID.exec(message.message)?.[1];

      if (id !== undefined && reported.has(findingKey(name, id))) continue;

      out(
        `${name}:${String(message.line ?? 0)}:${String(message.column ?? 0)}: ${message.message}`,
      );

      if (message.severity === 2) {
        violations += 1;
      }
    }
  }

  return { violations };
}

function runEnola(notRun: string[]): { violations: number } {
  const result = spawnSync("enola", ["check"], {
    cwd: process.cwd(),
    encoding: "utf8",
    timeout: 120_000,
  });

  if (result.error !== undefined) {
    const reason =
      "code" in result.error && result.error.code === "ENOENT"
        ? "not on PATH"
        : result.error.message;

    out(`enola: not run (${reason})`);
    notRun.push("enola");

    return { violations: 0 };
  }

  const status = result.status ?? 2;

  if (status === 0 || status === 1) {
    const text = `${result.stdout}${result.stderr}`.trim();

    out(`enola: check exit ${String(status)}${text.length > 0 ? `\n${text}` : ""}`);

    return { violations: status === 1 ? 1 : 0 };
  }

  out(`enola: not run (enola check exit ${String(status)})`);
  notRun.push("enola");

  return { violations: 0 };
}

function runVerify(args: string[]): number {
  const baseIndex = args.indexOf("--base");
  const base = baseIndex === -1 ? undefined : args[baseIndex + 1];

  if (baseIndex !== -1 && base === undefined) {
    err("verify: --base needs a ref");

    return 2;
  }

  if (git(["rev-parse", "--is-inside-work-tree"]).status !== 0) {
    err("not a git repository");

    return 2;
  }

  let files: string[];

  try {
    files = changedFiles(base);
  } catch (error) {
    err(error instanceof Error ? error.message : String(error));

    return 2;
  }

  if (files.length === 0) {
    out("no changed files");

    return 0;
  }

  const notRun: string[] = [];
  const reported = new Set<string>();
  const cwd = process.cwd();
  let violations = 0;

  for (const file of files) {
    for (const violation of checkPath(file, cwd)) {
      out(`${file}: ${violation.message}`);
      reported.add(findingKey(file, violation.ruleId));
      violations += 1;
    }
  }

  violations += runEslint(files, notRun, reported).violations;
  violations += runEnola(notRun).violations;

  out(
    `verify: ${String(violations)} violation(s); not run: ${notRun.length > 0 ? notRun.join(", ") : "none"}`,
  );

  return violations > 0 ? 1 : 0;
}

function main(argv: string[]): number {
  const [command, ...rest] = argv;

  switch (command) {
    case "names":
      return rest.length === 0 ? usageError() : runNames(rest);
    case "suggest":
      return runSuggest(rest);
    case "verify":
      return runVerify(rest);
    default:
      return usageError();
  }
}

process.exitCode = main(process.argv.slice(2));
