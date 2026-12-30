---
"@nexload-sdk/healthcheck": major
---

Run each check once at a time and end it on time, refuse wrong settings, and tell an optional failure from a critical one.

| | Before | After |
| --- | --- | --- |
| Two checks, or two collectors, with one name | the second one silently replaced the first | throws `HEALTHCHECK_INVALID_CONFIG`, in the options, `register()` and `registerCollector()` |
| `defaults.concurrency` | any number, also `Infinity` | a whole number of 1 or more |
| `timeoutMs` | any number; 0 meant no limit | above 0 and at most 2147483647 |
| `retries.attempts` | any number | a whole number of 0 or more |
| `retries.delayMs` | any number | a finite number of 0 or more |
| Runs of one scope and profile that overlap | each one called every check | they share the running call of a check or collector |
| A collector that ignores its signal | the run waited for it | it ends at its time limit with `collector.<name>.up = 0`; the `timeoutMs` of `run()` counts for it too |
| A check in a run of `"all"` | critical only with `critical: true` | critical when it is critical in one of its scopes, so the report can be `unhealthy` |
| `STRICT_READINESS_HTTP_STATUS_POLICY`, a failed optional check | 503 | 200 through a route or `reportToHttpStatus(report, policy)` |
| `shutdownCheck()` | liveness and readiness | readiness only |

What to do:

- Replace a definition with `unregister(name)` and then `register(definition)`. `unregister` removes the check and the collector of that name.
- Give a check that had `timeoutMs: 0` a real limit.
- `shutdownCheck({ scopes: ["liveness", "readiness"] })` brings the old scopes back. Prefer the default: a process that finishes its work must not be restarted.
- `statusToHttpStatus(report.status, STRICT_READINESS_HTTP_STATUS_POLICY)` still gives 503 for every `degraded` report. Use `reportToHttpStatus(report, policy)` in your own handlers. A critical check that is `degraded` gives 503 with both.
- Look at alerts on the `"all"` series of the metrics route: they can now show `unhealthy`.

New: `run(scope, { budgetMs })` limits the whole run, retries included. Checks that are still pending are reported as `CHECK_TIMEOUT` and go on for the other callers. While a call has not settled, a new one starts only when the old one is older than 30 seconds and older than 10 times its limit. Objects nested inside the metrics, details and resources of a report can be shared by overlapping runs, so treat them as read-only.

A run whose caller aborts during a retry delay now resolves with `CHECK_ABORTED`; before, it rejected. A check that throws before its first `await` no longer ends the process as an unhandled rejection, and timers and abort listeners end with the run.

The JSON output hides more and never throws:

- URLs in details, resources and error texts lose their user and password, also in connection strings with several hosts and in the middle of a sentence. When the end of a password is not clear, or the host is a list of properties as in `mysql://(host=a,password=b)/db`, the whole URL becomes `"[redacted-url]"`. Before, only the query and the hash of a text that was a valid URL were removed.
- A name is secret when it contains `token`, `secret`, `password`, `authorization`, `cookie`, `apiKey`, `connectionString`, `databaseUrl` or `dsn`. Before, every name with `connection` or `string` was hidden too, so `connections` and `stringLength` now show their value.
- A `Map` becomes an object, a `Set` a list, a `bigint` a string, an `Error` its name, and a `Date` or a `URL` its text. `"[circular]"` and `"[unserializable]"` stand for the values that cannot be written. Before, a cycle or a `bigint` made the serializer throw, and a `Date` was written as `{}`.
