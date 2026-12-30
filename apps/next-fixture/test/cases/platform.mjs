import assert from "node:assert/strict";
import { readdir, readFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { formatJalali } from "@nexload-sdk/persian/date";

import { readElement } from "../support/html.mjs";
import { readRecipe } from "../support/recipes.mjs";
import { startWeb, until } from "../support/web.mjs";

const app = new URL("../../", import.meta.url);
const buildFolder = fileURLToPath(new URL(".next", app));
const TOKEN = "diagnostics-token";
const CHECK_RAN = '"event":"fixture.check.ran"';
const SHUTDOWN_COMPLETED = '"event":"fixture.shutdown.completed"';

/** The files of the build for which `matches` is true, as paths in `.next`. The cache is no part of what is deployed. */
async function builtFiles(matches) {
  const entries = await readdir(buildFolder, { recursive: true, withFileTypes: true });
  const files = entries.filter((entry) => entry.isFile())
    .map(({ name, parentPath }) => path.relative(buildFolder, path.join(parentPath, name)))
    .filter((file) => !file.startsWith(`cache${path.sep}`));

  assert.ok(files.length > 0);

  const matched = [];

  for (const file of files) if (matches(file, await readFile(path.join(buildFolder, file), "utf8"))) matched.push(file);

  return matched;
}

export async function run(t, { buildLog }) {
  const web = await startWeb({ HEALTHCHECK_DIAGNOSTICS_TOKEN: TOKEN, RELEASE: "r1" });

  t.after(() => web.stop());

  const runs = (server = web) => server.log().split(CHECK_RAN).length - 1;

  /** Waits for the line of the next run. The lines come in order, so an earlier run without a line is counted here too. */
  async function countRuns(expected) {
    await until(async () => runs(), (count) => count >= expected);

    return runs();
  }

  await t.test("the build output holds no local URL", async () => {
    // A URL, not the word: Next.js and the URL check of seo hold `localhost` themselves.
    const localUrl = /https?:\/\/(?:localhost|127\.0\.0\.1|\[::1\])(?::\d|[/"'`])/u;

    assert.match('url:"http://localhost:3000"', localUrl);
    assert.deepEqual(await builtFiles((file, text) => !file.endsWith(".map") && localUrl.test(text)), []);
    // What a visitor gets holds not even the word.
    assert.deepEqual(await builtFiles((file, text) => /\.(?:html|rsc|body|meta)$/u.test(file) && /localhost|127\.0\.0\.1/u.test(text)), []);
  });

  await t.test("a page that logs and makes a trace id is prerendered", async () => {
    assert.match(buildLog, /"event":"fixture\.page\.degraded"/u);

    const built = await readFile(new URL(".next/server/app/logged.html", app), "utf8");
    const [, traceId] = /data-trace="([0-9a-f-]{36})"/u.exec(built) ?? [];

    assert.ok(traceId, "the built page has its trace id");
    assert.ok((await web.get("/logged")).text.includes(`data-trace="${traceId}"`));
  });

  await t.test("no health check runs in the build, and each request runs them", async () => {
    assert.doesNotMatch(buildLog, /fixture\.check\.ran/u);

    for (const [index, route] of ["/api/health/ready", "/api/health/ready", "/api/metrics"].entries()) {
      const answer = await web.get(route);

      assert.equal(answer.status, 200, route);
      assert.match(answer.headers.get("cache-control"), /no-store/u);
      assert.equal(await countRuns(index + 1), index + 1, route);
    }

    assert.match((await web.get("/api/metrics")).text, /nexload_health_status\{/u);
    assert.equal(await countRuns(4), 4);
  });

  await t.test("diagnostics refuse a wrong token and run nothing", async () => {
    const before = runs();
    const read = (token) => web.get("/api/health/diagnostics", token && { headers: { authorization: `Bearer ${token}` } });

    assert.equal((await read()).status, 401);
    assert.equal((await read("wrong")).status, 401);

    const allowed = await read(TOKEN);

    assert.equal(allowed.status, 200);
    assert.deepEqual(JSON.parse(allowed.text).checks.map(({ name, status }) => ({ name, status })), [{ name: "fixture", status: "ok" }]);
    assert.equal(await countRuns(before + 1), before + 1, "only the request with the token ran the check");
  });

  await t.test("diagnostics without a token on the server answer 503 and run nothing", async () => {
    const other = await startWeb();

    try {
      const refused = await other.get("/api/health/diagnostics", { headers: { authorization: `Bearer ${TOKEN}` } });

      assert.equal(refused.status, 503);
      assert.match(refused.text, /HEALTHCHECK_TOKEN_MISSING/u);

      // The run of this request writes its line after the ones of an earlier run.
      assert.equal((await other.get("/api/health/ready")).status, 200);
      await until(async () => runs(other), (count) => count > 0);
      assert.equal(runs(other), 1);
    } finally {
      await other.stop();
    }
  });

  await t.test("configureLogger in instrumentation.ts holds for pages and routes", async () => {
    for (const [address, event] of [["/relative", "fixture.page.rendered"], ["/api/health/ready", "fixture.check.ran"]]) {
      assert.equal((await web.get(address)).status, 200, address);

      const line = await until(async () => web.log().split("\n").find((text) => text.includes(`"event":"${event}"`)), Boolean);
      const { release, service } = JSON.parse(line);

      assert.deepEqual({ release, service }, { release: "r1", service: "next-fixture" }, address);
    }
  });

  await t.test("with NEXT_MANUAL_SIG_HANDLE the app drains and ends itself", async () => {
    const other = await startWeb({ DRAIN_MS: "2000", NEXT_MANUAL_SIG_HANDLE: "1", WEB_REVALIDATION_SECRET: "unused", WEB_URL: "http://web.example" });
    let ended;

    try {
      for (const route of ["/api/health/ready", "/"]) assert.equal((await other.get(route)).status, 200, route);

      ended = other.stop("SIGTERM");
      await until(async () => (await other.get("/api/health/ready")).status, (status) => status === 503);
      assert.equal((await other.get("/")).status, 200, "a page during the drain");
      assert.deepEqual(await Promise.all([ended, other.stop("SIGTERM")]), Array.from({ length: 2 }, () => ({ code: 0, signal: null })));
      assert.equal(other.log().split(SHUTDOWN_COMPLETED).length - 1, 1, other.log());
    } finally {
      await other.stop("SIGKILL");
      await ended;
    }
  });

  await t.test("without NEXT_MANUAL_SIG_HANDLE Next.js ends the process itself", async () => {
    const other = await startWeb({ DRAIN_MS: "2000" });

    assert.deepEqual(await other.stop("SIGTERM"), { code: 143, signal: null });
    assert.ok(!other.log().includes(SHUTDOWN_COMPLETED));
  });

  await t.test("relative time works in the three documented ways", async () => {
    const recent = new Date(Date.now() - 2 * 60 * 60 * 1000).toISOString();
    const { status, text } = await web.get(`/relative?at=${encodeURIComponent(recent)}`);

    assert.equal(status, 200);
    assert.equal(readElement(text, "cached"), "۱ فروردین ۱۴۰۳");
    assert.ok(text.includes('<time dateTime="2024-03-20">۱ فروردین ۱۴۰۳</time>'));
    // Two hours before this request, which no build can know.
    assert.ok(text.includes(`<time dateTime="${recent}">۲ ساعت پیش</time>`));
    // The browser replaces this text in an effect, so the server sends the fixed one.
    assert.equal(readElement(text, "later"), formatJalali(recent));
    assert.equal(readElement(text, "rendered"), "۱ فروردین ۱۴۰۳");

    // The build stores the cached label. The parts that read the clock wait for a request.
    const built = await readFile(new URL(".next/server/app/relative.html", app), "utf8");

    assert.equal(readElement(built, "cached"), "۱ فروردین ۱۴۰۳");
    assert.doesNotMatch(built, /<time|id="rendered"/u);
  });

  await t.test("recipes of the READMEs are the files of the app", async () => {
    for (const file of ["app/api/health/ready/route.ts", "app/api/metrics/route.ts"]) {
      assert.equal(await readFile(new URL(file, app), "utf8"), readRecipe("packages/healthcheck/next/README.md", file), file);
    }

    // These blocks do not name their file. The one of persian stands in a list, so its lines are indented.
    for (const [file, readme, indent] of [
      ["app/api/health/diagnostics/route.ts", "packages/healthcheck/next/README.md", ""],
      ["app/relative/_posted-at.tsx", "packages/persian/README.md", "  "],
    ]) {
      const block = `\n${await readFile(new URL(file, app), "utf8")}`.replaceAll(/^(?=.)/gmu, indent);

      assert.ok((await readFile(new URL(`../../${readme}`, app), "utf8")).includes(`${block}${indent}\`\`\``), file);
    }
  });
}
