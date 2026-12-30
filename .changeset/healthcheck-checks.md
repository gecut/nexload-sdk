---
"@nexload-sdk/healthcheck": major
"@nexload-sdk/healthcheck-node": major
"@nexload-sdk/healthcheck-payload": major
---

Release what a dependency check opens, and count documents only when asked.

| | Before | After |
| --- | --- | --- |
| `payloadHealthCheck` without `expectedMinDocuments` | counted the collection on each run | sends `pagination: false`; the metric `totalDocs` is `null` |
| `httpCheck` with an `expectedStatus` that accepts 301, 302, 303, 307 or 308, also in a range | followed the redirect and never saw that status | does not follow it; `redirect: "follow"` brings the old way back |
| A `validateBody` that throws | `HEALTHCHECK_DEPENDENCY_UNAVAILABLE` | `HTTP_BODY_MISMATCH` with the cause |
| `responseBytes` | characters | bytes |

New options: `critical` for `httpCheck`, `tcpCheck`, `dnsCheck` and `payloadHealthCheck`, `redirect` for `httpCheck`, and `name` for `payloadHealthCheck`. Names are unique in a manager, so a second Payload check needs its own.

`httpCheck` gives up a body that it does not read, so probes do not collect open connections. `dnsCheck` cancels its query at the time limit and no longer holds the process, and `tcpCheck` opens no socket after an abort.
