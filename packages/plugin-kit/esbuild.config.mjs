import { buildPackage } from "@nexload-sdk/bundler";

// `api` runs on the API server and must not import `payload`; `cms` is the Payload side.
await buildPackage({ entryPoints: ["src/api/index.ts", "src/cms/index.ts"], esbuild: { platform: "neutral" } });
