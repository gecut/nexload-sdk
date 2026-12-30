---
name: payload-fields-money
description: "Use when adding, migrating, debugging or reviewing @nexload-sdk/payload-fields money: integer minor-unit storage, major-unit parsing, IRR/IRT or custom fraction digits, Persian/Arabic digit input, safe-integer precision, negative policy, min/max bounds, display formatting, Admin behavior, or money data migration."
metadata:
  package: "@nexload-sdk/payload-fields"
  audience: consumer
---

# Payload Money Fields

## Purpose

Keep all server and persistence boundaries exact in integer minor units while allowing explicit localized major-unit input at the Admin/UI boundary.

## Trigger boundary

- Use for `moneyField`, parse/format helpers, currency definitions, fraction digits, bounds, negative values, Admin input, and migration.
- Do not use for exchange rates, accounting/tax engines, generic non-Payload currency UI, slugs, or dates.
- Compose with `payload-fields-core` only for package-wide overrides, exports, or Import Map work.

## Source of truth

Use `src/money/index.ts`, Admin money field source, package tests, README, exports, and the consuming data/API contract. Stored production data must be inspected read-only before any migration write.

## Required inspection

Read money source/Admin component, tests, package README/export map, target field schema, existing stored values, REST/GraphQL/Local API clients, hooks, fixtures, and currency requirements.

## Decision flow

1. Define currency code/label/fraction digits and the exact minor-unit boundary.
2. Audit current stored/API units before changing the field.
3. Set negative/min/max policy in minor units.
4. Send numbers from every client that can. Where text arrives, register `payloadFieldsPlugin()` and keep the raw text: never strip separators before a parser.
5. Test safe-integer, precision, localization, validation order, and migration samples.

## Implementation workflow

1. Write failing pure tests for parse/format and field validation boundaries.
2. Add `moneyField({ name, currency, ...policy })`; keep package type/component metadata.
3. Update every server/API consumer to send and receive minor-unit integers.
4. Design a separate exact data migration; do not auto-convert stored numbers inside hooks.
5. Verify Admin valid/partial/empty/read-only behavior and package build/lint/test.

## Invariants

- Storage, hooks, validation, REST, GraphQL, and Local API use safe integer minor units.
- `parseMoneyToMinorUnits` and the Admin input read text in major units. `payloadFieldsPlugin()` reads the text of an API request as minor units.
- Text is read exactly or refused. A group separator stands between groups of three digits, so `125,5` is no amount and never `1255`.
- Without `payloadFieldsPlugin()` Payload cuts the text of an amount before any hook of the field: `"125,000"` is stored as `125`.
- The list filter reads the amount in the shown currency and sends minor units of the stored one. An amount in any container (group, tab, `row` or `collapsible`, with or without a name) keeps Payload's filter, which takes minor units.
- Fraction digits define scaling and excess precision is rejected, not rounded.
- `allowNegative` defaults false; min/max remain authoritative when negatives are allowed.
- Bounds are safe minor-unit integers and min cannot exceed max.
- Package validation runs before consumer validation.
- Name, number type, Admin field path, and currency metadata remain package-owned.

## Security and edge cases

Reject unsafe integers, float storage, implicit/double conversion, conflicting native Payload min/max overrides, and unreviewed currency changes. `parseMoneyToMinorUnits` does not enforce `allowNegative`; field validation does. The Admin input sends `UNREADABLE_ENTRY` in place of a text it cannot parse, never the text itself, and shows one message after the press or the key that leaves the field. The `beforeValidate` hook refuses it, also where Payload skips validation; server validation must remain authoritative for everything else. The plugin does not read money in the blocks of a rich text, and it needs `blockType` in each row of a `blocks` field. Never pass a stored number to `formatMoney` in an Admin component without a check: it throws for an unsafe one.

## Verification

Run package build/lint/test. Cover Persian/Arabic digits and separators, misplaced separators and currency words through a real create and update, custom fractional currency, padding/excess precision, unsafe range, null/required, allowNegative, min/max equality and inversion, consumer validator order, protected overrides, display options, and representative migration round trips.

## Reference routing

- Read [minor-unit contract](references/minor-unit-contract.md) before touching storage or APIs.
- Read [currency and validation](references/currency-and-validation.md) for parsing, formatting, bounds, and hook order.
- Read [migration and testing](references/migration-and-testing.md) before changing existing data.

## Handoff requirements

State currency/fraction digits, input and server units, negative/bounds policy, validation order, migration formula/sample counts, API consumers updated, tests run, and any production write awaiting explicit approval.
