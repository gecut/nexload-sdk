import http from "node:http";
import path from "node:path";

import { createTestLogger } from "@nexload-sdk/logger/testing";
import { sqliteAdapter } from "@payloadcms/db-sqlite";
import { getPayload } from "payload";

import { toRedirectKey, toSeoDocument } from "../../dist/index.js";
import { createSeoFixtureConfig } from "../integration/fixture.mjs";

function safeDecodeSegment(segment) {
  try {
    return decodeURIComponent(segment);
  } catch {
    return segment;
  }
}

function sendJson(res, status, body) {
  res.writeHead(status, { "content-type": "application/json; charset=utf-8" });
  res.end(JSON.stringify(body));
}

export async function startCmsServer({ directory, port = 0 }) {
  const { logger } = createTestLogger();
  const config = await createSeoFixtureConfig({
    db: sqliteAdapter({
      client: { url: `file:${path.join(directory, "db.sqlite")}` },
      transactionOptions: {},
    }),
    logger,
  });

  const payload = await getPayload({
    key: `nexload-seo-http-${Date.now()}-${Math.random().toString(36).slice(2)}`,
    config,
  });

  const server = http.createServer(async (req, res) => {
    try {
      const url = new URL(req.url ?? "/", "http://127.0.0.1");

      if (req.method === "GET" && url.pathname === "/seo/route") {
        const rawPath = url.searchParams.get("path") ?? "/";
        const decodedPath = rawPath.startsWith("/") ? rawPath : `/${rawPath}`;

        if (decodedPath.startsWith("/blog/")) {
          const rawSlug = decodedPath.slice("/blog/".length);
          const slug = safeDecodeSegment(rawSlug);
          if (slug && !slug.includes("/")) {
            const posts = await payload.find({
              collection: "posts",
              where: {
                and: [
                  { slug: { equals: slug } },
                  { _status: { equals: "published" } },
                ],
              },
              draft: false,
              depth: 1,
              limit: 1,
              overrideAccess: false,
            });

            if (posts.docs.length > 0) {
              const doc = posts.docs[0];
              const docPath = `/blog/${doc.slug}`;
              if (toRedirectKey(docPath) === toRedirectKey(decodedPath)) {
                sendJson(res, 200, {
                  kind: "page",
                  page: toSeoDocument(doc, { path: docPath }),
                });
                return;
              }
            }
          }
        }

        const redirectKey = toRedirectKey(decodedPath);
        const redirects = await payload.find({
          collection: "redirects",
          where: { from: { equals: redirectKey } },
          depth: 0,
          limit: 1,
          overrideAccess: true,
        });

        if (redirects.docs.length > 0) {
          const row = redirects.docs[0];
          const ref = row.to?.reference;
          if (row.to?.type === "reference" && ref?.relationTo === "posts" && ref.value) {
            const targetId = typeof ref.value === "object" ? ref.value.id : ref.value;
            const targets = await payload.find({
              collection: "posts",
              where: {
                and: [
                  { id: { equals: targetId } },
                  { _status: { equals: "published" } },
                ],
              },
              draft: false,
              depth: 0,
              limit: 1,
              overrideAccess: false,
            });

            if (targets.docs.length > 0 && targets.docs[0].slug) {
              sendJson(res, 200, {
                kind: "redirect",
                location: `/blog/${targets.docs[0].slug}`,
              });
              return;
            }
          }

          if (row.to?.type === "custom" && row.to.url) {
            sendJson(res, 200, { kind: "redirect", location: row.to.url });
            return;
          }
        }

        sendJson(res, 200, { kind: "missing" });
        return;
      }

      if (req.method === "GET" && url.pathname === "/seo/settings") {
        const settings = await payload.findGlobal({
          slug: "seo-settings",
          depth: 1,
          overrideAccess: false,
        });
        sendJson(res, 200, settings);
        return;
      }

      if (req.method === "GET" && url.pathname === "/seo/sitemap/posts") {
        const pageParam = Number(url.searchParams.get("page") ?? "1");
        const page = Number.isFinite(pageParam) && pageParam >= 1 ? Math.floor(pageParam) : 1;

        const posts = await payload.find({
          collection: "posts",
          where: { _status: { equals: "published" } },
          draft: false,
          depth: 1,
          limit: 25,
          page,
          overrideAccess: false,
        });

        sendJson(res, 200, {
          docs: posts.docs.map((doc) => toSeoDocument(doc, { path: `/blog/${doc.slug}` })),
          hasNextPage: posts.hasNextPage,
        });
        return;
      }

      sendJson(res, 404, { error: "Not found" });
    } catch (error) {
      sendJson(res, 500, {
        error: error instanceof Error ? error.message : String(error),
      });
    }
  });

  await new Promise((resolve, reject) => {
    server.once("error", reject);
    server.listen(port, "127.0.0.1", resolve);
  });

  const address = server.address();
  const actualPort = typeof address === "object" && address ? address.port : port;
  const url = `http://127.0.0.1:${actualPort}`;

  return {
    url,
    payload,
    async close() {
      await new Promise((resolve) => server.close(resolve));
      await payload.db?.destroy?.();
    },
  };
}
