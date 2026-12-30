---
"@nexload-sdk/seo": major
---

Write URLs as they were given: keep the legal characters of a path, and take a canonical with a trailing slash for the page itself.

| | Before | After |
| --- | --- | --- |
| `/shop/a,b` in canonical, sitemap and JSON-LD | `/shop/a%2Cb` | `/shop/a,b`; the same for `: @ ; = + $ &` |
| An absolute image URL, for example with a signature | encoded again | as written, only a lone `%` becomes `%25` |
| `canonicalUrl: "/a/"` on the page `/a` | not in the sitemap, no JSON-LD | the page itself |
| An image that starts with `//cdn.example.com` | a path on the site | keeps its host, with the protocol of the site |
| A document image that is not a web URL | no image at all | the default image of the site |

What to do:

- Update tests and snapshots that hold an encoded canonical or sitemap URL. Search engines see a new spelling of these canonicals once.
- Remove code that decodes the output of the package.
- A page with a canonical that differs only by a trailing slash now appears in the sitemap. Set `noIndex` if it must stay out.
