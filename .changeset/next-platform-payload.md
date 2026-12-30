---
"@nexload-sdk/payload-hooks": major
"@nexload-sdk/payload-revalidate": major
"@nexload-sdk/payload-fields": major
"@nexload-sdk/payload-preset": major
"@nexload-sdk/payload-schema": major
"@nexload-sdk/payload-operations": major
"@nexload-sdk/payload-editor": major
"@nexload-sdk/seo": major
"@nexload-sdk/healthcheck-payload": major
"@nexload-sdk/payment": minor
"@nexload-sdk/seal": minor
"@nexload-sdk/sms": minor
---

Move to the current platform: Payload 3.95, Next.js 16.4.5, Zod 4.6 and current Node.js patches. This 0.x minor contains breaking changes for `payment`, `seal` and `sms`.

Update the Node.js image first. Then update Payload, Next.js, React and Zod together with these packages.

| Range | Before | After |
| --- | --- | --- |
| `payload`, `@payloadcms/*` | `>=3.85.0 <4.0.0`; `payload-editor` `>=3.68.5 <4`; `healthcheck-payload` `>=3` | `>=3.95.0 <4.0.0` |
| `react`, `react-dom` | `^19.0.1 \|\| ^19.1.2 \|\| ^19.2.1` | `~19.0.9 \|\| ~19.1.10 \|\| ~19.2.9 \|\| ^19.3.1` |
| `next` (`seo`, `payload-revalidate`) | `>=16.0.0 <17` | `>=16.4.5 <17.0.0` |
| `zod` | `>=4.1.0 <5.0.0`; `payment`, `seal`, `sms` `>=4.2.0 <5.0.0` | `>=4.6.0 <5.0.0` |
| Node.js | `>=20.9.0`, or not stated | `^22.23.5 \|\| ^24.22.3 \|\| >=26.13.1` |

Each package has only the ranges of the peers that it uses. The reasons: before Payload 3.95.0 a failed `COMMIT` looks like success, an earlier Next.js 16 is outside the range of Payload itself, and Zod 4.5 keeps the last parsed value of a recursive schema in memory. Payload 3.97.0 and Next.js 16.5.2 or later are recommended.

**`payload-fields` with `payload-schema`.** Before, the optional peer was `>=3.0.0`. Now it is `^4.0.0`: `payload-fields` 5 works with `payload-schema` 4, the two majors of this release. Update both packages together.

**`payment` with `payload-hooks`.** Before, the optional peer was `^3.2.0`. Now it is `^4.0.0`, so `payload-hooks` 3 gives a peer conflict. Update both packages together.

**`payment` and `sms` with `payload-operations`.** An application that builds its client with `createOperationsClient` updates `@nexload-sdk/payload-operations` to 3 in the same step. Version 2 refuses the new contracts when the client is created, with `Invalid operation leaf: payment.listMethods.async` or `sms.claimMessages.async`. `payload-operations` is a normal dependency of both packages, not a peer, so the package manager installs a second copy and does not warn.

**`payload-fields` and the calendar.** The Persian calendar comes from `@daypicker/persian` 10 and `react-day-picker` 10. Before, `react-day-picker/persian` of version 9. An application that uses the calendar itself changes the import:

```ts
import { DayPicker } from "react-day-picker/persian"; // before
import { DayPicker } from "@daypicker/persian"; // after
```

**Localized numbers.** Payload 3.90 and later refuses an update with `locale: "all"` in a collection that has a localized number field, `moneyField` included, also when the save does not touch the field. Write one locale at a time:

```ts
// before
await payload.update({ collection, id, data: { price: { fa: 7, en: 8 } }, locale: "all" });
// after
await payload.update({ collection, id, data: { price: 7 }, locale: "fa" });
await payload.update({ collection, id, data: { price: 8 }, locale: "en" });
```

**`payload-editor` collections.** Payload 3.90 and later enforces `allowedCollections` of `upload` and `relationship` on the server. A save that holds a node of another collection is refused, and such a node is not populated. Before you narrow the list, move or remove the nodes of the collections that leave it.

**`payload-editor` and Lexical.** Payload 3.90 moved Lexical from 0.41 to 0.50. Import Lexical in your own `extendFeatures` through `@payloadcms/richtext-lexical/lexical/*`, not from `lexical` or `@lexical/*`.

The packages no longer ship declaration maps, which pointed to sources that are not in the package.
