import assert from "node:assert/strict";
import test from "node:test";
import { toSeoSite } from "../../dist/index.js";
import { createRobots } from "../../dist/next/index.js";

function makeSite(overrides = {}) {
  return toSeoSite(
    {
      general: {
        siteName: "Shop",
        indexing: overrides.indexing ?? true,
      },
      robots: {
        aiCrawlers: overrides.aiCrawlers ?? "search-only",
        disallow: (overrides.disallow ?? []).map((path) => ({ path })),
        rules: (overrides.rules ?? []).map((rule) => ({
          userAgent: rule.userAgent,
          allow: (rule.allow ?? []).map((path) => ({ path })),
          disallow: (rule.disallow ?? []).map((path) => ({ path })),
        })),
      },
    },
    { url: "https://shop.example" },
  );
}

test("search-only preset splits search from training", () => {
  const robots = createRobots({
    site: makeSite({ aiCrawlers: "search-only", disallow: ["/admin"] }),
  });

  const gptBot = robots.rules.find((rule) => rule.userAgent === "GPTBot");
  const oaiSearchBot = robots.rules.find((rule) => rule.userAgent === "OAI-SearchBot");

  assert.deepEqual(gptBot, { userAgent: "GPTBot", disallow: ["/"] });
  assert.deepEqual(oaiSearchBot, {
    userAgent: "OAI-SearchBot",
    allow: ["/"],
    disallow: ["/admin"],
  });
  assert.equal(robots.sitemap, "https://shop.example/sitemap.xml");
});

test("block-all-ai blocks all eight agents", () => {
  const robots = createRobots({
    site: makeSite({ aiCrawlers: "block-all-ai" }),
  });

  const expectedAgents = [
    "OAI-SearchBot",
    "Claude-SearchBot",
    "PerplexityBot",
    "GPTBot",
    "ClaudeBot",
    "Google-Extended",
    "Applebot-Extended",
    "CCBot",
  ];

  assert.equal(robots.rules.length, 1 + expectedAgents.length);
  for (const agent of expectedAgents) {
    const rule = robots.rules.find((item) => item.userAgent === agent);
    assert.deepEqual(rule, { userAgent: agent, disallow: ["/"] });
  }
});

test("allow-all adds no agent groups", () => {
  const robots = createRobots({
    site: makeSite({ aiCrawlers: "allow-all" }),
  });

  assert.deepEqual(robots.rules, [{ userAgent: "*", allow: ["/"] }]);
});

test("custom group keeps the baseline", () => {
  const robots = createRobots({
    site: makeSite({
      aiCrawlers: "allow-all",
      disallow: ["/cart"],
      rules: [{ userAgent: "Bingbot", allow: ["/"], disallow: ["/tmp"] }],
    }),
  });

  const bingbot = robots.rules.find((rule) => rule.userAgent === "Bingbot");
  assert.deepEqual(bingbot, {
    userAgent: "Bingbot",
    allow: ["/"],
    disallow: ["/cart", "/tmp"],
  });
});

test("a custom rule cannot reopen a blocked agent", () => {
  const robots = createRobots({
    site: makeSite({
      aiCrawlers: "search-only",
      rules: [{ userAgent: "gptbot", allow: ["/"], disallow: [] }],
    }),
  });

  const gptBotMatches = robots.rules.filter(
    (rule) => typeof rule.userAgent === "string" && rule.userAgent.toLowerCase() === "gptbot",
  );
  assert.equal(gptBotMatches.length, 1);
  assert.deepEqual(gptBotMatches[0], { userAgent: "GPTBot", disallow: ["/"] });
});

test("site noindex keeps crawl rules and drops the sitemap", () => {
  const robots = createRobots({
    site: makeSite({ indexing: false, aiCrawlers: "allow-all" }),
  });

  assert.equal("sitemap" in robots, false);
  assert.deepEqual(robots.rules, [{ userAgent: "*", allow: ["/"] }]);
});

test("omits default allow when root is disallowed", () => {
  const robots = createRobots({
    site: makeSite({ aiCrawlers: "search-only", disallow: ["/"] }),
  });

  const wildcard = robots.rules.find((rule) => rule.userAgent === "*");
  const oaiSearchBot = robots.rules.find((rule) => rule.userAgent === "OAI-SearchBot");

  assert.equal("allow" in wildcard, false);
  assert.equal(wildcard.disallow.includes("/"), true);
  assert.equal("allow" in oaiSearchBot, false);
  assert.equal(oaiSearchBot.disallow.includes("/"), true);
});

test("trims custom userAgent before matching and skips empty ones", () => {
  const robots = createRobots({
    site: makeSite({
      aiCrawlers: "search-only",
      rules: [
        { userAgent: " GPTBot ", allow: ["/"], disallow: [] },
        { userAgent: "   ", allow: ["/"], disallow: [] },
        { userAgent: " Bingbot ", allow: ["/"], disallow: ["/tmp"] },
      ],
    }),
  });

  const gptBotMatches = robots.rules.filter(
    (rule) => typeof rule.userAgent === "string" && rule.userAgent.toLowerCase() === "gptbot",
  );
  assert.equal(gptBotMatches.length, 1);
  assert.deepEqual(gptBotMatches[0], { userAgent: "GPTBot", disallow: ["/"] });
  assert.equal(
    robots.rules.some((rule) => typeof rule.userAgent === "string" && rule.userAgent.trim() === ""),
    false,
  );
  assert.deepEqual(
    robots.rules.find((rule) => rule.userAgent === "Bingbot"),
    { userAgent: "Bingbot", allow: ["/"], disallow: ["/tmp"] },
  );
});

test("drops custom groups with neither allow nor disallow entries", () => {
  const robots = createRobots({
    site: makeSite({
      aiCrawlers: "allow-all",
      disallow: [],
      rules: [{ userAgent: "Bingbot", allow: [], disallow: [] }],
    }),
  });

  assert.equal(
    robots.rules.some((rule) => rule.userAgent === "Bingbot"),
    false,
  );
});
