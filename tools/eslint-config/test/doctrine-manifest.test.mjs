import assert from "node:assert/strict";
import { test } from "node:test";

import { formatMessage, getRule, manifest } from "../dist/doctrine/index.js";

const ID_PATTERN =
  /^(TH|ST|CD|NM|TY|PM|ER|AS|AP|SC|LG|PK|TS|RE|UI|PL|FA)-\d{2}$/;

const EXPECTED_CATEGORY_COUNTS = {
  TH: 10,
  ST: 14,
  CD: 8,
  NM: 7,
  TY: 7,
  PM: 8,
  ER: 6,
  AS: 6,
  AP: 6,
  SC: 7,
  LG: 5,
  PK: 6,
  TS: 7,
  RE: 7,
  UI: 6,
  PL: 9,
  FA: 4,
};

const EXPECTED_ROLES = [
  "page",
  "layout",
  "skeleton",
  "comp",
  "hook",
  "provider",
  "util",
  "schema",
  "adapter",
  "service",
  "router",
  "mapper",
  "dto",
  "contract",
  "entity",
  "collection",
  "global",
  "before-validate",
  "before-change",
  "after-change",
  "after-read",
  "after-delete",
  "access",
  "operations",
  "job",
  "endpoint",
  "types",
  "constants",
  "errors",
];

const TSX_ROLES = new Set(["page", "layout", "skeleton", "comp", "provider"]);

test("manifest has exactly 123 unique, well-formed rule IDs", () => {
  assert.equal(manifest.rules.length, 123);
  const ids = manifest.rules.map((rule) => rule.id);
  assert.equal(new Set(ids).size, ids.length);
  for (const id of ids) {
    assert.match(id, ID_PATTERN);
  }
});

test("rule counts per category match the draft", () => {
  const counts = {};
  for (const rule of manifest.rules) {
    const category = rule.id.slice(0, 2);
    counts[category] = (counts[category] ?? 0) + 1;
  }
  assert.deepEqual(counts, EXPECTED_CATEGORY_COUNTS);
});

test("reference is null exactly when the rule is routed to another skill", () => {
  for (const rule of manifest.rules) {
    assert.equal(
      rule.reference === null,
      rule.enforcedBy.startsWith("route:"),
      `${rule.id}: reference=${rule.reference} enforcedBy=${rule.enforcedBy}`,
    );
  }
});

test("every rule has a one-line English title and fix hint of at most 90 chars", () => {
  for (const rule of manifest.rules) {
    for (const field of ["titleEn", "fixHint"]) {
      const value = rule[field];
      assert.ok(
        value.length > 0 && value.length <= 90,
        `${rule.id}.${field} length ${value.length}`,
      );
      assert.doesNotMatch(value, /\n/, `${rule.id}.${field} is multi-line`);
      assert.doesNotMatch(value, /[؀-ۿ]/, `${rule.id}.${field} is not English`);
    }
  }
});

test("roles are unique, kebab-case and exactly the 29 table roles", () => {
  const names = manifest.roles.map((role) => role.role);
  assert.equal(new Set(names).size, names.length);
  for (const name of names) {
    assert.match(name, /^[a-z]+(-[a-z]+)*$/);
  }
  assert.deepEqual([...names].sort(), [...EXPECTED_ROLES].sort());
});

test("role extensions are tsx for React roles and ts otherwise", () => {
  for (const role of manifest.roles) {
    const expected = TSX_ROLES.has(role.role) ? ["tsx"] : ["ts"];
    assert.deepEqual([...role.ext], expected, role.role);
  }
});

test("abbreviations are role names", () => {
  const names = new Set(manifest.roles.map((role) => role.role));
  for (const abbreviation of manifest.abbreviations) {
    assert.ok(names.has(abbreviation), abbreviation);
  }
});

test("thresholds match D-18", () => {
  assert.deepEqual(
    { ...manifest.thresholds },
    { localUnitMaxLines: 15, fileMaxLines: 250 },
  );
});

test("formatMessage points a skill rule at its reference file", () => {
  assert.match(
    formatMessage("ST-06"),
    /^\[ST-06\] .+; fix: .+ -> references\/roles\.md$/,
  );
});

test("formatMessage points a routed rule at its skill", () => {
  assert.ok(formatMessage("LG-01").endsWith("-> skill logger"));
});

