import { test } from "node:test";

import * as operations from "./cases/operations.mjs";
import * as platform from "./cases/platform.mjs";
import * as revalidate from "./cases/revalidate.mjs";
import * as seo from "./cases/seo.mjs";
import { buildApp } from "./support/web.mjs";

// The app is built once, without a site URL, a CMS address or a secret. All groups use this build.
test("the fixture app", { timeout: 240_000 }, async (t) => {
  let buildLog;

  await t.test("builds without any value of the environment", async () => { buildLog = await buildApp(); });
  if (buildLog === undefined) return;

  for (const [name, { run }] of Object.entries({ platform, seo, operations, revalidate })) await t.test(name, (group) => run(group, { buildLog }));
});
