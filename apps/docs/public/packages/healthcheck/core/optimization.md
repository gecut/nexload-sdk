# healthcheck — Optimization

Production choices for @nexload-sdk/healthcheck.

**Topic:** optimization
**Package:** `@nexload-sdk/healthcheck` v5.1.0
**Canonical page:** https://gecut.github.io/nexload-sdk/packages/healthcheck/core/optimization/
## Reserve liveness for the process

Keep database, cache and remote HTTP checks in readiness when dependency outages should stop traffic without restarting the process. The same holds for `shutdownCheck()`, which runs in readiness by default.

## Protect diagnostics

Expose a minimal public probe. Restrict detailed reports and metrics to authorized callers.

## Bound probe execution

The manager defaults to a 1,000 ms timeout per check and eight concurrent checks. Tune these limits for the dependencies being probed. Set `budgetMs` on a route below the time limit of the probe that calls it, so a slow optional check does not fail the probe.

## Bound the query, not only the check

Overlapping runs share one call per check, and a time limit ends the check. The query behind it can go on. Set `statement_timeout` and `connectionTimeoutMillis` on the database pool.

## Profiles do not filter output

Profiles are hints for checks and collectors, not report filters. Use `toHealthJson()` or `stringifyHealthJson()` to control response details.

## Sources

[Package guidance](https://github.com/gecut/nexload-sdk/blob/main/packages/healthcheck/core/README.md) · [Implementation](https://github.com/gecut/nexload-sdk/blob/main/packages/healthcheck/core/src/index.ts). · [Matching skill](https://github.com/gecut/nexload-sdk/blob/main/skills/healthcheck/core/SKILL.md).