test("formatMessage keeps the format when a detail is given", () => {
  assert.match(
    formatMessage("CD-08", "file over 250 lines"),
    /^\[CD-08\] .+file over 250 lines.*; fix: .+ -> references\/ladder\.md$/,
  );
});

test("getRule throws on an unknown ID", () => {
  assert.throws(() => getRule("XX-99"));
});

const RECOMMENDATION_IDS = [
  "ER-02",
  "NM-01",
  "NM-02",
  "NM-03",
  "NM-04",
  "PM-04",
  "PM-05",
  "PM-06",
  "PM-08",
  "RE-07",
  "SC-06",
  "ST-08",
  "ST-10",
  "ST-11",
  "ST-12",
  "TH-05",
  "TS-04",
  "TS-05",
  "TY-03",
  "TY-04",
  "UI-01",
];

test("level is recommendation exactly for the draft's advisory rules", () => {
  const recommendations = manifest.rules
    .filter((rule) => rule.level === "recommendation")
    .map((rule) => rule.id)
    .sort();
  assert.deepEqual(recommendations, RECOMMENDATION_IDS);
  for (const rule of manifest.rules) {
    assert.ok(["rule", "recommendation"].includes(rule.level), rule.id);
  }
});

const LINT_ENFORCED = {
  "ST-01": ["eslint:nexload/file-role", "error", false],
  "ST-06": ["eslint:nexload/file-role", "error", false],
  "ST-07": ["eslint:nexload/file-role", "error", false],
  "ST-10": ["eslint:nexload/file-role", "error", false],
  "ST-11": ["eslint:nexload/file-role", "error", false],
  "ST-04": ["eslint:nexload/import-boundary", "error", false],
  "ST-05": ["eslint:nexload/import-boundary", "error", false],
  "ST-13": ["eslint:nexload/import-boundary", "error", false],
  "NM-06": ["eslint:no-restricted-syntax", "error", true],
  "PM-01": ["eslint:no-restricted-syntax", "error", true],
  "CD-08": ["eslint:nexload/local-unit-size", "warn", true],
};

const ROUTES = {
  LG: "route:logger",
  FA: "route:persian",
  PL: "route:payload-feature-workflow",
  PK: "route:nexload-package",
  UI: "route:nexload-design",
};

function expectedReference(id) {
  const category = id.slice(0, 2);
  const number = Number(id.slice(3));
  if (category in ROUTES) return null;
  if (id === "ST-06" || id === "ST-07") return "roles.md";
  if (id === "ST-10" || category === "TS") return "testing.md";
  if (category === "ST") return "structure.md";
  if (id === "CD-08" || id === "RE-07") return "ladder.md";
  if (category === "TH" || (category === "CD" && number <= 7))
    return "principles.md";
  if (category === "NM") return "naming.md";
  if (["TY", "AP", "SC"].includes(category)) return "boundaries.md";
  if (category === "ER" || category === "AS") return "errors-async.md";
  if (category === "PM") return "patterns.md";
  if (category === "RE" && number <= 6) return "react.md";
  throw new Error(`no expected reference for ${id}`);
}

test("enforcement, severity, prose and reference match the brief's tables", () => {
  for (const rule of manifest.rules) {
    const route = ROUTES[rule.id.slice(0, 2)];
    if (route !== undefined) {
      assert.equal(rule.enforcedBy, route, rule.id);
    } else {
      const [enforcedBy, severity, prose] = LINT_ENFORCED[rule.id] ?? [
        "skill",
        "error",
        true,
      ];
      assert.deepEqual(
        {
          enforcedBy: rule.enforcedBy,
          severity: rule.severity,
          prose: rule.prose,
        },
        { enforcedBy, severity, prose },
        rule.id,
      );
    }
    assert.equal(rule.reference, expectedReference(rule.id), rule.id);
  }
  const lintIds = manifest.rules
    .filter((rule) => rule.enforcedBy.startsWith("eslint:"))
    .map((rule) => rule.id);
  assert.deepEqual(lintIds.sort(), Object.keys(LINT_ENFORCED).sort());
});

test("CD-08 fix hint covers the 250-line file case", () => {
  assert.match(getRule("CD-08").fixHint, /250/);
});
