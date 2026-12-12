import { createBundler } from "@nexload-sdk/bundler";

// Entry points that exist today. Later tasks append to this list as they add
// src/payload/index.ts, src/payload/client/index.ts, src/server/index.ts,
// src/server/adapters/index.ts, src/testing/index.ts and src/cli/keygen.ts.
const entries = [
  "src/index.ts",
  "src/server/index.ts",
  "src/server/adapters/index.ts",
  "src/testing/index.ts",
  "src/cli/keygen.ts",
];

createBundler(entries, "dist", process.cwd(), { platform: "neutral", outbase: "src" }, false)();
