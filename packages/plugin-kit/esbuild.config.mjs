import { createBundler } from "@nexload-sdk/bundler";

// `api` runs on the API server and must not import `payload`; `cms` is the Payload side.
createBundler(["src/api/index.ts", "src/cms/index.ts"], "dist", process.cwd(), { platform: "neutral", outbase: "src" }, false)();
