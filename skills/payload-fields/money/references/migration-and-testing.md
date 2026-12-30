# Migration and testing

## Migration workflow

1. Inspect current stored values and every producer/consumer read-only.
2. Confirm whether values are major, minor, mixed, rounded, or nullable.
3. Define exact conversion using currency fraction digits.
4. Reject values that cannot convert exactly or exceed safe integer range.
5. Update schema, APIs, hooks, fixtures, jobs, and clients in one rollout plan.
6. Run a dry-run report with counts/samples before requesting approval for production writes.

From version 4 to 5: find clients that send text, and replace `"125,000 تومان"` with `125000`. Find amounts that an older version cut, for example prices under 1,000 in a table of large ones. Remove code that strips separators before `parseMoneyToMinorUnits`.

No automatic migration ships with the factory. Do not write production data without explicit authorization.

Avoid double conversion: already-minor integers must not be parsed/scaled again. Store migration version/evidence outside the field hook rather than guessing per request.

## Pure tests

- Persian and Arabic digits/group/decimal separators;
- custom fraction padding and excess precision;
- misplaced separators and currency words are refused;
- negative syntax versus field negative policy;
- unsafe integer rejection and malformed forms;
- format locale/digits/grouping/currency toggles;
- invalid currency definition.

## Field tests

- optional and required empty values;
- safe integer versus float/NaN/unsafe;
- negative allowed/denied;
- exact min/max boundaries and inverted config;
- consumer validator called only after package checks;
- protected name/type/component/metadata;
- text through a real `create`, `update`, draft save and `updateGlobal`, in a group and in a block row: the stored amount is exact or the old one;
- Admin valid, partial, blank, and read-only states.

## Migration tests

Use representative snapshots and round-trip expected values. Assert counts for converted, unchanged, null, rejected precision, unsafe, and ambiguous records. Verify REST, GraphQL, and Local API examples all use minor integers.
