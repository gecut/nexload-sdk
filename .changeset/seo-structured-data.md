---
"@nexload-sdk/seo": major
---

Name a product after its title, give a site without settings a name, and describe products, language and ratings.

| | Before | After |
| --- | --- | --- |
| `Product.name` | the meta title | the title of the document |
| `Organization.name` and `WebSite.name` without a name in the settings | `""` | the name of the other one, else the host name |

```ts
toSeoDocument(product, {
  path: `/shop/${product.slug}`,
  entity: { kind: "product", sku, images, inStock, price }, // before
});
toSeoDocument(product, {
  path: `/shop/${product.slug}`,
  entity: {
    kind: "product", sku, images, inStock, price,
    brand: { name: product.brand }, gtin, mpn, color: ["black"], size: "42",
    additionalProperty: [{ name: "season", value: "winter" }],
    aggregateRating: { value: 4.5, count: 12 },
  }, // after, all new fields are optional
});
```

What to do:

- Check that the title of a product is the name that a buyer should see. The meta title stays the title of the search result.
- Delete code that parses or edits the JSON-LD string to add a brand, an identifier or a rating.
- Delete code that adds `openGraph.locale` to the metadata again. Pass the language to `toSeoSite`:

  ```ts
  toSeoSite(settings, { url }); // before
  toSeoSite(settings, { url, locale: "fa_IR" }); // after: openGraph.locale and inLanguage
  ```

- Call `resolveMetadata(doc, site)` in `generateMetadata` and `resolveJsonLd(doc, site)` in the page. Each does one half, so a bad price is logged once. `resolveSeo` still returns both.

An invalid `aggregateRating` is left out and logs `seo.schema.rating_skipped` (`warn`). A `count` of 0 is left out without a line.
