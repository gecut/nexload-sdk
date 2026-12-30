import { fileURLToPath } from "node:url";

import { buildPackage } from "@nexload-sdk/bundler";

const browserContext = fileURLToPath(new URL("./src/context.browser.ts", import.meta.url));

const useBrowserContext = {
  name: "logger-browser-context",
  setup(build) {
    build.onResolve({ filter: /^\.\/context\.node\.js$/ }, () => ({ path: browserContext }));
  },
};

await buildPackage({
  entryPoints: ["src/index.ts", "src/testing.ts"],
  extraBuilds: [{
    entryPoints: ["src/index.browser.ts"],
    outfile: "dist/index.browser.js",
    platform: "browser",
    alias: { pino: "pino/browser.js" },
    // The bundler of the application replaces `process.env.NODE_ENV`, so this one expression must stay as it is.
    define: { process: "browserProcess", "process.env.NODE_ENV": "process.env.NODE_ENV" },
    inject: [browserContext],
    plugins: [useBrowserContext],
  }],
});
