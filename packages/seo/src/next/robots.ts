import type { MetadataRoute } from "next";

import type { SeoSite } from "../types.js";

import { toAbsoluteUrl } from "../url.js";

const SEARCH_AGENTS = ["OAI-SearchBot", "Claude-SearchBot", "PerplexityBot"] as const;
const TRAINING_AGENTS = [
  "GPTBot",
  "ClaudeBot",
  "Google-Extended",
  "Applebot-Extended",
  "CCBot",
] as const;

type RobotsRule = Extract<MetadataRoute.Robots["rules"], Array<unknown>>[number];

type RobotPaths = { allow: string[]; disallow: string[] };

type RobotGroup = {
  userAgent: string;
  /** The paths that belong to this agent alone. */
  own: RobotPaths;
  blockedPreset: boolean;
  defaultAllow: boolean;
};

function unique(values: ReadonlyArray<string>): string[] {
  return [...new Set(values)];
}

function addPaths(target: RobotPaths, source: RobotPaths): void {
  target.allow.push(...source.allow);
  target.disallow.push(...source.disallow);
}

/** Tells if a robots pattern covers a path: `*` stands for any text, and `$` ends the path. */
function matchesPattern(path: string, pattern: string): boolean {
  const isAnchored = pattern.endsWith("$");
  const [start = "", ...parts] = (isAnchored ? pattern.slice(0, -1) : pattern).split("*");

  if (pattern === "" || !path.startsWith(start)) {
    return false;
  }

  let position = start.length;

  for (const part of parts) {
    const index = path.indexOf(part, position);

    if (index === -1) {
      return false;
    }
    position = index + part.length;
  }

  const end = parts.at(-1);

  return !isAnchored || (end === undefined ? position === path.length : path.endsWith(end));
}

function isClosedBy(path: string, disallow: ReadonlyArray<string>): boolean {
  const text = path.replace(/\$$/, "");

  return disallow.some((pattern) => matchesPattern(text, pattern));
}

/**
 * The shared allows that a named group needs: those that open a part of a shared disallow. A crawler prefers a long
 * allow to a short disallow, so any other one could only open what the group itself closes.
 */
function sharedAllowOf({ userAgent, own }: RobotGroup, shared: RobotPaths): string[] {
  if (userAgent === "*") {
    return shared.allow;
  }

  return shared.allow.filter(
    (path) => isClosedBy(path, shared.disallow) && !isClosedBy(path, own.disallow),
  );
}

function toRobotsRule(group: RobotGroup, shared: RobotPaths): RobotsRule | null {
  const { userAgent, own } = group;

  if (group.blockedPreset) {
    return { userAgent, disallow: ["/"] };
  }

  const disallow = unique([...shared.disallow, ...own.disallow]);
  const allow = unique([
    ...(group.defaultAllow && !disallow.includes("/") ? ["/"] : []),
    ...sharedAllowOf(group, shared),
    ...own.allow,
  ]);

  if (allow.length === 0 && disallow.length === 0) {
    return null;
  }

  const rule: RobotsRule = { userAgent };

  if (allow.length > 0) {
    rule.allow = allow;
  }

  if (disallow.length > 0) {
    rule.disallow = disallow;
  }

  return rule;
}

/**
 * Generate Next.js `robots.txt` rules with AI crawler presets and baseline disallows.
 *
 * A crawler with a group of its own ignores the group `*`. Therefore the baseline and the custom
 * rules for `*` go into every group that no preset blocks.
 */
export function createRobots(options: {
  site: SeoSite;
  /** Paths that no crawler may fetch, in addition to those of the settings. */
  disallow?: string[];
  /**
   * Paths or absolute URLs of the sitemap files, for a sitemap that is split.
   * The default is `/sitemap.xml`; an empty list names no sitemap.
   */
  sitemaps?: string[];
}): MetadataRoute.Robots {
  const { site, sitemaps } = options;
  const shared: RobotPaths = {
    allow: [],
    disallow: [...(options.disallow ?? []), ...site.robots.disallow],
  };
  const groups: RobotGroup[] = [];

  const addGroup = (userAgent: string, kind: "default" | "blocked" | "custom"): RobotGroup => {
    const group: RobotGroup = {
      userAgent,
      own: { allow: [], disallow: [] },
      blockedPreset: kind === "blocked",
      defaultAllow: kind === "default",
    };
    groups.push(group);

    return group;
  };

  addGroup("*", "default");

  if (site.robots.aiCrawlers !== "allow-all") {
    for (const agent of SEARCH_AGENTS) {
      addGroup(agent, site.robots.aiCrawlers === "block-all-ai" ? "blocked" : "default");
    }
    for (const agent of TRAINING_AGENTS) {
      addGroup(agent, "blocked");
    }
  }

  for (const custom of site.robots.rules) {
    const userAgent = custom.userAgent.trim();

    if (userAgent === "*") {
      addPaths(shared, custom);
    } else if (userAgent.length > 0) {
      const key = userAgent.toLowerCase();
      const group =
        groups.find((item) => item.userAgent.toLowerCase() === key) ??
        addGroup(userAgent, "custom");

      addPaths(group.own, custom);
    }
  }

  const rules = groups.flatMap((group) => {
    const rule = toRobotsRule(group, shared);

    return rule === null ? [] : [rule];
  });

  if (!site.indexing || sitemaps?.length === 0) {
    return { rules };
  }

  return {
    rules,
    sitemap: sitemaps?.map((sitemap) => toAbsoluteUrl(site.url, sitemap)) ?? `${site.url}/sitemap.xml`,
  };
}
