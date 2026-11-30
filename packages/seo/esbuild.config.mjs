import { copyFile, mkdir } from "node:fs/promises";
import { createBundler } from "@nexload-sdk/bundler";

let copiedCss = false;

process.on("beforeExit", async () => {
  if (copiedCss) return;
  copiedCss = true;
  await mkdir("dist/payload", { recursive: true });
  await copyFile("src/payload/admin.css", "dist/payload/admin.css");
});

createBundler(
  ["src/index.ts", "src/internal.ts", "src/next/index.ts", "src/payload/index.ts"],
  "dist",
  process.cwd(),
  { platform: "neutral", outbase: "src" },
  false,
)();
