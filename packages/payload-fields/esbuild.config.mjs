import { buildPackage } from "@nexload-sdk/bundler";
import { readFile, writeFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";

/** The build writes the style file itself, so the import of an Admin entry stays as it is. */
const ownStyles = {
  name: "own-styles",
  setup: (build) => build.onResolve({ filter: /\.css$/ }, ({ path }) => ({ path, external: true })),
};

await buildPackage({
  entryPoints: [
    "src/index.ts",
    "src/schema/index.ts",
    "src/i18n/messages.ts",
    "src/internal/validated-text.ts",
    "src/admin/validated-text-field.tsx",
    "src/admin/formatted-cell.tsx",
    "src/slug/index.ts",
    "src/search/index.ts",
    "src/date/date-text.ts",
    "src/date/index.ts",
    "src/money/index.ts",
    "src/admin/slug-field.tsx",
    "src/admin/jalali-date-field.tsx",
    "src/admin/jalali-date-cell.tsx",
    "src/admin/jalali-date-filter.tsx",
    "src/admin/money-field.tsx",
    "src/admin/money-cell.tsx",
    "src/admin/money-filter.tsx",
  ],
  esbuild: { plugins: [ownStyles] },
});

// Payload keeps its own style in this layer. So a style of the host wins, with a layer of its own or without one.
const calendar = await readFile(fileURLToPath(import.meta.resolve("react-day-picker/style.css")), "utf8");

await writeFile("dist/admin/jalali-calendar.css", `@layer payload-default {\n/* From react-day-picker (MIT License). */\n${calendar.trim()}\n}\n`);
