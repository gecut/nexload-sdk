# Migration and validation

## Migration triggers

Treat these as explicit migrations:

- positional helper calls to options objects;
- decimal/major-unit money storage to integer minor units;
- replacing older date helpers with native date-backed Jalali fields;
- field name/type/localization changes;
- adding or changing slug lock fields;
- removing legacy editor usage;
- component subpath/Import Map changes.

Update REST, GraphQL, Local API clients, hooks, fixtures, and stored data together when persistence contracts change.

## From version 4 to 5

1. Update `payload-fields` 5, `payload-schema` 4 and `persian` together, on Payload 3.95 or later.
2. Run `pnpm payload generate:importmap`: dates and amounts have a list filter now.
3. Money: replace text such as `"125,000 تومان"` in clients with `125000`. Remove code that strips separators before `parseMoneyToMinorUnits`.
4. Dates: check clients that send text without `Z`, and every `min` and `max`. Read the table in `payload-fields-jalali-date`.
5. Slugs: look for `null` next to `""`.
6. Search keys: rebuild them after every service runs the new version, with the statement of the README. Do not save documents of a collection with drafts for this: a published document that has a newer draft would lose its publication.
7. Admin CSS: a locked amount is `money-field__text`, the message of an unreadable text stands above the input, and the date input follows the direction of the panel. Remove workarounds. A locked Iranian text field stays a disabled input.
8. Replace a walker of your own over date fields, and `disableListFilter` on dates, with `jalaliDates`.

## Package validation

The tests consume `dist`. Turbo builds it first:

```bash
pnpm exec turbo run build lint test --filter=@nexload-sdk/payload-fields
```

Add export smoke tests for root and documented subpaths when packaging changes. Use `pnpm pack --dry-run` when publish contents or exports change.

## Consuming app validation

- regenerate Payload's Import Map;
- typecheck/build the Payload config and Admin UI;
- open create/edit forms for each changed field;
- verify localization/read-only/access behavior;
- exercise REST/GraphQL/Local API values;
- write a localized number or money field one locale at a time: Payload 3.90 and later refuses an update with `locale: "all"` in a collection that has one;
- run data migration against representative fixtures.

## Release/docs

Use Changesets; do not edit versions/changelogs directly. Update package README and relevant docs in the same behavior change. Do not claim a component or API until its source, export, and build output exist.
