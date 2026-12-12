import { createBundler } from "@nexload-sdk/bundler";

const entries = [
  "src/index.ts",
  "src/payload/index.ts",
  // Admin components ('use client'); the directive is kept because it starts the entry file.
  "src/payload/client/index.ts",
  // Pure helpers of the admin components, built on their own so unit tests can import them.
  "src/payload/client/helpers.ts",
  "src/server/index.ts",
  "src/server/adapters/index.ts",
  "src/testing/index.ts",
  "src/cli/keygen.ts",
];

createBundler(entries, "dist", process.cwd(), { platform: "neutral", outbase: "src" }, false)();
