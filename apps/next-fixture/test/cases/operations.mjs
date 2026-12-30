import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

import { CHECK_STOCK, startCms } from "../support/cms.mjs";
import { readElement } from "../support/html.mjs";
import { startWeb } from "../support/web.mjs";

export async function run(t) {
  const cms = await startCms();

  t.after(() => cms.close());

  const web = await startWeb({ CMS_URL: cms.url });

  t.after(() => web.stop());

  const stock = async (sku) => readElement((await web.get(`/stock/${sku}`)).text, "stock");

  await t.test("a declared error crosses a cached function, and only once per entry", async () => {
    cms.state.stock = { empty: 0, full: 3 };

    assert.equal(await stock("full"), "available=3");
    assert.equal(await stock("empty"), "OUT_OF_STOCK=0");
    assert.equal(await stock("empty"), "OUT_OF_STOCK=0");
    assert.equal(cms.calls.get(CHECK_STOCK), 2);
  });

  await t.test("an outage is not stored", async () => {
    cms.state.isDown = true;
    assert.equal(await stock("late"), undefined);
    assert.equal(cms.calls.get(CHECK_STOCK), 3, "the page asked the CMS");

    cms.state.isDown = false;
    cms.state.stock.late = 1;
    assert.equal(await stock("late"), "available=1");
  });

  await t.test("safe() lets notFound() and redirect() pass", async () => {
    assert.equal((await web.get("/api/safe?to=missing")).status, 404);

    const moved = await web.get("/api/safe?to=moved");

    assert.equal(moved.status, 307);
    assert.equal(new URL(moved.headers.get("location"), web.url).pathname, "/blog");

    const failed = await web.get("/api/safe?to=nowhere");

    assert.equal(failed.status, 200);
    assert.deepEqual(JSON.parse(failed.text), { error: "Error", isDefined: false });
  });

  await t.test("the contract is the one of the README", async () => {
    const [contract] = /^export const appOperations = [\s\S]*?^\}\);\n/mu.exec(await readFile(new URL("../../lib/operations.ts", import.meta.url), "utf8")) ?? [];
    const readme = await readFile(new URL("../../../../packages/payload-operations/README.md", import.meta.url), "utf8");

    assert.ok(contract && readme.includes(contract));
  });
}
