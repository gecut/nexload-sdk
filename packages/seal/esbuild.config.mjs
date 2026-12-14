import { createBundler } from "@nexload-sdk/bundler";

const entries = [
  "src/index.ts",
  "src/open/index.ts",
  // Built on its own so unit tests can drive it with a fake clock.
  "src/open/cache.ts",
];

createBundler(entries, "dist", process.cwd(), { platform: "neutral", outbase: "src" }, false)();
