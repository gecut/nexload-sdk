import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

import { startCms } from "../support/cms.mjs";
import { readJsonLd } from "../support/html.mjs";
import { readRecipe } from "../support/recipes.mjs";
import { startWeb, until } from "../support/web.mjs";

const app = new URL("../../", import.meta.url);
const SITE = "https://one.example";

/** Starts a CMS and an app that has read nothing yet. Both end with the case. */
async function startBoth(t) {
  const cms = await startCms();

  t.after(() => cms.close());

  const web = await startWeb({ CMS_URL: cms.url, SITE_URL: SITE });

  t.after(() => web.stop());

  return { cms, web };
}

/** The nodes of this type in the one JSON-LD block of a page. */
function readNodes(html, type) {
  const blocks = readJsonLd(html);

  assert.equal(blocks.length, 1, "one JSON-LD block");

  return blocks[0]["@graph"].filter((node) => node["@type"] === type);
}

export async function run(t, { buildLog }) {
  const { cms, web } = await startBoth(t);

  await t.test("one build serves the site URL of each server", async () => {
    for (const site of [SITE, "https://two.example"]) {
      const other = await startWeb({ CMS_URL: cms.url, SITE_URL: site });

      try {
        assert.ok((await other.get("/robots.txt")).text.includes(`Sitemap: ${site}/sitemap.xml`), site);

        for (const path of ["/sitemap.xml", "/products/sitemap.xml"]) {
          assert.ok((await other.get(path)).text.includes(`<loc>${site}/blog/a</loc>`), `${site}${path}`);
        }
      } finally {
        await other.stop();
      }
    }
  });

  const expected = {
    "/sitemap.xml": ["/blog/a", "/blog/b"],
    "/products/sitemap.xml": ["/products/cup", "/blog/a", "/blog/b"],
  };

  for (const [path, addresses] of Object.entries(expected)) {
    await t.test(`${path}: a failed source is not stored`, async (t) => {
      const fresh = await startBoth(t);

      fresh.cms.state.failing.add("/api/seo/sitemap/posts");
      assert.equal((await fresh.web.get(path)).status, 500);

      fresh.cms.state.failing.clear();

      const { status, text } = await fresh.web.get(path);
      const found = [...text.matchAll(/<loc>([^<]*)<\/loc>/gu)].map(([, address]) => address);

      assert.equal(status, 200);
      assert.deepEqual(found, addresses.map((address) => `${SITE}${address}`));

      fresh.cms.state.isDown = true;
      assert.equal((await fresh.web.get(path)).text, text, "the complete sitemap stays when the CMS is down");
    });
  }

  await t.test("a page has one canonical link and one JSON-LD block", async () => {
    const { status, text } = await web.get("/blog/a");
    const canonical = text.match(/<link\b[^>]*rel="canonical"[^>]*>/gu) ?? [];

    assert.equal(status, 200);
    assert.equal(canonical.length, 1);
    assert.ok(canonical[0].includes(`href="${SITE}/blog/a"`), canonical[0]);
    assert.deepEqual(readNodes(text, "Article").map(({ headline }) => headline), ["Title of a"]);
  });

  await t.test("proxy.ts answers an old address with 308 and an unknown one with 404", async () => {
    const old = await web.get("/blog/old");

    assert.equal(old.status, 308);
    assert.equal(new URL(old.headers.get("location"), web.url).pathname, "/blog/a");
    assert.match(old.headers.get("cache-control"), /no-store/u);

    // As behind a proxy that ends TLS.
    const unknown = await web.get("/blog/none", { headers: { "x-forwarded-proto": "https" } });

    assert.equal(unknown.status, 404);
    // Next.js sends `s-maxage=31536000` here when the proxy sets nothing.
    assert.equal(unknown.headers.get("cache-control"), "no-store");
    // The matcher leaves out the list page, which the CMS does not know.
    assert.equal((await web.get("/blog")).status, 200);
  });

  await t.test("a failed lookup leaves the answer to the page", async () => {
    const failures = () => web.log().split('"event":"cms.lookup.failed"').length - 1;

    assert.equal((await web.get("/blog/a")).status, 200);
    assert.equal(failures(), 0);

    cms.state.failing.add("/api/seo/route");

    const { status, text } = await web.get("/blog/a");

    cms.state.failing.clear();
    assert.equal(status, 200);
    assert.ok(text.includes("<h1>Title of a</h1>"));
    assert.equal(await until(async () => failures(), (count) => count > 0), 1);
  });

  await t.test("a warning of seo does not end a prerender", async () => {
    assert.match(buildLog, /"event":"seo\.schema\.offer_skipped"/u);

    const [product, ...others] = readNodes(await readFile(new URL(".next/server/app/product.html", app), "utf8"), "Product");

    assert.deepEqual(others, []);
    assert.equal(product.name, "Cup");
    assert.ok(!("offers" in product));
  });

  await t.test("the SEO recipes are the files of the app", async () => {
    for (const file of ["lib/seo.ts", "app/blog/[slug]/page.tsx", "app/sitemap.ts", "app/robots.ts", "proxy.ts"]) {
      const text = await readFile(new URL(file, app), "utf8");

      for (const document of ["packages/seo/README.md", "skills/seo/references/integration.md"]) {
        assert.equal(text, readRecipe(document, file), `${file} in ${document}`);
      }
    }
  });
}
