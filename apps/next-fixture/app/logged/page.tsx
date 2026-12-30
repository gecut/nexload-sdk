import { logger, resolveTraceId } from "@nexload-sdk/logger";

const log = logger.child({ module: "logged-page" });

/** Logs and makes a trace id while it renders. Both must leave the page static. */
export default function LoggedPage() {
  log.warn({ event: "fixture.page.degraded" }, "Page shows its fallback");

  return <p data-trace={resolveTraceId({})}>Logged</p>;
}
