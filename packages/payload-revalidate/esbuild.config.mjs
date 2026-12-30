import { buildPackage } from "@nexload-sdk/bundler";

await buildPackage({
  entryPoints: [
    "src/index.ts",
    "src/wire.ts",
    "src/visibility.ts",
    "src/own-tags.ts",
    "src/localized.ts",
    "src/lane.ts",
    "src/revalidator.ts",
    "src/sender.ts",
    "src/next/index.ts",
    "src/next/handler.ts",
    "src/testing.ts",
  ],
});
