import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { mkdtemp, rm } from "node:fs/promises";
import net from "node:net";
import { tmpdir } from "node:os";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";

import { startCmsServer } from "../fixtures/cms-server.mjs";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const packageRoot = path.resolve(__dirname, "../..");
const nextAppDir = path.resolve(packageRoot, "test/fixtures/next-app");
const nextBin = path.resolve(packageRoot, "node_modules/.bin/next");

const BUILD_TIMEOUT_MS = 5 * 60_000;
const START_TIMEOUT_MS = 30_000;

async function getFreePort() {
  return new Promise((resolve, reject) => {
    const server = net.createServer();
    server.unref();
    server.once("error", reject);
    server.listen(0, "127.0.0.1", () => {
      const address = server.address();
      const port = typeof address === "object" && address ? address.port : 0;
      server.close((err) => (err ? reject(err) : resolve(port)));
    });
  });
}

function runCommand(command, args, { cwd, env, timeoutMs }) {
  return new Promise((resolve, reject) => {
    const child = spawn(command, args, {
      cwd,
      env,
      stdio: ["ignore", "pipe", "pipe"],
    });

    let stdout = "";
    let stderr = "";
    child.stdout.on("data", (chunk) => {
      stdout += chunk.toString();
    });
    child.stderr.on("data", (chunk) => {
      stderr += chunk.toString();
    });

    const timer = setTimeout(() => {
      child.kill("SIGKILL");
      reject(new Error(`Command timed out after ${timeoutMs}ms: ${command} ${args.join(" ")}`));
    }, timeoutMs);

    child.once("error", (error) => {
      clearTimeout(timer);
      reject(error);
    });

    child.once("exit", (code, signal) => {
      clearTimeout(timer);
      if (code === 0) {
        resolve({ stdout, stderr });
      } else {
        reject(
          new Error(
            `Command exited with code ${code} (signal ${signal}): ${command} ${args.join(" ")}\n${stdout}\n${stderr}`,
          ),
        );
      }
    });
  });
}

async function waitForHttpReady(url, child, timeoutMs) {
  const deadline = Date.now() + timeoutMs;
  let lastError;

  while (Date.now() < deadline) {
    if (child.exitCode !== null) {
      throw new Error(`Next server exited prematurely with code ${child.exitCode}`);
    }

    try {
      const res = await fetch(url, { redirect: "manual" });
      if (res.ok) {
        return;
      }
      lastError = new Error(`HTTP ${res.status}`);
    } catch (error) {
      lastError = error;
    }

    await new Promise((r) => setTimeout(r, 250));
  }

  throw new Error(`Timed out waiting for ${url}: ${lastError?.message ?? "unknown error"}`);
}

async function killProcess(child) {
  if (!child || child.exitCode !== null) {
    return;
  }

  child.kill("SIGTERM");
  await new Promise((resolve) => {
    const timer = setTimeout(() => {
      if (child.exitCode === null) {
        child.kill("SIGKILL");
      }
      resolve();
    }, 5000);

    child.once("exit", () => {
      clearTimeout(timer);
      resolve();
    });
  });
}

