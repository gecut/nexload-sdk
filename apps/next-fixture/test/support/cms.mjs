import { once } from "node:events";
import { createServer } from "node:http";

/** The address of the operation, for `calls` and `failing`. */
export const CHECK_STOCK = "/api/operations/inventory/checkStock";

const titleOf = (slug) => `Title of ${slug}`;

const toDocument = (folder, slug) => ({ id: slug, path: `/${folder}/${slug}`, title: titleOf(slug), meta: {} });

const toPost = (slug) => ({
  ...toDocument("blog", slug),
  entity: { kind: "article", author: { id: "1", name: "Writer" } },
  publishedAt: "2026-01-01T00:00:00.000Z",
});

function readRoute(state, path) {
  const slug = state.posts.find((post) => path === `/blog/${post}`);

  if (slug !== undefined) return { kind: "page", page: toPost(slug) };
  if (Object.hasOwn(state.redirects, path)) return { kind: "redirect", location: state.redirects[path] };

  return { kind: "missing" };
}

async function readJson(request) {
  let text = "";

  for await (const chunk of request.setEncoding("utf8")) text += chunk;

  return JSON.parse(text);
}

/** What the CMS answers, as a status and a body. */
async function answer(state, request, { pathname, searchParams }) {
  const missing = [404, { error: "Not found" }];

  if (state.isDown || state.failing.has(pathname)) return [503, { error: "Unavailable" }];

  if (pathname === CHECK_STOCK && request.method === "POST") {
    const { sku } = await readJson(request);
    const available = state.stock[sku] ?? 0;

    return available > 0
      ? [200, { available, sku }]
      : [409, { code: "OUT_OF_STOCK", data: { available: 0 }, defined: true, message: "Out of stock.", status: 409 }];
  }

  if (request.method !== "GET") return missing;

  switch (pathname) {
    case "/api/seo/settings": return [200, { general: { siteName: "Fixture" } }];
    case "/api/seo/route": return [200, readRoute(state, searchParams.get("path"))];
    case "/api/seo/sitemap/posts": return [200, { docs: state.posts.map(toPost), hasNextPage: false }];
    case "/api/seo/sitemap/products": return [200, { docs: state.products.map((slug) => toDocument("products", slug)), hasNextPage: false }];
    case "/items": return [200, state.items];
  }

  const [, slug] = /^\/items\/([^/]+)$/u.exec(pathname) ?? [];

  return slug !== undefined && Object.hasOwn(state.items, slug) ? [200, { slug, value: state.items[slug] }] : missing;
}

/** Starts the CMS on a free port of 127.0.0.1. A test changes `state` and reads `calls`, which counts by path. */
export async function startCms() {
  const state = { failing: new Set(), isDown: false, items: {}, posts: ["a", "b"], products: ["cup"], redirects: { "/blog/old": "/blog/a" }, stock: {} };
  const calls = new Map();
  const server = createServer(async (request, response) => {
    const url = new URL(request.url, "http://cms.example");

    calls.set(url.pathname, (calls.get(url.pathname) ?? 0) + 1);

    const [status, body] = await answer(state, request, url);

    response.writeHead(status, { "content-type": "application/json" }).end(JSON.stringify(body));
  });

  await once(server.listen(0, "127.0.0.1"), "listening");

  return {
    calls,
    state,
    url: `http://127.0.0.1:${server.address().port}`,
    async close() {
      const closed = once(server, "close");

      server.close();
      server.closeAllConnections();
      await closed;
    },
  };
}
