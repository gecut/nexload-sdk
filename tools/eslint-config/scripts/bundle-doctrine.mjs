import { build } from "esbuild";

// esbuild keeps the hashbang from src/doctrine/cli.ts, so no banner is added.
await build({
  bundle: true,
  entryPoints: ["src/doctrine/cli.ts"],
  format: "esm",
  outfile: "dist/doctrine/doctrine.bundle.mjs",
  platform: "node",
  target: "node20",
});