test("Next.js HTTP acceptance fixture", { timeout: BUILD_TIMEOUT_MS + 60_000 }, async (t) => {
  const directory = await mkdtemp(path.join(tmpdir(), "nexload-seo-http-"));
  const cms = await startCmsServer({ directory });
  const nextPort = await getFreePort();
  const siteUrl = `http://127.0.0.1:${nextPort}`;
  let nextProcess = null;

  t.after(async () => {
    await killProcess(nextProcess);
    await cms.close();
    await rm(directory, { recursive: true, force: true });
  });

  const nextEnv = {
    ...process.env,
    CMS_URL: cms.url,
    SITE_URL: siteUrl,
    NEXT_TELEMETRY_DISABLED: "1",
  };

  // One build serves every environment: the CMS and the site URL are known only to the running server.
  const buildEnv = { ...nextEnv };
  delete buildEnv.CMS_URL;
  delete buildEnv.SITE_URL;

  await runCommand(nextBin, ["build"], {
    cwd: nextAppDir,
    env: buildEnv,
    timeoutMs: BUILD_TIMEOUT_MS,
  });

  nextProcess = spawn(nextBin, ["start", "-p", String(nextPort), "-H", "127.0.0.1"], {
    cwd: nextAppDir,
    env: nextEnv,
    stdio: ["ignore", "pipe", "pipe"],
  });

  let nextLogs = "";
  nextProcess.stdout.on("data", (chunk) => {
    nextLogs += chunk.toString();
  });
  nextProcess.stderr.on("data", (chunk) => {
    nextLogs += chunk.toString();
  });

  try {
    await waitForHttpReady(`${siteUrl}/robots.txt`, nextProcess, START_TIMEOUT_MS);
  } catch (error) {
    throw new Error(`${error.message}\nNext.js logs:\n${nextLogs}`);
  }

  let postId;

  await t.test("1. publish post slug a with </script> in title", async () => {
    const created = await cms.payload.create({
      collection: "posts",
      data: {
        title: "Hello </script> World",
        slug: "a",
        content: "Body A",
        _status: "published",
      },
    });
    postId = created.id;

    const res = await fetch(`${siteUrl}/blog/a`, { redirect: "manual" });
    assert.equal(res.status, 200);
    const html = await res.text();

    const canonicalMatches = html.match(/<link\b[^>]*rel="canonical"[^>]*>/gi) ?? [];
    assert.equal(canonicalMatches.length, 1, "expected exactly one canonical link");

    const jsonLdMatch = html.match(
      /<script\b[^>]*type="application\/ld\+json"[^>]*>([\s\S]*?)<\/script>/i,
    );
    assert.ok(jsonLdMatch, "expected JSON-LD script block");
    assert.equal(
      jsonLdMatch[1].toLowerCase().includes("</script>"),
      false,
      "JSON-LD payload must not contain unescaped </script>",
    );
    const parsed = JSON.parse(jsonLdMatch[1]);
    assert.ok(parsed);
  });

  await t.test("2. sitemap.xml contains /blog/a", async () => {
    const res = await fetch(`${siteUrl}/sitemap.xml`, { redirect: "manual" });
    assert.equal(res.status, 200);
    const xml = await res.text();
    assert.ok(xml.includes("/blog/a"), "expected sitemap.xml to include /blog/a");
  });

  await t.test("3. autosave slug b (draft) leaves /blog/a at 200", async () => {
    await cms.payload.update({
      collection: "posts",
      id: postId,
      data: {
        slug: "b",
      },
      draft: true,
      autosave: true,
    });

    const res = await fetch(`${siteUrl}/blog/a`, { redirect: "manual" });
    assert.equal(res.status, 200);
  });

  await t.test("4. publish slug b redirects /blog/a -> /blog/b with 308 and no-store", async () => {
    await cms.payload.update({
      collection: "posts",
      id: postId,
      data: {
        slug: "b",
        _status: "published",
      },
    });

    const redirectRes = await fetch(`${siteUrl}/blog/a`, { redirect: "manual" });
    assert.equal(redirectRes.status, 308);
    const location = redirectRes.headers.get("location") ?? "";
    assert.ok(location.endsWith("/blog/b"), `expected location to end with /blog/b, got: ${location}`);
    const cacheControl = redirectRes.headers.get("cache-control") ?? "";
    assert.ok(
      cacheControl.toLowerCase().includes("no-store"),
      `expected cache-control to contain no-store, got: ${cacheControl}`,
    );

    const targetRes = await fetch(`${siteUrl}/blog/b`, { redirect: "manual" });
    assert.equal(targetRes.status, 200);
  });

  await t.test("5. unpublish returns 404 for /blog/a and /blog/b and removes from sitemap", async () => {
    await cms.payload.update({
      collection: "posts",
      id: postId,
      data: {
        _status: "draft",
      },
    });

    const resA = await fetch(`${siteUrl}/blog/a`, { redirect: "manual" });
    assert.equal(resA.status, 404);

    const resB = await fetch(`${siteUrl}/blog/b`, { redirect: "manual" });
    assert.equal(resB.status, 404);

    const sitemapRes = await fetch(`${siteUrl}/sitemap.xml`, { redirect: "manual" });
    assert.equal(sitemapRes.status, 200);
    const xml = await sitemapRes.text();
    assert.equal(xml.includes("/blog/a"), false, "sitemap must not include /blog/a after unpublish");
    assert.equal(xml.includes("/blog/b"), false, "sitemap must not include /blog/b after unpublish");
  });

  await t.test("6. robots.txt blocks GPTBot and names the sitemap of the running server", async () => {
    const res = await fetch(`${siteUrl}/robots.txt`, { redirect: "manual" });
    assert.equal(res.status, 200);
    const text = await res.text();
    assert.match(text, /User-agent:\s*GPTBot\r?\nDisallow:\s*\//i);
    assert.ok(text.includes(`Sitemap: ${siteUrl}/sitemap.xml`), text);
  });

  await t.test("7. live Persian slug wins over stored redirect", async () => {
    const persianPost = await cms.payload.create({
      collection: "posts",
      data: {
        title: "سلام",
        slug: "سلام",
        content: "Original Persian post",
        _status: "published",
      },
    });

    await cms.payload.update({
      collection: "posts",
      id: persianPost.id,
      data: {
        slug: "salam2",
        _status: "published",
      },
    });

    await cms.payload.create({
      collection: "posts",
      data: {
        title: "سلام جدید",
        slug: "سلام",
        content: "New Persian post",
        _status: "published",
      },
    });

    const res = await fetch(`${siteUrl}/blog/%D8%B3%D9%84%D8%A7%D9%85`, {
      redirect: "manual",
    });
    assert.equal(res.status, 200);
    const html = await res.text();
    assert.ok(html.includes("سلام جدید"), "expected new live post title in HTML");
  });

  await t.test("8. sitemap.xml paginates across 51 published posts", async () => {
    for (let i = 1; i <= 51; i += 1) {
      await cms.payload.create({
        collection: "posts",
        data: {
          title: `Post ${i}`,
          slug: `p${i}`,
          content: `Body ${i}`,
          _status: "published",
        },
      });
    }

    const res = await fetch(`${siteUrl}/sitemap.xml`, { redirect: "manual" });
    assert.equal(res.status, 200);
    const xml = await res.text();
    for (let i = 1; i <= 51; i += 1) {
      assert.ok(xml.includes(`/blog/p${i}</loc>`), `expected sitemap.xml to include /blog/p${i}`);
    }
  });

  await t.test("9. custom redirects answer 308 with their own location and no-store", async () => {
    const rows = [
      ["/blog/custom-path/", "/shop", `${siteUrl}/shop`],
      ["/blog/custom-url", "https://other.example/x", "https://other.example/x"],
    ];

    for (const [from, url, expected] of rows) {
      const row = await cms.payload.create({
        collection: "redirects",
        data: { from, to: { type: "custom", url } },
      });

      const res = await fetch(`${siteUrl}${row.from}`, { redirect: "manual" });
      assert.equal(res.status, 308, from);
      // Next.js may write a location on its own host without the host.
      assert.equal(new URL(res.headers.get("location") ?? "", siteUrl).href, expected);
      assert.match(res.headers.get("cache-control") ?? "", /no-store/i);
    }
  });
});
