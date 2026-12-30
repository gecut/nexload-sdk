---
"@nexload-sdk/seo": major
---

Store `from` as the lookup key, point a reused path to its last page, and answer custom redirects.

| | Before | After |
| --- | --- | --- |
| `from` of a redirect | stored as typed, so `/old/` never matched | stored as `toRedirectKey` writes it: `/old` |
| `toRedirectKey("/blog/c%23")`, the same for `%3F` and an encoded space at the end | `/blog/c#` | `/blog/c%23` |
| `toRedirectKey("/a//")` | `/a/` | `/a` |
| The old path has a redirect to a deleted page | kept | replaced |
| The old path has a redirect that the plugin wrote for another page | kept | replaced |
| The old path has a redirect to another page that a person wrote | kept, `info` | kept, `warn` `seo.redirect.preserved` with `reason: "other-document"` |
| The `redirects` collection requires `type` | each rename is refused | the plugin writes `"308"`, else `"301"` |
| A custom redirect in the documented endpoint | 404 | 308 |

**Database.** With `redirects: true`, the `redirects` collection gets the hidden checkbox `seoAutomatic`. On SQL this adds:

| Table | Column |
| --- | --- |
| `redirects` | `seo_automatic`, boolean, default `false`, nullable |
| `_redirects_v`, only if the collection has versions | `version_seo_automatic`, boolean, default `false`, nullable |

Create the migration with `payload migrate:create` and run it before the new CMS takes traffic, because each query on `redirects` names the column. The old CMS works with the new column. A `redirects` collection that already has a field `seoAutomatic` stops the start.

**Rows from before the upgrade.** They have no mark, so they count as manual, also those that the plugin wrote: a rename keeps them and logs the `warn` above. If the old path should lead to the new page, delete the row and write a new one.

A `from` in another spelling is repaired at the next save of its row. To repair all of them, do this once after the migration.

First look at each row that has a literal `?` or `#`, or that ends in a space. Version 1 stored an encoded one like this, and such a row no longer matches:

```ts
const { docs } = await payload.find({ collection: "redirects", depth: 0, pagination: false, overrideAccess: true });
const toCheck = docs.filter(({ from }) => /[?#]|\s$/.test(from));
```

If the character belongs to the path, write it encoded, such as `/blog/c%23` or `/blog/a%20`. If the space is a typing error, do nothing: the script removes it. If it starts a query or a fragment, do nothing either: the script drops that part. So `/search?q=x` becomes a redirect from `/search`. Delete a row that has only a query or a fragment and no path, such as `/?p=12` or `https://<your site>/?p=12`: it matches no request, and the script neither changes nor names it.

Then save the rows:

```ts
import { ValidationError } from "payload";

const { docs } = await payload.find({
  collection: "redirects",
  // A save makes a row a manual one, so leave out the rows that the plugin has marked. They have the key already.
  where: { seoAutomatic: { not_equals: true } },
  depth: 0,
  pagination: false,
  overrideAccess: true,
});
const refused = [];

for (const { id, from, updatedAt } of docs) {
  // `payload.update` starts from the newest version, so a pending draft would replace the live row.
  const newest = await payload.findByID({ collection: "redirects", id, draft: true, depth: 0, overrideAccess: true });
  if (newest.updatedAt !== updatedAt) {
    refused.push({ id, from, reason: "The row has a pending draft" });
    continue;
  }
  try {
    await payload.update({ collection: "redirects", id, data: { from }, depth: 0, overrideAccess: true });
  } catch (err) {
    // A second row with the same key, or a row whose page is gone. Change or delete it by hand.
    if (!(err instanceof ValidationError)) throw err;
    refused.push({ id, from, reason: err.message });
  }
}

payload.logger.info({ event: "seo.redirect.normalized", total: docs.length, refused }, "Redirects normalized");
```

`refused` names the rows that stay as they are. Of two rows with one key, delete one. A row whose page is gone needs a new target, or delete it. If the collection has drafts, a row with a pending draft stays too: publish the draft, which also stores the key, or revert it and run the script again.

**Endpoint.** Add the custom redirects to your `/api/seo/route`, before the last line:

```ts
if (row?.to?.type === "custom" && row.to.url) {
  return Response.json({ kind: "redirect", location: row.to.url });
}

return Response.json({ kind: "missing" });
```

**Deploy order.** You can deploy the web app and the CMS in any order. The JSON of the endpoints only gained optional fields.
