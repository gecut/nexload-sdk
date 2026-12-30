# Redaction and error policy

## Safe defaults

`toHealthJson` defaults to:

- `includeDetails: false`;
- `redact: true`;
- secret-key redaction enabled;
- removal of user, password, query and hash from every URL;
- error message and cause suppression;
- stack suppression.

Public errors become `Health check failed.`. Details require `includeDetails: true`. Error and cause text require `redaction.includeErrorMessage: true`; stack requires `redaction.includeStack: true` independently.

Manager-level `redaction` and run-level `includeDiagnostics` are deprecated no-ops. Configure the serializer at the serving boundary.

## What sanitization covers

In details and resources a value is `"[redacted]"` when its key contains `token`, `secret`, `password`, `authorization`, `cookie`, `apiKey`, `connectionString`, `databaseUrl` or `dsn`. URLs lose their credentials, query and hash in details, resources, and in error, cause and stack texts that you opt in to. `redactUrls: "origin"` also removes the path, `"full"` the whole URL. When the end of a password is not clear, the whole URL becomes `"[redacted-url]"`.

Every value is made serializable first: a `Map` becomes an object, a `Set` a list, a `bigint` a string, an `Error` its name; `"[circular]"` and `"[unserializable]"` stand for the rest. `allowedDetailKeys` is also applied recursively at every object level, so a shallow allowlist can unexpectedly remove nested fields; test the exact JSON.

`redact: false` disables sanitization, still gives JSON for every value, and does not itself reveal error messages or stack. Avoid it unless a private consumer requires the raw structure and the data producer is already safe.

## What it does not cover

Serializer sanitization does not cover check metrics, report metrics, metric labels, service/environment/runtime identity, or report links. Inside a sentence a URL ends at the first space, so text after a space in its query stays. Credentials without `://`, such as `host=... password=...`, are hidden only under a secret key. Never put tokens, passwords, cookies, authorization values, API keys, connection strings, raw URLs, request/user/session IDs, stack traces, or exception messages there.

## Private diagnostics

Opt in to the minimum fields. Prefer stable error codes and curated details over cause text. If cause or stack is essential, require application authentication and a private network path, document retention/logging implications, and add regression tests proving public routes remain suppressed.
