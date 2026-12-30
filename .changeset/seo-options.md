---
"@nexload-sdk/seo": major
---

Check the names in `freshness` at the start, show the page URL in the search preview, and read less in the hooks.

| | Before | After |
| --- | --- | --- |
| Unknown name in `freshness`, such as `"titel"` or `"content.body"` | accepted, and `contentUpdatedAt` never moves | Payload does not start: `[nexload-seo] collection "posts" has no top-level field "titel" for freshness` |
| A `join` or `virtual` field in `freshness` | accepted, and `contentUpdatedAt` never moves | Payload does not start: the document does not store the field |

```ts
freshness: ["title", "content.body"]; // before
freshness: ["title", "content"]; // after: names of top-level fields, a named tab or `meta`
```

What to do:

- Start the CMS once with the new version before you deploy it, and correct the names that it refuses.
- `path` now also runs for the search preview of the admin, on the data of an unfinished form. If it throws, the preview shows no URL. So it must have no side effects.

The search preview shows the URL of the page, made from `siteUrl` and `path`. Before, it had none.

An autosave reads five columns of the public row in place of the whole document. A refused write no longer leaves the values of the document in `req.context`.
