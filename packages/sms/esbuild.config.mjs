import { buildPackage } from "@nexload-sdk/bundler";

const entries = [
  "src/index.ts",
  "src/payload/index.ts",
  // Admin components ('use client'); the directive is kept because it starts the entry file.
  "src/payload/client/index.ts",
  // Pure helpers of the admin components, built on their own so unit tests can import them.
  "src/payload/client/helpers.ts",
  "src/server/index.ts",
  // The kept results of the worker, built on their own for the same reason. Not an export of the package.
  "src/server/pending-reports.ts",
  "src/server/adapters/index.ts",
  "src/testing/index.ts",
];

await buildPackage({ entryPoints: entries, esbuild: { platform: "neutral" } });
