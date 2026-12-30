import { buildPackage } from "@nexload-sdk/bundler";

const entries = [
  "src/index.ts",
  "src/payload/index.ts",
  // Admin components ('use client'); the directive is kept because it starts the entry file.
  "src/payload/client/index.ts",
  // Pure helpers of the admin components, built on their own so unit tests can import them.
  "src/payload/client/helpers.ts",
  "src/payload/client/run-action.ts",
  // The reconcile clock, for the same reason.
  "src/payload/attempts/clock.ts",
  "src/server/index.ts",
  // How a provider answer becomes a report, for the same reason.
  "src/server/report.ts",
  "src/server/adapters/index.ts",
  "src/testing/index.ts",
];

await buildPackage({ entryPoints: entries, esbuild: { platform: "neutral" } });
