import { buildPackage } from "@nexload-sdk/bundler";

await buildPackage({
  entryPoints: [
    "src/index.ts",
    "src/client/index.ts",
    "src/cms/index.ts",
    "src/contract/index.ts",
    "src/errors/index.ts",
    "src/plugins/timeout/index.ts",
    "src/server/index.ts",
  ],
  esbuild: { platform: "neutral" },
});
