import { getRule } from "./manifest.js";

const ROUTE_PREFIX = "route:";

/**
 * Formats a lint or CLI message:
 * `[<ID>] <titleEn>; fix: <fixHint> -> references/<file>`, or `-> skill <name>`
 * for rules routed to another skill. A detail is added after the title in parentheses.
 */
export function formatMessage(id: string, detail?: string): string {
  const rule = getRule(id);
  const title =
    detail === undefined ? rule.titleEn : `${rule.titleEn} (${detail})`;
  const target =
    rule.reference === null
      ? `skill ${rule.enforcedBy.slice(ROUTE_PREFIX.length)}`
      : `references/${rule.reference}`;

  return `[${rule.id}] ${title}; fix: ${rule.fixHint} -> ${target}`;
}
