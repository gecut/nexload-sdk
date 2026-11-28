import { createBundler } from "@nexload-sdk/bundler";

createBundler([
  "src/index.ts",
  "src/wire.ts",
  "src/visibility.ts",
  "src/next/index.ts",
  "src/next/handler.ts",
  "src/testing.ts",
])();
