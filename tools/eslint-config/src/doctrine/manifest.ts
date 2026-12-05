import type {
  DoctrineManifest,
  DoctrineRule,
  Enforcement,
  ReferenceFile,
  RoleSpec,
  RuleCategory,
} from "./types.js";

/**
 * Rule text from `docs/superpowers/specs/2026-12-05-nexload-coding-rules-draft.md`:
 * `[id, titleEn, fixHint]`, one English line each.
 */
const RULE_TEXT: readonly (readonly [
  id: string,
  titleEn: string,
  fixHint: string,
])[] = [
  [
    "TH-01",
    "Make the smallest correct change, only within the requested scope",
    "Drop unrequested pages, renames and abstractions; stop and re-scope if more is needed",
  ],
  [
    "TH-02",
    "Read before editing and pin current behavior",
    "Read the file, callers, types and tests; add a characterization test before refactoring",
  ],
  [
    "TH-03",
    "Code and runtime are the source of truth, not memory or docs",
    "Check source, tests and the installed version in the lockfile; state any uncertainty",
  ],
  [
    "TH-04",
    "Existing code is evidence, not a template",
    "Do not copy a legacy pattern; record the conflict and keep the task in scope",
  ],
  [
    "TH-05",
    "Change the real owner through its existing seam",
    "Change the owning module through its seam; do not copy its behavior into consumers",
  ],
  [
    "TH-06",
    "Complexity must pay for itself",
    "Add abstractions, stores, caches or retries only for a confirmed need (Now+1)",
  ],
  [
    "TH-07",
    "Fix the root cause, not the symptom",
    "Reproduce first, rule out rival causes, fix at the boundary where the contract breaks",
  ],
  [
    "TH-08",
    "Investigate and decide yourself; ask only about policy",
    "Decide routine details yourself; return business policy to the owner with a default",
  ],
  [
    "TH-09",
    "Never invent data or pass inference off as fact",
    "Use approved sources; separate facts, assumptions and unknowns; claim checks with evidence",
  ],
  [
    "TH-10",
    "Match rigor to reversibility",
    "Decide reversible choices fast; give one-way choices options, a pre-mortem and a rollback",
  ],

  [
    "ST-01",
    "src/ holds only the allowed root folders",
    "Move root folders into modules/<feature>/ or shared/; keep seed/ and scripts/ out of src/",
  ],
  [
    "ST-02",
    "Write feature code once, in a stack-independent module",
    "Put feature pages, components and logic in src/modules/<feature>/, not the framework tree",
  ],
  [
    "ST-03",
    "The framework tree only mounts",
    "Keep app/, routes/ and payload.config.ts as thin re-exports from the module index.ts",
  ],
  [
    "ST-04",
    "index.ts is the only public door of a module or package",
    "Import another module through its index.ts; inside a module import the owning file",
  ],
  [
    "ST-05",
    "A leading _ marks a module-private file",
    "Import _ files only from inside their own module; never export them from index.ts",
  ],
  [
    "ST-06",
    "File names follow [_]<what>.<role>[.server|.client].<ext>",
    "Rename to kebab-case <what>.<role>.<ext> and drop the folder name from <what>",
  ],
  [
    "ST-07",
    "File roles come from the closed role table",
    "Use a role from the table (only comp and util are abbreviated); add new roles there first",
  ],
  [
    "ST-08",
    "The runtime marker goes after the role in the file name",
    "Mark server-only files .server and browser-only files .client; keep 'use client' on leaves",
  ],
  [
    "ST-09",
    "The package root entry is server-safe",
    "Keep React, CSS and browser APIs out of src/index.ts; ship them via ./admin or ./client",
  ],
  [
    "ST-10",
    "Tests sit next to the code and repeat its full file name",
    "Name tests <file>.test.ts or <file>.integration.test.ts beside the file; no tests/ folder",
  ],
  [
    "ST-11",
    "Focused helpers, not a junk drawer",
    "Give each helper its own <what>.util.ts; put shared ones in shared/lib/, never utils.ts",
  ],
  [
    "ST-12",
    "Payload code lives inside the domain module",
    "Put collections, hooks, access and endpoints in modules/<domain>/; register via index.ts",
  ],
  [
    "ST-13",
    "Dependencies point one way",
    "Import only framework -> modules -> shared -> packages; break cycles at the real owner",
  ],
  [
    "ST-14",
    "Do not add extra layers or files",
    "Keep simple code together; give a file only to a component with its own state or contract",
  ],

  [
    "CD-01",
    "Every abstraction must pay for itself now (Now+1)",
    "Remove layers, wrappers or factories that serve no confirmed need today or the next step",
  ],
  [
    "CD-02",
    "One-way dependencies; policy separate from transport",
    "Keep core free of framework, adapter and transport imports; handlers only translate",
  ],
  [
    "CD-03",
    "One source of truth for each fact",
    "Define rules, config, schemas and types once and derive every other layer from them",
  ],
  [
    "CD-04",
    "Explicit dependencies and config, no mutable globals",
    "Pass dependencies and config via parameters or factories; never mutate caller config",
  ],
  [
    "CD-05",
    "Reuse first; change behavior only through public seams",
    "Prefer platform, owner seam, framework, then SDK; never patch package internals",
  ],
  [
    "CD-06",
    "Deep modules with one responsibility",
    "Extract only for understanding, ownership or real reuse; do not split simple code",
  ],
  [
    "CD-07",
    "Legacy code is evidence of behavior, not a design pattern",
    "Follow the rules in new code and report the legacy conflict; do not spread the pattern",
  ],
  [
    "CD-08",
    "Extracted code takes the lowest sufficient ladder step",
    "Inline, then local; use a _ file past 15 lines of own logic or in a 250+ line file",
  ],

  [
    "NM-01",
    "Domain names with consistent casing",
    "Use domain words; camelCase values and functions, PascalCase types and components",
  ],
  [
    "NM-02",
    "Honest names, no local abbreviations or repeated prefixes",
    "Spell names out (common acronyms only) and drop context prefixes the path already gives",
  ],
  [
    "NM-03",
    "Precise verbs for functions, predicates for booleans",
    "Name functions parse, resolve, load or save and booleans is, has, can or should",
  ],
  [
    "NM-04",
    "Put the unit and time kind in the name",
    "Suffix numbers with their unit (Ms, Count, Amount), instants with At, dates with Date",
  ],
  [
    "NM-05",
    "Exported symbol names make sense without their path",
    "Give the exported symbol its context (ProductCard, not Card) and keep it unique in the app",
  ],
  [
    "NM-06",
    "No default exports; the symbol name is the source of truth",
    "Use a named export and do not rename on import; default only in mount and config files",
  ],
  [
    "NM-07",
    "Stable, semantic machine-readable identifiers",
    "Keep IDs, titles and timestamps out of event names and codes; put dynamic values in fields",
  ],

  [
    "TY-01",
    "Trust boundary: accept unknown, parse once",
    "Type untrusted input as unknown and parse it once with a schema at the boundary",
  ],
  [
    "TY-02",
    "Do not hide missing modeling with any, ! or as",
    "Model the full union and narrow it; keep unavoidable assertions in a documented adapter",
  ],
  [
    "TY-03",
    "Derive types from the canonical source; do not copy them",
    "Infer types from schemas, const arrays or generated types instead of hand-written copies",
  ],
  [
    "TY-04",
    "Make impossible states unrepresentable",
    "Model exclusive states as a discriminated union on status, kind or ok, not booleans",
  ],
  [
    "TY-05",
    "Unknown values are null, not zero or an empty string",
    "Use null for unknown; keep required (field present) separate from nullable",
  ],
  [
    "TY-06",
    "Store raw canonical values; format only at the boundary",
    "Store money as integer minor units with a unit and IDs as digit strings; format at output",
  ],
  [
    "TY-07",
    "Time: instants with an explicit timezone, calendars only for display",
    "Accept times with a timezone, store UTC ISO, use Jalali only for input and display",
  ],

  [
    "PM-01",
    "Branch on a union only with match().exhaustive()",
    "Replace switch or if/else chains on the value with match(value).with(...).exhaustive()",
  ],
  [
    "PM-02",
    ".exhaustive() by default; .otherwise() only for open input",
    "Use .exhaustive() on closed unions; justify each .otherwise() with a comment",
  ],
  [
    "PM-03",
    "Do not use match for a simple boolean condition",
    "Use a plain if, guard or early return for a single condition",
  ],
  [
    "PM-04",
    "State transition tables use match on a tuple",
    "Write transitions as match([state, event]) and reject illegal ones explicitly",
  ],
  [
    "PM-05",
    "Render by status with match, not && chains",
    "Render each status of a union through match(...).exhaustive() instead of {x && ...}",
  ],
  [
    "PM-06",
    "Consume result unions with match",
    "Handle every declared error code of a result union in its own match branch",
  ],
  [
    "PM-07",
    "ts-pattern does not replace Zod",
    "Parse untrusted input with Zod first; use match and isMatching only on trusted types",
  ],
  [
    "PM-08",
    "Use P.union and P.select instead of repeated handlers",
    "Merge same-behavior cases with P.union, extract values with P.select, keep handlers short",
  ],

  [
    "ER-01",
    "Catch errors only where you can act; never swallow them",
    "Let errors propagate with cause unless this boundary can recover, translate or enrich",
  ],
  [
    "ER-02",
    "Return expected outcomes as values, not exceptions",
    "Return null, a result union or [err, data] with a stable code; throw only the unexpected",
  ],
  [
    "ER-03",
    "Fail fast on invalid configuration",
    "Reject invalid config at startup with a specific error; never warn and continue",
  ],
  [
    "ER-04",
    "Error contract: stable code and bounded body",
    "Give each declared error an UPPER_SNAKE_CASE code, a fixed status and a public message",
  ],
  [
    "ER-05",
    "External calls: timeout, cancellation and bounded retry",
    "Add a timeout, pass the AbortSignal, retry only idempotent work with backoff and jitter",
  ],
  [
    "ER-06",
    "Side effects after commit; side failures never break the write",
    "Run SMS, email and webhooks after commit (outbox if needed); log side-effect failures",
  ],

  [
    "AS-01",
    "Every async task has an owner",
    "Await work that is part of the contract; document detached work, its errors and shutdown",
  ],
  [
    "AS-02",
    "Timeouts, cancellation and stale results",
    "Give each call a timeout, pass the AbortSignal, and drop stale async results",
  ],
  [
    "AS-03",
    "One owner and one writer for each state",
    "Change state only through its owner's public command; no hidden mutable globals",
  ],
  [
    "AS-04",
    "Minimal state; lifecycle as a state machine",
    "Store canonical facts only; model the lifecycle as a status union with a transition table",
  ],
  [
    "AS-05",
    "Resource lifecycle and cache invalidation",
    "Give timers, listeners and caches an owner, finally cleanup, a size cap and invalidation",
  ],
  [
    "AS-06",
    "Durable changes are atomic and safe against races and retries",
    "Use a transaction and DB constraints; run external effects after commit, idempotently",
  ],

  [
    "AP-01",
    "Parse untrusted input once at its origin",
    "Take input as unknown, parse it with a runtime schema where it enters, then trust it",
  ],
  [
    "AP-02",
    "Strict parsing with no fail-open",
    "Reject unknown keys and non-finite numbers, check res.ok, never fall back to fake defaults",
  ],
  [
    "AP-03",
    "One canonical shape; format only on output",
    "Normalize on input, store one canonical form, and convert formats only at the output edge",
  ],
  [
    "AP-04",
    "Validate before any side effect",
    "Validate all input before network, cache or DB work; the server check is authoritative",
  ],
  [
    "AP-05",
    "Fixed request check order",
    "Check transport limits, then authentication, authorization, input shape, lookup, then run",
  ],
  [
    "AP-06",
    "Explicit output contract and declared errors",
    "Encode responses with an output schema; map undeclared errors to a generic 500",
  ],

  [
    "SC-01",
    "Validate untrusted input at the boundary",
    "Validate the shape and size of unknown data before business logic; as is not validation",
  ],
  [
    "SC-02",
    "Authorize on the server, deny by default",
    "Enforce access on the server with default deny; call Local API with overrideAccess: false",
  ],
  [
    "SC-03",
    "Keep the server/client boundary",
    "Keep secrets, server callbacks and Node-only code out of the browser; send JSON-safe IDs",
  ],
  [
    "SC-04",
    "No secrets or PII in logs or metrics",
    "Remove credentials, PII and raw bodies from logs; keep metric labels bounded",
  ],
  [
    "SC-05",
    "Minimal output at the serialize boundary",
    "Allowlist output fields with a strict schema; never return cause, stack or raw errors",
  ],
  [
    "SC-06",
    "A missing secret means failure, not an open state",
    "Read required secrets at startup and fail fast; reject requests fail-closed (401)",
  ],
  [
    "SC-07",
    "Prevent injection into HTML, script, CSS and URL",
    "Validate user content for CSS and URLs; sanitize HTML; never inline raw JSON.stringify",
  ],

  [
    "LG-01",
    "One configured logger, no console",
    "Use logger.child({ module }) from @nexload-sdk/logger; configureLogger once per runtime",
  ],
  [
    "LG-02",
    "Log only at boundaries",
    "Log requests, outbound calls, jobs and state changes; one info summary per request or job",
  ],
  [
    "LG-03",
    "Log each error exactly once",
    "Log the error where it is handled, not where it is rethrown or returned",
  ],
  [
    "LG-04",
    "Level by meaning, events with stable names",
    "Pick the level by meaning; name events domain.entity.action in the past tense",
  ],
  [
    "LG-05",
    "Safe fields and request context",
    "Log only allowed IDs and metadata; use withLogContext; never log secrets or PII",
  ],

  [
    "PK-01",
    "Each package owns one capability",
    "Scope the package to one nameable capability; no utils, common or manager packages",
  ],
  [
    "PK-02",
    "Minimal export surface",
    "Export only the supported consumer surface; keep helpers and internals private",
  ],
  [
    "PK-03",
    "Runtime boundary at every entrypoint",
    "Keep client-only code out of the server root and server code out of browser entrypoints",
  ],
  [
    "PK-04",
    "Import only from documented subpaths",
    "Never deep-import another package's src, dist internals or private symbols",
  ],
  [
    "PK-05",
    "A truthful package.json",
    "Make files, exports, types, engines, sideEffects and dependencies match the artifact",
  ],
  [
    "PK-06",
    "Compatibility contract and SemVer",
    "Bump by consumer impact; never edit versions or changelogs or publish unasked",
  ],

  [
    "TS-01",
    "Lint and typecheck clean, without weakening checks",
    "Fix the cause; never disable rules, loosen schemas or update baselines to go green",
  ],
  [
    "TS-02",
    "Start with a failing test through the public API",
    "Write a test that fails via the public export first; for bugs, reproduce then fix",
  ],
  [
    "TS-03",
    "Fake only the external boundary",
    "Never mock the unit under test; use in-memory fakes for external clients only",
  ],
  [
    "TS-04",
    "Cover unhappy paths with exact assertions",
    "Test bad, null, duplicate, concurrent and boundary inputs and assert exact values",
  ],
  [
    "TS-05",
    "Deterministic tests through injected seams",
    "Inject the clock, now, runtime and filesystem root; never read live machine state",
  ],
  [
    "TS-06",
    "No done claim without running the checks",
    "Run build, lint, typecheck and tests on this revision and report each status",
  ],
  [
    "TS-07",
    "Evidence must match the size of the claim",
    "Prove integration with real runtime output; a build or unit test proves only its own scope",
  ],

  [
    "RE-01",
    "Pure render; memo only for performance",
    "Move side effects out of render; add useMemo or useCallback only with profiling evidence",
  ],
  [
    "RE-02",
    "Do each job where its cause lives",
    "Derive in render, act in event handlers, use effects only to sync with external systems",
  ],
  [
    "RE-03",
    "Minimal state, one owner, one status",
    "Keep minimal canonical state in the nearest common parent; model flows as a status union",
  ],
  [
    "RE-04",
    "Complete effects and no unowned promises",
    "List all reactive deps, clean up subscriptions and timers, catch handler rejections",
  ],
  [
    "RE-05",
    "A small and safe client boundary",
    "Put 'use client' on the smallest interactive subtree and pass only serializable props",
  ],
  [
    "RE-06",
    "Every capability state with an actionable message",
    "Implement loading, error, empty and success states with clear Persian messages",
  ],
  [
    "RE-07",
    "Component file contract and placement",
    "Give each significant component its own .comp.tsx with a named export and named props type",
  ],

  [
    "UI-01",
    "Semantic roles instead of raw values",
    "Use semantic tokens mapped in the Tailwind theme; do not build a parallel token language",
  ],
  [
    "UI-02",
    "The common parent owns spacing and alignment",
    "Space siblings with gap, grid tracks or shared padding on the parent, not child margins",
  ],
  [
    "UI-03",
    "Logical properties for RTL",
    "Use margin-inline, inset-inline and text-align: start instead of physical left/right",
  ],
  [
    "UI-04",
    "Layout must survive real content",
    "Prefer content-driven widths, minmax() and wrapping; never hide essential content",
  ],
  [
    "UI-05",
    "Preserve locked UI with evidence",
    "Capture states first, compare matched screenshots; baseline changes need explicit approval",
  ],
  [
    "UI-06",
    "User content in CSS and URLs",
    "Validate the shape and protocol of user content before using it in CSS or url()",
  ],

  [
    "PL-01",
    "Collections only for stable domain concepts",
    "Use a field, group or array for UI parts; prefer Global, select and Versions when native",
  ],
  [
    "PL-02",
    "Collection and relationship field naming",
    "Use plural kebab-case slugs, singular PascalCase types and relation fields without Id",
  ],
  [
    "PL-03",
    "One owning side per relationship",
    "Store the relation on one side and expose the inverse with a virtual join field",
  ],
  [
    "PL-04",
    "Invariants in the database, not in hooks",
    "Enforce with required, unique, indexes, FKs and transactions; pick a deletion policy",
  ],
  [
    "PL-05",
    "Canonical format and snapshots for stored data",
    "Store one canonical format; snapshot mutable facts like price on historical records",
  ],
  [
    "PL-06",
    "Config is the source of truth; shape changes only via migration",
    "Use generated Payload types and write an explicit migration for each stored shape change",
  ],
  [
    "PL-07",
    "Transactions, and side effects after commit",
    "Pass the original req to nested Local API calls; run I/O via runAfterCommit with a key",
  ],
  [
    "PL-08",
    "Explicit access on every path",
    "Define CRUD and field access; call Local API with overrideAccess: false and req",
  ],
  [
    "PL-09",
    "Bounded reads and indexes from real queries",
    "Use depth: 0, explicit select and fixed-size pagination; index only queried fields",
  ],

  [
    "FA-01",
    "Normalize Persian input",
    "Normalize with @nexload-sdk/persian before validating, comparing or searching",
  ],
  [
    "FA-02",
    "Iranian identifiers are strings validated by the SDK",
    "Validate with @nexload-sdk/persian and store ASCII digit strings, never number",
  ],
  [
    "FA-03",
    "Jalali dates only in input and display",
    "Store ISO instants; format with timeZone: 'Asia/Tehran' and Jalali helpers",
  ],
  [
    "FA-04",
    "Rial/Toman amounts with an explicit unit",
    "Hold amounts as Money with IRR/IRT; convert only with convertMoney; never round silently",
  ],
];

