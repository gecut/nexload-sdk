import { buildPackage } from "@nexload-sdk/bundler";

await buildPackage({ entryPoints: ["src/index.ts", "src/payload/index.ts"], esbuild: { platform: "neutral" } });
