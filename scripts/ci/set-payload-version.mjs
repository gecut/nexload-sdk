#!/usr/bin/env node
/**
 * Puts one version of Payload and its official packages into the pnpm catalog, so that CI can run the suites on the
 * lowest peer and on the latest release. For CI only: it rewrites `pnpm-workspace.yaml`, and the lockfile no longer fits.
 *
 * Usage: node scripts/ci/set-payload-version.mjs <version|latest>
 */
import { readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

const EXACT_VERSION = /^\d+\.\d+\.\d+(?:-[\w.-]+)?$/u;
const PAYLOAD_ENTRY = /^(\s+(?:payload|(['"])@payloadcms\/[\w-]+\2):\s+)[^\s#]+/u;

/** The text of `pnpm-workspace.yaml` with `version` for each Payload package of the catalog. Nothing else changes. */
export function setPayloadVersion(workspaceYaml, version) {
  if (version !== "latest" && !EXACT_VERSION.test(version ?? "")) {
    throw new Error(`Expected an exact version or "latest", got ${JSON.stringify(version)}`);
  }

  let isCatalog = false;
  let changed = 0;
  const lines = workspaceYaml.split("\n").map((line) => {
    // A key at the start of a line opens the next block.
    if (/^[^\s#]/u.test(line)) isCatalog = /^catalog:\s*$/u.test(line);
    if (!isCatalog || !PAYLOAD_ENTRY.test(line)) return line;

    changed += 1;

    return line.replace(PAYLOAD_ENTRY, `$1${version}`);
  });

  if (changed === 0) throw new Error("pnpm-workspace.yaml has no Payload package in its catalog");

  return lines.join("\n");
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const file = new URL("../../pnpm-workspace.yaml", import.meta.url);

  writeFileSync(file, setPayloadVersion(readFileSync(file, "utf8"), process.argv[2]));
}
