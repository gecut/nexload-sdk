export async function register() {
  const { configureLogger } = await import("@nexload-sdk/logger");
  configureLogger({ service: "next-fixture", release: process.env.RELEASE });
}
