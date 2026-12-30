---
"@nexload-sdk/logger": major
---

A log call never throws, a line holds no query parameters, and the default redaction costs a fraction of the time.

| | Before | After |
| --- | --- | --- |
| A log call with a throwing getter or destination | throws into your code | writes the event `logger.write.failed`, or nothing if the destination throws |
| `URL` or `Buffer` as a field | throws, or a placeholder | its JSON form |
| `err` of a failed Drizzle query | message with `params:` and the values | the text ends before `params:`, also in `stack` and `cause` |
| `msg` that comes from the error | the raw `err.message` | at most 500 characters, without query parameters |
| `err.code` | a name that starts with a letter | also five characters of `0-9A-Z`, such as `23505` |
| `err` that is an object with a string `message` | message `[object Object]` | `type`, `message`, `code`, `cause` |
| `err` that is an `AggregateError` | `type`, `message`, `stack`, `cause` | also `errors`, the first three |
| `{ error: new Error("m") }` | `{}`, or the own properties of the error | the same record as under `err` |
| Own paths `customer.name` and `customer.*.zip` together | the censor can be written into your object | your object stays as it is |
| Own path `users[*].phone`, and instances whose `toJSON` returns an inner object | the phone is written | `[REDACTED]` |
| `{ user: { phone: undefined } }` | `"phone": "[REDACTED]"` | no `phone` |
| `getPayloadLoggerConfig().options.redact.paths` | the default paths and yours | only yours; `options` also has `hooks`, `onChild` and more `formatters` |

What to do:

- Update alerts, dashboards and test snapshots that read `msg`, `err.message` or `error` of these lines. Add an alert on `event: "logger.write.failed"`: each such line is a log call to fix.
- Pass the `options` of `getPayloadLoggerConfig()` on as a whole. If you build them again from single properties, keep `hooks`, `onChild` and `formatters`, because the default redaction is in them now.
- Pass an error at the top level of the fields. An error deeper in them, such as `{ job: { error } }`, is still written with its own properties.
- Delete a `try`/`catch` around a log call, and your own code that cuts query parameters from an error.

The redaction covers what it covered before, and now also an error in the bindings of a child, on all loggers and on Payload's own logger. Your own paths reach into values with `toJSON` at each depth. The package censors the default keys itself, without a copy of each value. Pino gets only your own paths. A line with nine fields takes about a quarter of the time in Node.js, and a child that is made for a disabled level about a seventh. A path of your own that starts with a wildcard, such as `*.iban`, still makes pino copy every value, so prefer a path with a name.

The development output prints `type [code]: message`, the stack, the errors of an `AggregateError`, and each cause after `Caused by:`.
