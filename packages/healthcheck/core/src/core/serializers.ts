import type {
  HealthDetails,
  HealthErrorInfo,
  HealthMetric,
  HealthMetrics,
  HealthReport,
  RedactionPolicy
} from "./types.js";

const DEFAULT_REDACTION: RedactionPolicy = {
  redactSecrets: true,
  redactUrls: "query",
  includeStack: false,
  includeErrorMessage: false,
};

const SECRET_KEY_PATTERN = /token|secret|password|authorization|cookie|api[_-]?key|connection[_-]?string|database[_-]?ur[il]/i;
/** Case matters here: `recordsNumber` is not a DSN. */
const DSN_KEY_PATTERN = /[Dd]sn|DSN/;
/** A value that starts with a URL is one URL up to its end, because a path or query can hold an unescaped space. */
const STARTS_WITH_URL_PATTERN = /^\s*[\w+.:-]*:\/\//;
/** The path of a stack frame. It has no host, so an "@" in it is a package scope or version, not the end of a password. */
const FILE_PATH_PATTERN = /^(?:file|turbopack|webpack-internal):\/\/\/(?!.*:\/\/)/s;
/** The query, the hash, or parameters as in `jdbc:sqlserver://host;user=name`, with all that follows. */
const PARAMETERS_PATTERN = /(?:[#?]|;[^;=]*=).*$/s;
const REDACTED_URL = "[redacted-url]";
const UNSERIALIZABLE = "[unserializable]";
const MAX_DEPTH = 64;

/** Splits the text after `://` at the first character that ends the user, password and host. */
function splitAuthority (text: string): [authority: string, tail: string] {
  const end = text.search(/[#/?\\]/);

  return end === -1
    ? [
      text,
      ""
    ]
    : [
      text.slice(
        0, end
      ),
      text.slice(end)
    ];
}

/** A host written as properties, as in `mysql://(host=a,password=b)/db`. Any of them can be a secret. */
function hasProperties (authority: string): boolean {
  const open = authority.indexOf("(");

  return open !== -1 && authority.includes(
    "=", open
  );
}

function redactUrl (
  url: string, mode: RedactionPolicy["redactUrls"]
): string {
  if (mode === "full") return REDACTED_URL;

  const schemeEnd = url.indexOf("://") + 3;
  const rest = url.slice(schemeEnd);
  const [
    authority,
    tail
  ] = splitAuthority(rest);
  const beforeLastAt = rest.slice(
    0, Math.max(
      rest.lastIndexOf("@"), 0
    )
  );

  if (hasProperties(authority)) return REDACTED_URL;

  // A password can hold "/", "?", "#", ";" or a space unescaped. Then nobody can tell where the host starts.
  if (!FILE_PATH_PATTERN.test(url) && (
    /[\s;]/.test(beforeLastAt) || (tail.includes("@") && /[:@]/.test(beforeLastAt))
  )) {
    return REDACTED_URL;
  }

  const host = authority.slice(authority.lastIndexOf("@") + 1);
  const visible = mode === "origin"
    ? host.replace(
      /;.*$/s, ""
    )
    : (host + tail).replace(
      PARAMETERS_PATTERN, ""
    );

  return url.slice(
    0, schemeEnd
  ) + visible;
}

/** The length of a URL inside a sentence, whose text after `://` starts here. It ends at a space, but not at one inside a name or password. */
function urlLength (text: string): number {
  const [authority] = splitAuthority(text);
  const space = authority.search(/\s/);
  const colon = authority.indexOf(":");
  const at = authority.lastIndexOf("@");
  const from = space !== -1 && colon !== -1 && Math.max(
    space, colon
  ) < at ? at : 0;
  const end = text.slice(from).search(/\s/);

  return end === -1 ? text.length : from + end;
}

/** Cleans every URL in a text. The parts are found by hand, because `new URL` refuses many connection strings. */
function redactText (
  text: string, mode: RedactionPolicy["redactUrls"]
): string {
  if (mode === "none") return text;

  const isOneUrl = STARTS_WITH_URL_PATTERN.test(text);
  let result = "";
  let rest = text;

  for (let separator = rest.indexOf("://"); separator !== -1; separator = rest.indexOf("://")) {
    let start = separator;

    while (start > 0 && /[\w+.-]/.test(rest.charAt(start - 1))) start -= 1;

    const end = isOneUrl ? rest.length : separator + 3 + urlLength(rest.slice(separator + 3));

    result += rest.slice(
      0, start
    ) + redactUrl(
      rest.slice(
        start, end
      ), mode
    );
    rest = rest.slice(end);
  }

  return result + rest;
}

function isSecretKey (key: string): boolean {
  return SECRET_KEY_PATTERN.test(key) || DSN_KEY_PATTERN.test(key);
}

/** Redaction can give two names the same text. The later one gets a number, so no entry is lost. */
function createNamer (): (name: string) => string {
  const used = new Map<string, number>();

  return (name) => {
    let count = (used.get(name) ?? 0) + 1;
    let unique = count === 1 ? name : `${name} (${count})`;

    while (used.has(unique)) {
      count += 1;
      unique = `${name} (${count})`;
    }

    used.set(
      unique, 1
    );
    used.set(
      name, count
    );

    return unique;
  };
}

function toPlainObject (
  entries: readonly (readonly [key: string, read: () => unknown])[], policy: RedactionPolicy | undefined, path: Set<object>
): Record<string, unknown> {
  const allowed = policy?.allowedDetailKeys;
  const toUnique = createNamer();

  return Object.fromEntries(entries
    .filter(([key]) => !allowed || allowed.includes(key))
    .map(([
      key,
      read
    ]) => [
      toUnique(policy ? redactText(
        key, policy.redactUrls
      ) : key),
      policy && policy.redactSecrets !== false && isSecretKey(key)
        ? "[redacted]"
        : toPlain(
          read, policy, path
        )
    ]));
}

function objectToPlain (
  value: object, policy: RedactionPolicy | undefined, path: Set<object>
): unknown {
  // Before toJSON: the toJSON of an HTTP client error can hold the request with its headers.
  if (value instanceof Error) {
    return toPlain(
      () => value.name, policy, path
    );
  }

  const { toJSON, } = value as { toJSON?: unknown };

  if (typeof toJSON === "function") {
    const json: unknown = toJSON.call(
      value, ""
    );

    if (json !== value) {
      return toPlain(
        () => json, policy, path
      );
    }
  }

  if (Array.isArray(value) || value instanceof Set) {
    return Array.from(
      value as Iterable<unknown>, (item) => toPlain(
        () => item, policy, path
      )
    );
  }

  const entries = value instanceof Map
    ? Array.from(
      value as Map<unknown, unknown>, ([
        key,
        entry
      ]) => [
        String(key),
        () => entry
      ] as const
    )
    : Object.keys(value).map((key) => [
      key,
      () => (value as Record<string, unknown>)[key]
    ] as const);

  return toPlainObject(
    entries, policy, path
  );
}

/**
 * Makes a value that `JSON.stringify` accepts. Without a policy it hides nothing.
 * `path` holds the objects around the value, so an object that is only used twice is not a cycle.
 */
function toPlain (
  read: () => unknown, policy: RedactionPolicy | undefined, path = new Set<object>()
): unknown {
  try {
    const value = read();

    if (typeof value === "string") {
      return policy ? redactText(
        value, policy.redactUrls
      ) : value;
    }
    if (typeof value === "bigint") return value.toString();
    if (typeof value === "function" || typeof value === "symbol") return undefined;
    if (typeof value !== "object" || value === null) return value;
    if (path.has(value)) return "[circular]";
    if (path.size >= MAX_DEPTH) return UNSERIALIZABLE;

    path.add(value);

    try {
      return objectToPlain(
        value, policy, path
      );
    } finally {
      path.delete(value);
    }
  } catch {
    // A getter, a proxy or toJSON threw. The mark in the report shows which value is missing.
    return UNSERIALIZABLE;
  }
}

export interface HealthJsonOptions {
  includeDetails?: boolean
  redact?: boolean
  redaction?: Partial<RedactionPolicy>
}

/**
 * Makes the report that a client may read. The result is always accepted by `JSON.stringify`: a `Map` becomes an
 * object, a `Set` a list, a `bigint` a string and an `Error` its name. `"[circular]"` and `"[unserializable]"` stand
 * for values that cannot be written.
 *
 * Unless `redact` is false, values with a secret name are hidden in details and resources, and URLs in details,
 * resources and error texts lose their credentials and what `redaction.redactUrls` names. Metrics are not redacted.
 *
 * A value that starts with a URL is read as one URL. Inside a sentence a URL ends at the first space, so what follows a
 * space in its path or query stays. Credentials without `://` are only hidden under a secret name.
 */
export function toHealthJson (
  report: HealthReport, options: HealthJsonOptions = {}
): HealthReport {
  const redaction = { ...DEFAULT_REDACTION, ...options.redaction, };
  const policy = options.redact ?? true ? redaction : undefined;
  // `allowedDetailKeys` is about details: it must not remove the fields of an error.
  const errorPolicy = policy && { ...policy, redactSecrets: false, allowedDetailKeys: undefined, };
  const includeDetails = options.includeDetails ?? false;

  return {
    ...report,
    checks: report.checks.map((check) => ({
      ...check,
      metrics: toPlain(
        () => check.metrics, undefined
      ) as HealthMetrics,
      details: includeDetails && check.details
        ? toPlain(
          () => check.details, policy
        ) as HealthDetails
        : undefined,
      error: check.error
        ? toPlain(
          () => ({
            ...check.error,
            message: redaction.includeErrorMessage ? check.error?.message : "Health check failed.",
            causeMessage: redaction.includeErrorMessage ? check.error?.causeMessage : undefined,
            stack: redaction.includeStack ? check.error?.stack : undefined,
          }), errorPolicy
        ) as HealthErrorInfo
        : undefined,
    })),
    metrics: toPlain(
      () => report.metrics, undefined
    ) as HealthMetric[],
    resources: report.resources && toPlain(
      () => report.resources, policy
    ) as HealthDetails,
  };
}

export function stringifyHealthJson (
  report: HealthReport, options?: HealthJsonOptions
): string {
  return JSON.stringify(toHealthJson(
    report, options
  ));
}
