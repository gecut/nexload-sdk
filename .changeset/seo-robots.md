---
"@nexload-sdk/seo": major
---

Apply custom robots rules for `*` to every crawler, and name the files of a split sitemap.

| | Before | After |
| --- | --- | --- |
| A custom rule for `*` in the settings | only in the group `*` | in every group that no preset blocks |

A crawler that has a group of its own ignores the group `*`. So `OAI-SearchBot`, or a crawler with a custom rule, did not see such a rule.

```text
# settings: * disallow /private, Bingbot disallow /tmp
User-Agent: Bingbot
Disallow: /tmp          # before

User-Agent: Bingbot
Disallow: /private      # after
Disallow: /tmp
```

What to do:

- Read `/robots.txt` after the upgrade if the settings have a custom rule for `*`.
- If `*` closes the whole site and a crawler with a rule of its own may still read it, add the path `/` to `allow` in the rule of that crawler. Before, a rule with only `disallow: /tmp` left the rest open to it. This also goes for the AI search bots, which were open without a rule of their own: add a rule with `allow: /` for each of them that may still read the site.

A named group gets an `allow` of the `*` rule only if it opens a part of a shared `disallow` and no `disallow` of the group itself covers it.

New: `createRobots({ site, sitemaps: ["/sitemap.xml", "/products/sitemap.xml"] })`. Without `sitemaps`, it is `/sitemap.xml` as before. An empty list names no sitemap.
