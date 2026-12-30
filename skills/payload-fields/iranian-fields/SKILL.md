---
name: payload-fields-iranian-fields
description: "Use when adding or reviewing Iranian field factories of @nexload-sdk/payload-fields in a Payload collection: iranMobileField, nationalCodeField, postalCodeField, bankCardField, shebaField, iranAddressField, searchKeyField and siblings; stored values, uniqueness, Persian search, backfill. For validators outside Payload use persian."
metadata:
  package: "@nexload-sdk/payload-fields"
  audience: consumer
---

# Payload Fields: Iranian, Search and Utility Fields

## Purpose

Store Iranian identifiers, contact data, addresses and Persian search keys in one canonical form, validated at the field, without hand-written Payload fields.

## Trigger boundary

- Use for the eleven factories named in the description, in a Payload collection or through `schemaFields` from `@nexload-sdk/payload-fields/schema`.
- Do not use for `slugField`, `jalaliDateField` or `moneyField` (use `payload-fields-slug`, `payload-fields-jalali-date`, `payload-fields-money`).
- Do not use for cross-factory override policy, Import Map or plugin registration (use `payload-fields-core`).
- Do not use for validation or normalization outside Payload (use `persian`).

## Source of truth

Outside the nexload-sdk repository the `packages/` paths in this skill do not exist. Read the installed package instead: `node_modules/@nexload-sdk/payload-fields/`, using its `README.md` for behavior and its `dist/**/*.d.ts` for the exported API. Other `@nexload-sdk/*` packages cited by source path map to their own folder under `node_modules/@nexload-sdk/`. Use the `packages/` paths only when working inside nexload-sdk itself.

`packages/payload-fields/src/{contact,identity,bank,address,search,common}/index.ts`, `packages/payload-fields/README.md` (Field catalog, Persian search keys), and the package tests. Validators and normalizers come from `@nexload-sdk/persian`.

## Required inspection

Read the Field catalog in the README and the factory source you will use. In the consuming collection, check existing field names, existing stored values (a format change is a data migration), unique indexes, and how search reads are written.

## Field catalog

| Factory | Default name | Stored value |
| --- | --- | --- |
| `iranMobileField(options?)` | `mobile` | `09XXXXXXXXX`; `+989XXXXXXXXX` with `storage: "e164"` |
| `iranLandlineField(options?)` | `landline` | `0XXXXXXXXXX` |
| `nationalCodeField(options?)` | `nationalCode` | 10 digits, checksum validated |
| `legalIdField(options?)` | `legalId` | 11 digits, checksum validated |
| `postalCodeField(options?)` | `postalCode` | 10 digits |
| `bankCardField(options?)` | `cardNumber` | 16 digits, Luhn validated |
| `shebaField(options?)` | `sheba` | 26 characters `IR...`, ISO 7064 validated |
| `iranAddressField(options?)` | `address` | group: `province` (select of 31 provinces), `city`, `line`, `postalCode`, and `recipientName` / `recipientMobile` unless `recipient: false` |
| `searchKeyField({ name, sources, localized?, index? })` | none (required) | normalized Persian search key, hidden, read-only, indexed unless `index: false` |
| `ltrTextField({ name, ... })` | none (required) | raw text, left-to-right input, optional `monospace`, `minLength`, `maxLength` |
| `sortOrderField(options?)` | `sortOrder` | non-negative integer, default `0` |

Text factories accept `name`, `label: { fa, en }`, `required`, `unique`, and `overrides`. The field name, type and admin component are package-owned; an override that changes them throws.

## Decision flow

1. Pick the factory instead of a raw `text` field. The factory normalizes Persian and Arabic digits and separators before validation, so the stored value is always canonical.
2. Mobile storage: keep the default national form unless an external system needs E.164. Choose once; changing `storage` later is a data migration.
3. Uniqueness: set `unique: true` for login or identity keys (`mobile`, `nationalCode`). The canonical form makes the unique index reliable.
4. Address: use `iranAddressField()` for shipping addresses; set `recipient: false` when the document already has the person. Do not rebuild the province list by hand.
5. Search: add `searchKeyField({ name: "searchKey", sources: [...] })` and query it with `toSearchQuery(input)` from `@nexload-sdk/persian/text` and a `like` filter. Import `searchKeyField` from the root or from `@nexload-sdk/payload-fields/search`.
6. Codes, SKUs, URLs and other Latin text in an RTL admin: `ltrTextField`.
7. Shared contract with Zod: use `schemaFields` from `@nexload-sdk/payload-fields/schema` with `@nexload-sdk/payload-schema`.

```ts
import { iranAddressField, iranMobileField, nationalCodeField, searchKeyField } from "@nexload-sdk/payload-fields";

export const Customers = {
  slug: "customers",
  fields: [
    { name: "fullName", type: "text", required: true },
    iranMobileField({ required: true, unique: true }),
    nationalCodeField(),
    iranAddressField(),
    searchKeyField({ name: "searchKey", sources: ["fullName", "mobile"] }),
  ],
};
```

## Invariants

- Stored values are canonical ASCII digits in the documented form; validation messages are bilingual (`fa`, `en`) and follow the request language.
- A duplicate leaves a unique field empty; a required unique one then refuses the copy until it gets a new value. `ltrTextField` keeps Payload's " - Copy".
- `searchKeyField` overwrites any client-supplied value on every create and update. A partial update that omits a source keeps that source's previous value; an explicit `null` clears it.
- `searchKeyField` works at the top level and inside groups, arrays, named tabs and blocks.
- National code, legal ID, card and Sheba checks are checksum checks only. They do not prove that the identifier belongs to the person.

## Security and edge cases

- National code, card number and Sheba are personal or financial data. Restrict `read` access, and never put them in logs or in `searchKeyField` sources that feed a public search.
- `searchKeyField` with `localized: true`: a change to a non-localized source refreshes the key for the request locale only. Keep all sources localized, or re-save each locale. With `locale: "all"` a localized key gets the text of each locale, and any other key gets the texts of all locales. A save in one locale gives a key that is not localized only the text of that locale.
- With `locale: "all"` a localized field is normalized in each locale, but no field in a localized group or named tab: Payload runs no field hook for each locale there, and stores the number as typed and the key as `null`, without an error. Write one locale at a time.
- Sibling `beforeChange` hooks run concurrently, so the key reads each source's incoming value. A transform of a source must run in `beforeValidate`.
- `index: true`, the default, creates a B-tree index. It does not speed up `%word%` searches, and on PostgreSQL the save of a key over some 1,300 Persian characters can fail. For long sources set `index: false`. For fast searches add a `pg_trgm` GIN index in a migration.
- SQLite has no default `LIKE` escape character: pass `toSearchQuery(input, { escape: false })` there.
- Adding `searchKeyField` to an existing collection needs a backfill: deploy, re-save existing rows in bounded batches, once for each locale of a localized key, verify, then switch reads.
- An update without `draft` writes the newest version into the document. In a collection with drafts, skip a published document that has a newer draft, or it loses its publication.
- A new major version of `@nexload-sdk/persian` can change the keys, as version 2 does. Deploy it to every service that writes keys or builds queries, then rebuild the stored keys. The README of the package has one SQL statement for PostgreSQL that saves no document.

## Verification

Run `pnpm exec turbo run test test:sqlite lint --filter=@nexload-sdk/payload-fields` for package work. In a consumer project, test one valid and one invalid value per field, Persian-digit input, the unique constraint with two spellings of the same number, and a search query against `searchKey`.

## Handoff requirements

List factories added, field names, mobile storage choice, unique indexes, search sources and query code, index migration, backfill status, and access rules for personal data.