/** Categories owned by another skill: their messages end with `-> skill <name>`. */
const ROUTED_CATEGORIES: Partial<Record<RuleCategory, string>> = {
  FA: "persian",
  LG: "logger",
  PK: "nexload-package",
  PL: "payload-feature-workflow",
  UI: "nexload-design",
};

/** Rules enforced by ESLint. Every other non-routed rule is enforced by the skill. */
const LINT_ENFORCED: Readonly<
  Record<string, Pick<DoctrineRule, "enforcedBy" | "prose" | "severity">>
> = {
  "CD-08": {
    enforcedBy: "eslint:nexload/local-unit-size",
    prose: true,
    severity: "warn",
  },
  "NM-06": {
    enforcedBy: "eslint:no-restricted-syntax",
    prose: true,
    severity: "error",
  },
  "PM-01": {
    enforcedBy: "eslint:no-restricted-syntax",
    prose: true,
    severity: "error",
  },
  "ST-01": {
    enforcedBy: "eslint:nexload/file-role",
    prose: false,
    severity: "error",
  },
  "ST-04": {
    enforcedBy: "eslint:nexload/import-boundary",
    prose: false,
    severity: "error",
  },
  "ST-05": {
    enforcedBy: "eslint:nexload/import-boundary",
    prose: false,
    severity: "error",
  },
  "ST-06": {
    enforcedBy: "eslint:nexload/file-role",
    prose: false,
    severity: "error",
  },
  "ST-07": {
    enforcedBy: "eslint:nexload/file-role",
    prose: false,
    severity: "error",
  },
  "ST-10": {
    enforcedBy: "eslint:nexload/file-role",
    prose: false,
    severity: "error",
  },
  "ST-11": {
    enforcedBy: "eslint:nexload/file-role",
    prose: false,
    severity: "error",
  },
  "ST-13": {
    enforcedBy: "eslint:nexload/import-boundary",
    prose: false,
    severity: "error",
  },
};

