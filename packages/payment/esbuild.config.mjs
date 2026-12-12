import { createBundler } from "@nexload-sdk/bundler";

// Entry points that exist today. A later task appends src/payload/client/index.ts.
const entries = [
  "src/index.ts",
  "src/payload/index.ts",
  "src/server/index.ts",
  "src/server/adapters/index.ts",
  "src/testing/index.ts",
  "src/cli/keygen.ts",
];

createBundler(entries, "dist", process.cwd(), { platform: "neutral", outbase: "src" }, false)();
