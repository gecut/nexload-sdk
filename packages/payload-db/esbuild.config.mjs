import { createBundler } from "@nexload-sdk/bundler";

createBundler(["src/index.ts"], "dist", process.cwd(), { platform: "neutral", outbase: "src" }, false)();