/** Rules the draft marks as a recommendation rather than mandatory; all others are rules. */
const RECOMMENDATIONS: ReadonlySet<string> = new Set([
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
]);

/** Per-rule reference overrides; checked before the per-category default. */
const REFERENCE_BY_ID: Readonly<Record<string, ReferenceFile>> = {
  "CD-08": "ladder.md",
  "RE-07": "ladder.md",
  "ST-06": "roles.md",
  "ST-07": "roles.md",
  "ST-10": "testing.md",
};

const REFERENCE_BY_CATEGORY: Partial<Record<RuleCategory, ReferenceFile>> = {
  AP: "boundaries.md",
  AS: "errors-async.md",
  CD: "principles.md",
  ER: "errors-async.md",
  NM: "naming.md",
  PM: "patterns.md",
  RE: "react.md",
  SC: "boundaries.md",
  ST: "structure.md",
  TH: "principles.md",
  TS: "testing.md",
  TY: "boundaries.md",
};

function categoryOf(id: string): RuleCategory {
  return id.slice(0, 2) as RuleCategory;
}

function buildRule([id, titleEn, fixHint]: readonly [
  string,
  string,
  string,
]): DoctrineRule {
  const category = categoryOf(id);
  const level = RECOMMENDATIONS.has(id) ? "recommendation" : "rule";
  const route = ROUTED_CATEGORIES[category];

  if (route !== undefined) {
    const enforcedBy: Enforcement = `route:${route}`;

    return {
      enforcedBy,
      fixHint,
      id,
      level,
      prose: false,
      reference: null,
      severity: "error",
      titleEn,
    };
  }
  const reference = REFERENCE_BY_ID[id] ?? REFERENCE_BY_CATEGORY[category];

  if (reference === undefined) {
    throw new Error(`Doctrine rule ${id} has no reference file`);
  }
  const enforcement = LINT_ENFORCED[id] ?? {
    enforcedBy: "skill",
    prose: true,
    severity: "error",
  };

  return { ...enforcement, fixHint, id, level, reference, titleEn };
}

