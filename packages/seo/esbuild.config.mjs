import { buildPackage } from "@nexload-sdk/bundler";

await buildPackage({
  entryPoints: ["src/index.ts", "src/internal.ts", "src/next/index.ts", "src/payload/index.ts"],
  esbuild: { platform: "neutral" },
  copy: { "src/payload/admin.css": "payload/admin.css" },
});
