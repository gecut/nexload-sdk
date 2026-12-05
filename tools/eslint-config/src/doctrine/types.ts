/** Two-letter rule category from the nexload coding rules draft. */
export type RuleCategory =
  | "AP"
  | "AS"
  | "CD"
  | "ER"
  | "FA"
  | "LG"
  | "NM"
  | "PK"
  | "PL"
  | "PM"
  | "RE"
  | "SC"
  | "ST"
  | "TH"
  | "TS"
  | "TY"
  | "UI";

/** Reference file under `skills/nexload-way/references/` that explains a rule. */
export type ReferenceFile =
  | "boundaries.md"
  | "errors-async.md"
  | "ladder.md"
  | "naming.md"
  | "patterns.md"
  | "principles.md"
  | "react.md"
  | "roles.md"
  | "structure.md"
  | "testing.md";

/** What enforces a rule: an ESLint rule, the skill text, review, or another skill. */
export type Enforcement =
  | "eslint:nexload/file-role"
  | "eslint:nexload/import-boundary"
  | "eslint:nexload/local-unit-size"
  | "eslint:no-restricted-syntax"
  | "review"
  | "skill"
  | `route:${string}`;

export interface DoctrineRule {
  id: string;
  titleEn: string;
  fixHint: string;
  severity: "error" | "warn";
  enforcedBy: Enforcement;
  /** `null` only when `enforcedBy` is `route:*`. */
  reference: ReferenceFile | null;
  /** `true` when a hand-written reference must explain the rule. */
  prose: boolean;
  /** `"recommendation"` when the draft marks the rule as advisory, else `"rule"`. */
  level: "recommendation" | "rule";
}

export interface RoleSpec {
  role: string;
  ext: readonly ("ts" | "tsx")[];
  meaning: string;
  folders: string;
  example: string;
  symbol: string;
}

export interface DoctrineManifest {
  version: 1;
  roles: readonly RoleSpec[];
  runtimeMarkers: readonly ["server", "client"];
  testMarkers: readonly ["integration", "e2e"];
  abbreviations: readonly ["comp", "util"];
  srcRoots: readonly string[];
  sharedDirs: readonly string[];
  exemptBasenames: readonly string[];
  /** Directories relative to `src/` whose files are exempt from the name pattern. */
  exemptDirs: readonly string[];
  /** ESLint globs where a framework or tool requires a default export. */
  defaultExportAllowed: readonly string[];
  thresholds: { localUnitMaxLines: 15; fileMaxLines: 250 };
  rules: readonly DoctrineRule[];
}

export interface Violation {
  ruleId: string;
  message: string;
  file: string;
  line?: number;
}