function hookRole(role: string, hookName: string): RoleSpec {
  return {
    example: `_<what>.${role}.ts`,
    ext: ["ts"],
    folders: "next to the collection",
    meaning: `Payload collection ${hookName} hook (module-private)`,
    role,
    symbol: "verb-named function",
  };
}

/** Role rows from the draft's conditional file-name table. */
const ROLES: readonly RoleSpec[] = [
  {
    example: "checkout.page.tsx",
    ext: ["tsx"],
    folders: "modules/<feature>/",
    meaning: "Renders a full page",
    role: "page",
    symbol: "CheckoutPage",
  },
  {
    example: "account.layout.tsx",
    ext: ["tsx"],
    folders: "modules/<feature>/",
    meaning: "Shared frame for several pages of a module",
    role: "layout",
    symbol: "AccountLayout",
  },
  {
    example: "checkout.skeleton.tsx",
    ext: ["tsx"],
    folders: "next to its page",
    meaning: "Loading state of a page or section",
    role: "skeleton",
    symbol: "CheckoutSkeleton",
  },
  {
    example: "modules/products/card.comp.tsx",
    ext: ["tsx"],
    folders: "modules/<feature>/ or shared/ui/",
    meaning: "React component (prefix _ when private to the module)",
    role: "comp",
    symbol: "ProductCard",
  },
  {
    example: "modules/carts/state.hook.ts",
    ext: ["ts"],
    folders: "modules/<feature>/",
    meaning: "React hook",
    role: "hook",
    symbol: "useCartState",
  },
  {
    example: "modules/carts/cart.provider.tsx",
    ext: ["tsx"],
    folders: "modules/<feature>/",
    meaning: "React context provider",
    role: "provider",
    symbol: "CartProvider",
  },
  {
    example: "shared/lib/slug.util.ts",
    ext: ["ts"],
    folders: "next to the module with _, or shared/lib/",
    meaning: "Pure helper function",
    role: "util",
    symbol: "formatSlug",
  },
  {
    example: "modules/orders/checkout.schema.ts",
    ext: ["ts"],
    folders: "modules/<feature>/",
    meaning: "Zod validation schema",
    role: "schema",
    symbol: "checkoutSchema",
  },
  {
    example: "modules/payments/zibal.adapter.ts",
    ext: ["ts"],
    folders: "modules/<domain>/",
    meaning: "Connects to an external service (gateway, SMS)",
    role: "adapter",
    symbol: "createZibalAdapter",
  },
  {
    example: "modules/orders/pricing.service.ts",
    ext: ["ts"],
    folders: "modules/<domain>/",
    meaning: "Runs domain logic or a use case",
    role: "service",
    symbol: "calcOrderTotal",
  },
  {
    example: "modules/payments/payment.router.ts",
    ext: ["ts"],
    folders: "modules/<domain>/",
    meaning: "Registers RPC or HTTP routes",
    role: "router",
    symbol: "paymentRouter",
  },
  {
    example: "modules/products/product.mapper.ts",
    ext: ["ts"],
    folders: "modules/<domain>/",
    meaning: "Converts data between layers",
    role: "mapper",
    symbol: "toProductDto",
  },
  {
    example: "modules/customers/create.dto.ts",
    ext: ["ts"],
    folders: "modules/<domain>/",
    meaning: "Describes the input or output of an endpoint",
    role: "dto",
    symbol: "CreateCustomerDto",
  },
  {
    example: "catalog.contract.ts",
    ext: ["ts"],
    folders: "packages/contracts/src/",
    meaning: "API contract between apps",
    role: "contract",
    symbol: "catalogContract",
  },
  {
    example: "payments/payment.entity.ts",
    ext: ["ts"],
    folders: "packages/schema/src/<domain>/",
    meaning: "Canonical model of an entity",
    role: "entity",
    symbol: "paymentEntity",
  },
  {
    example: "modules/orders/order.collection.ts",
    ext: ["ts"],
    folders: "modules/<domain>/",
    meaning: "Payload collection",
    role: "collection",
    symbol: "Orders",
  },
  {
    example: "modules/settings/store.global.ts",
    ext: ["ts"],
    folders: "modules/<domain>/",
    meaning: "Payload global",
    role: "global",
    symbol: "StoreSettings",
  },
  hookRole("before-validate", "beforeValidate"),
  {
    ...hookRole("before-change", "beforeChange"),
    example: "_total.before-change.ts",
    symbol: "computeOrderTotal",
  },
  hookRole("after-change", "afterChange"),
  hookRole("after-read", "afterRead"),
  hookRole("after-delete", "afterDelete"),
  {
    example: "modules/customers/customer.access.ts",
    ext: ["ts"],
    folders: "modules/<domain>/",
    meaning: "Payload access rule",
    role: "access",
    symbol: "customerAccess",
  },
  {
    example: "modules/payments/payment.operations.ts",
    ext: ["ts"],
    folders: "modules/<domain>/",
    meaning: "Typed operations on the Payload Local API",
    role: "operations",
    symbol: "paymentOperations",
  },
  {
    example: "modules/orders/expiry.job.ts",
    ext: ["ts"],
    folders: "modules/<domain>/",
    meaning: "Background job or task",
    role: "job",
    symbol: "orderExpiryJob",
  },
  {
    example: "modules/catalog/preview.endpoint.ts",
    ext: ["ts"],
    folders: "modules/<domain>/",
    meaning: "Custom endpoint",
    role: "endpoint",
    symbol: "catalogPreviewEndpoint",
  },
  {
    example: "modules/products/card.types.ts",
    ext: ["ts"],
    folders: "next to the owner",
    meaning: "Types only",
    role: "types",
    symbol: "ProductCardProps",
  },
  {
    example: "modules/shop/shop.constants.ts",
    ext: ["ts"],
    folders: "modules/<feature>/",
    meaning: "Module constants",
    role: "constants",
    symbol: "shopPageSize",
  },
  {
    example: "modules/payments/payment.errors.ts",
    ext: ["ts"],
    folders: "modules/<domain>/",
    meaning: "Module error classes or codes",
    role: "errors",
    symbol: "PaymentDeclinedError",
  },
];

