import { createBundler } from "@nexload-sdk/bundler";

const entries = [
  "src/index.ts",
  "src/open/index.ts",
  // Built on its own so unit tests can drive it with a fake clock.
  "src/open/cache.ts",
  "src/payload/index.ts",
  // Pure helpers of the admin component, built on their own so unit tests can import them.
  "src/payload/client/helpers.ts",
];

createBundler(entries, "dist", process.cwd(), { platform: "neutral", outbase: "src" }, false)();
