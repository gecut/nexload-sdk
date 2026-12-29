import type { MetadataRoute } from "next";

import type { SeoSite } from "../types.js";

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
  defaultAllow: boolean;
};

function unique(values: ReadonlyArray<string>): string[] {
  return [...new Set(values)];
}

function toRobotsRule(group: RobotGroup): RobotsRule | null {
  if (group.blockedPreset) {
    return { userAgent: group.userAgent, disallow: ["/"] };
  }

  const effectiveAllow =
    group.defaultAllow && !group.disallow.includes("/")
      ? unique(["/", ...group.allow])
      : group.allow;

  if (effectiveAllow.length === 0 && group.disallow.length === 0) {
    return null;
  }

  const rule: RobotsRule = { userAgent: group.userAgent };

  if (effectiveAllow.length > 0) {
    rule.allow = effectiveAllow;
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
    { userAgent: "*", allow: [], disallow: [...baseline], blockedPreset: false, defaultAllow: true },
  ];

  if (site.robots.aiCrawlers === "search-only") {
    for (const agent of SEARCH_AGENTS) {
      groups.push({
        userAgent: agent,
        allow: [],
        disallow: [...baseline],
        blockedPreset: false,
        defaultAllow: true,
      });
    }
    for (const agent of TRAINING_AGENTS) {
      groups.push({
        userAgent: agent,
        allow: [],
        disallow: ["/"],
        blockedPreset: true,
        defaultAllow: false,
      });
    }
  } else if (site.robots.aiCrawlers === "block-all-ai") {
    for (const agent of [...SEARCH_AGENTS, ...TRAINING_AGENTS]) {
      groups.push({
        userAgent: agent,
        allow: [],
        disallow: ["/"],
        blockedPreset: true,
        defaultAllow: false,
      });
    }
  }

  for (const custom of site.robots.rules) {
    const userAgent = custom.userAgent.trim();

    if (userAgent.length === 0) {
      continue;
    }

    const key = userAgent.toLowerCase();
    const existing = groups.find((group) => group.userAgent.toLowerCase() === key);

    if (existing) {
      if (existing.blockedPreset) {
        continue;
      }

      existing.allow = unique([...existing.allow, ...custom.allow]);
      existing.disallow = unique([...baseline, ...existing.disallow, ...custom.disallow]);
    } else {
      groups.push({
        userAgent,
        allow: unique(custom.allow),
        disallow: unique([...baseline, ...custom.disallow]),
        blockedPreset: false,
        defaultAllow: false,
      });
    }
  }

  const rules = groups.flatMap((group) => {
    const rule = toRobotsRule(group);

    return rule === null ? [] : [rule];
  });

  if (site.indexing) {
    return {
      rules,
      sitemap: `${site.url}/sitemap.xml`,
    };
  }

  return { rules };
}