export const manifest: DoctrineManifest = {
  abbreviations: ["comp", "util"],
  defaultExportAllowed: [
    "**/src/app/**",
    "**/src/routes/**",
    "**/*.config.{ts,mts,js,mjs}",
    "**/payload.config.ts",
    "**/middleware.ts",
    "**/proxy.ts",
    "**/instrumentation.ts",
  ],
  exemptBasenames: [
    "index.ts",
    "index.tsx",
    "payload.config.ts",
    "instrumentation.ts",
    "instrumentation-client.ts",
    "middleware.ts",
    "proxy.ts",
    "mdx-components.tsx",
    "router.tsx",
    "payload-types.ts",
  ],
  exemptDirs: ["app", "routes", "generated", "migrations"],
  roles: ROLES,
  rules: RULE_TEXT.map((entry) => buildRule(entry)),
  runtimeMarkers: ["server", "client"],
  sharedDirs: ["ui", "lib"],
  srcRoots: [
    "app",
    "routes",
    "modules",
    "shared",
    "generated",
    "migrations",
    "admin",
    "client",
  ],
  testMarkers: ["integration", "e2e"],
  thresholds: { fileMaxLines: 250, localUnitMaxLines: 15 },
  version: 1,
};

const RULES_BY_ID = new Map(manifest.rules.map((rule) => [rule.id, rule]));

/** Returns the doctrine rule with this ID. Throws on an unknown ID. */
export function getRule(id: string): DoctrineRule {
  const rule = RULES_BY_ID.get(id);

  if (rule === undefined) {
    throw new Error(`Unknown doctrine rule: ${id}`);
  }

  return rule;
}
