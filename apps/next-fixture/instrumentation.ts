export async function register() {
  const { configureLogger, logger } = await import("@nexload-sdk/logger");

  configureLogger({ service: "next-fixture", release: process.env.RELEASE });

  // Without this variable Next.js listens itself: it closes its server and ends the process, and waits for nothing else.
  if (process.env.NEXT_RUNTIME === "nodejs" && process.env.NEXT_MANUAL_SIG_HANDLE) {
    let shutdown: Promise<void> | undefined;

    async function drainAndExit() {
      // Readiness answers 503 from now on, because `lib/health.ts` tracks the signal. Pages still answer.
      await new Promise((resolve) => { setTimeout(resolve, Number(process.env.DRAIN_MS ?? 0)); });
      // A CMS waits here for its callbacks and its revalidator, and then closes its database.
      logger.info({ event: "fixture.shutdown.completed", reason: "SIGTERM" }, "Shutdown completed");
      // The server of Next.js holds the process, and the app cannot reach it to close it.
      process.exit(0);
    }

    // `on` and not `once`: without a listener a second signal would end the process at once.
    process.on("SIGTERM", () => { shutdown ??= drainAndExit(); });
  }
}
