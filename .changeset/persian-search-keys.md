---
"@nexload-sdk/persian": major
---

Give the spellings that people use for the same word one search key. `toSearchKey`, `toSearchQuery` and `toSearchIndexText` give new output, so stored keys must be rebuilt.

| Letter | Before | After | `toSearchKey` example |
| --- | --- | --- | --- |
| `أ`, `إ`, `ٱ`, `آ` | kept | `ا` | `آینه` gives `اینه` |
| `ؤ` | kept | `و` | `مؤسسه` gives `موسسه` |
| `ئ` | kept | `ی` | `پائیز` gives `پاییز` |
| `ۀ`, `ة` | kept | `ه` | `خانۀ` gives `خانه` |
| `ـ` (kashida) | kept | removed | `سـلام` gives `سلام` |

`normalizePersianText` and `slugify` do not change, so names on the page and URLs stay the same.

What to do, in this order:

1. Deploy the new version to every service that writes keys or builds queries, and wait until no old instance runs. Do this before step 2: an old service still searches for `آینه` and does not find the rebuilt key `اینه`.
2. Save or recompute every stored key in bounded batches that can restart. Do the same for an external search index. A key from `searchKeyField` of `@nexload-sdk/payload-fields` is computed again when the document is saved.
3. Check that no old key is left: each stored key equals `toSearchIndexText(...)` or `toSearchKey(...)` of its source values.

Until step 2 is done, a query with one of these letters can miss a row with an old key.
