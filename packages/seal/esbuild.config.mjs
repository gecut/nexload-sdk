import { createBundler } from "@nexload-sdk/bundler";

const entries = [
  "src/index.ts",
];

createBundler(entries, "dist", process.cwd(), { platform: "neutral", outbase: "src" }, false)();
