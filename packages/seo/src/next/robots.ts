import type { MetadataRoute } from "next";

import type { SeoSite } from "../types";

const SEARCH_AGENTS = ["OAI-SearchBot", "Claude-SearchBot", "PerplexityBot"] as const;
const TRAINING_AGENTS = [
  "GPTBot",
  "ClaudeBot",
  "Google-Extended",
  "Applebot-Extended",
  "CCBot",
] as const;

type RobotsRule = Extract<MetadataRoute.Robots["rules"], Array<unknown>>[number];

type RobotGroup = {
  userAgent: string;
  allow: string[];
  disallow: string[];
  blockedPreset: boolean;
};

function unique(values: ReadonlyArray<string>): string[] {
  return [...new Set(values)];
}

function toRobotsRule(group: RobotGroup): RobotsRule {
  if (group.blockedPreset) {
    return { userAgent: group.userAgent, disallow: ["/"] };
  }

  const rule: RobotsRule = { userAgent: group.userAgent };

  if (group.allow.length > 0) {
    rule.allow = group.allow;
  }

  if (group.disallow.length > 0) {
    rule.disallow = group.disallow;
  }

  return rule;
}

/** Generate Next.js `robots.txt` rules with AI crawler presets and baseline disallows. */
export function createRobots(options: {
  site: SeoSite;
  disallow?: string[];
}): MetadataRoute.Robots {
  const { site } = options;
  const baseline = unique([...(options.disallow ?? []), ...site.robots.disallow]);

  const groups: RobotGroup[] = [
    { userAgent: "*", allow: ["/"], disallow: [...baseline], blockedPreset: false },
  ];

  if (site.robots.aiCrawlers === "search-only") {
    for (const agent of SEARCH_AGENTS) {
      groups.push({ userAgent: agent, allow: ["/"], disallow: [...baseline], blockedPreset: false });
    }
    for (const agent of TRAINING_AGENTS) {
      groups.push({ userAgent: agent, allow: [], disallow: ["/"], blockedPreset: true });
    }
  } else if (site.robots.aiCrawlers === "block-all-ai") {
    for (const agent of [...SEARCH_AGENTS, ...TRAINING_AGENTS]) {
      groups.push({ userAgent: agent, allow: [], disallow: ["/"], blockedPreset: true });
    }
  }

  for (const custom of site.robots.rules) {
    const key = custom.userAgent.toLowerCase();
    const existing = groups.find((group) => group.userAgent.toLowerCase() === key);

    if (existing) {
      if (existing.blockedPreset) {
        continue;
      }

      existing.allow = unique([...existing.allow, ...custom.allow]);
      existing.disallow = unique([...baseline, ...existing.disallow, ...custom.disallow]);
    } else {
      groups.push({
        userAgent: custom.userAgent,
        allow: unique(custom.allow),
        disallow: unique([...baseline, ...custom.disallow]),
        blockedPreset: false,
      });
    }
  }

  const rules = groups.map(toRobotsRule);

  if (site.indexing) {
    return {
      rules,
      sitemap: `${site.url}/sitemap.xml`,
    };
  }

  return { rules };
}
