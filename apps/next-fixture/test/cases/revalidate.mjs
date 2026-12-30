import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

import { createTestLogger } from "@nexload-sdk/logger/testing";
import { createRevalidator, REVALIDATE_ENDPOINT, SIGNATURE_HEADER, signRevalidateRequest, TIMESTAMP_HEADER } from "@nexload-sdk/payload-revalidate";

import { startCms } from "../support/cms.mjs";
import { readElement } from "../support/html.mjs";
import { readRecipe } from "../support/recipes.mjs";
import { startWeb, until } from "../support/web.mjs";

const app = new URL("../../", import.meta.url);
const SECRET = "revalidation-secret";

/** What a visitor reads on one server, and the real sender of the CMS. */
function connect(web) {
  // The lines of the sender would stand between the test results.
  const revalidator = createRevalidator({ logger: createTestLogger().logger, secret: SECRET, url: web.url });

  return {
    send: (targets) => revalidator.send(targets),
    value: async (path) => readElement((await web.get(path)).text, "value"),
    /** Sends a body as it is. Without a secret it has no signature. */
    async post(body, { secret, timestamp }) {
      const text = JSON.stringify(body);
      const signed = signRevalidateRequest({ body: text, secret: secret ?? SECRET, timestamp });

      return web.get(REVALIDATE_ENDPOINT, {
        method: "POST",
        headers: {
          "content-type": "application/json",
          [TIMESTAMP_HEADER]: signed.timestamp,
          ...(secret !== undefined && { [SIGNATURE_HEADER]: signed.signature }),
        },
        body: text,
      });
    },
  };
}

export async function run(t) {
  const cms = await startCms();

  t.after(() => cms.close());

  const web = await startWeb({ CMS_URL: cms.url, WEB_REVALIDATION_SECRET: SECRET });

  t.after(() => web.stop());

  const { post, send, value } = connect(web);

  await t.test("a removed item is gone on the next request", async () => {
    cms.state.items.a = 100;
    assert.equal(await value("/items/a"), "price=100");

    delete cms.state.items.a;
    assert.equal(await value("/items/a"), "price=100", "cached before the request");

    await send({ tags: ["items"], expire: ["item:a"] });
    assert.equal(await value("/items/a"), "missing");
    assert.equal(cms.calls.get("/items/a"), 2, "the page asked the CMS again");

    // A later "max" on the same tag must not bring the old entry back.
    await send({ tags: ["item:a"] });
    assert.equal(await value("/items/a"), "missing");
  });

  await t.test("a plain tag shows the old value once and then the new one", async () => {
    cms.state.items.b = 100;
    assert.equal(await value("/items/b"), "price=100");
    assert.equal(await value("/items"), "items=b");

    cms.state.items.b = 200;
    cms.state.items.late = 1;
    await send({ tags: ["items", "item:b"] });

    for (const [path, before, after] of [["/items/b", "price=100", "price=200"], ["/items", "items=b", "items=b,late"]]) {
      assert.equal(await value(path), before);
      await until(() => value(path), (text) => text === after);
      assert.equal(await value(path), after);
    }
  });

  await t.test("a refused request changes nothing", async () => {
    cms.state.items.c = 100;
    assert.equal(await value("/items/c"), "price=100");
    delete cms.state.items.c;

    const reads = cms.calls.get("/items/c");
    const now = Math.floor(Date.now() / 1000);
    const body = { tags: ["item:c"], paths: [], expire: ["item:c"] };

    for (const how of [{ secret: "wrong" }, { secret: SECRET, timestamp: now - 120 }, { secret: undefined }]) {
      assert.equal((await post(body, how)).status, 401);
      assert.equal(await value("/items/c"), "price=100");
    }

    assert.equal(cms.calls.get("/items/c"), reads);

    // The receiver did not remember the tag as expired either, so a plain tag still serves the old value.
    await send({ tags: ["item:c"] });
    assert.equal(await value("/items/c"), "price=100");
  });

  for (const path of ["/built/x", "/built-inside/x"]) {
    await t.test(`${path}: a prebuilt page is old for one read at most after an expire`, async () => {
      // A server that has handled other changes can give a better result, so each page gets its own. It writes the new
      // page into `.next`, so this case needs the build of `buildApp` and passes once for each build.
      const fresh = await startWeb({ BUILT_LABEL: "runtime", WEB_REVALIDATION_SECRET: SECRET });

      try {
        const visitor = connect(fresh);

        assert.equal(await visitor.value(path), "label=build");
        await visitor.send({ expire: ["built:x"] });

        const [first, ...later] = [await visitor.value(path), await visitor.value(path), await visitor.value(path), await visitor.value(path)];

        assert.match(first, /^label=(?:build|runtime)$/u);
        assert.deepEqual(later, ["label=runtime", "label=runtime", "label=runtime"]);
      } finally {
        await fresh.stop();
      }
    });
  }

  await t.test("without the secret the route answers 500 and the pages stay", async () => {
    const other = await startWeb({ CMS_URL: cms.url });

    try {
      const visitor = connect(other);

      cms.state.items.d = 100;
      assert.equal(await visitor.value("/items/d"), "price=100");
      delete cms.state.items.d;

      const refused = await visitor.post({ tags: ["item:d"], paths: [], expire: ["item:d"] }, { secret: SECRET });

      assert.equal(refused.status, 500);
      assert.doesNotMatch(refused.text, /WEB_REVALIDATION_SECRET/u);
      await until(async () => other.log(), (text) => text.includes("WEB_REVALIDATION_SECRET is required"));
      assert.equal(await visitor.value("/items/d"), "price=100");
    } finally {
      await other.stop();
    }
  });

  await t.test("the receiver recipe is the file of the app", async () => {
    const file = "app/api/revalidate/route.ts";

    assert.equal(await readFile(new URL(file, app), "utf8"), readRecipe("packages/payload-revalidate/README.md", file));
  });
}
