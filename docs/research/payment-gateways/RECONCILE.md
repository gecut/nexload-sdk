# Brief: reconcile two gateway drafts into the canonical reference

Two researchers wrote independent drafts of the same gateway reference from
[`BRIEF.md`](./BRIEF.md): `drafts/sonnet/<slug>.md` and `drafts/codex/<slug>.md`. You merge them into one
canonical reference at `<slug>.md` in this folder. An engineer implements the adapter from your file alone.

## Steps

1. Read `BRIEF.md` (the template and citation rules hold unchanged) and both drafts in full.
2. Build a **conflict list**: every fact where the drafts disagree, or one states a fact the other marks
   `not documented`. Include endpoints, field names, types, units, status codes, deadlines and flow order.
3. Settle each conflict by opening the cited primary source yourself (WebFetch / WebSearch; load them with
   ToolSearch if deferred). The primary source wins over both drafts. When the source is unreachable, keep both
   readings in the text, marked `conflict: unresolved`, and add the item to section 11.
4. Write `<slug>.md` in the template, taking the more complete and better-cited text section by section. Keep
   every citation. Drop any fact neither draft cites and you cannot cite yourself.
5. Append a section `## 13. Reconciliation log` listing each conflict, its resolution, and the source that
   settled it.

## Done means

- Every conflict on the list has a resolution or a `conflict: unresolved` mark.
- The union of operations and status codes from both drafts is present, unless a primary source shows one is
  wrong (logged in section 13).
- Only `<slug>.md` is written. The drafts stay untouched.

Finish with a 5-line digest: file path, conflicts found, conflicts settled by source, conflicts left unresolved, and
the most important open question for the implementer.
