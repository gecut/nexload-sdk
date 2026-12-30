import type { Where } from "payload";

import { useListQuery } from "@payloadcms/ui";
import { useCallback, useEffect, useRef, useState } from "react";

import { isBlankEntry } from "./_blank-entry.js";
import { useMistake } from "./_use-mistake.js";

/** What the text and the value of a condition mean. The hook handles `exists` and an empty text itself. */
export type ConditionReader = {
  /** The value for the query, or `null` when the text cannot be read. */
  read: (text: string, operator: string) => string | null
  /** The text for a value of the query. An unreadable value from a link stays as it is. */
  show: (value: string, operator: string) => string
  /** Whether the value can belong to such a field. */
  accepts: (value: string, operator: string) => boolean
};

/** The condition of the filter as the query holds it. */
type Condition = { name: string, operator: string, value: string | undefined, count: number };

type Shown = Condition & {
  text: string
  /** The value that this filter gave to the query and that has not come back yet. */
  sent: { value: string | undefined } | null
  /** The value at the first render. Payload's own state of this place keeps it, also when another condition moves here. */
  first: string | undefined
  /** Counts the times that the text must be written again. */
  rewrites: number
};

type Group = { and: Array<Record<string, Record<string, unknown> | undefined>> };

export const isList = (operator: string | undefined): boolean => operator === "in" || operator === "not_in";

const isTruth = (text: string) => text === "true" || text === "false";

const accepts = (reader: ConditionReader, value: string, operator: string) =>
  operator === "exists" ? isTruth(value) : reader.accepts(value, operator);

const read = (reader: ConditionReader, text: string, operator: string) =>
  operator !== "exists" ? reader.read(text, operator) : isTruth(text) ? text : null;

const show = (reader: ConditionReader, value: string | undefined, operator: string) =>
  !value || operator === "exists" ? value ?? "" : reader.show(value, operator);

/**
 * The conditions in the order in which Payload shows them. A link can hold a shorter form of the query.
 * Payload has the same function, but its package must stay out of the browser.
 */
function conditionGroups (where: Where | undefined): Group[] {
  const { and, or, } = where ?? {};

  if (Array.isArray(or)) return (and ? or : or.map((group) => (group.and ? group : { and: [group], }))) as Group[];

  return where ? [{ and: Array.isArray(and) ? and : [where], }] as Group[] : [];
}

/** Payload renders a filter without its place in the query, but the lists on the page have the order of the query. */
function placeInQuery (box: Element): { or: number, and: number } | null {
  const position = (list: string) => {
    const item = box.closest(`.where-builder__${list}-filters > li`);

    return item?.parentElement ? Array.from(item.parentElement.children).indexOf(item) : -1;
  };
  const place = { or: position("or"), and: position("and"), };

  return place.or < 0 || place.and < 0 ? null : place;
}

function valueText (value: unknown): string | undefined {
  return value === undefined || value === null || value === "" ? undefined : String(value);
}

/**
 * Follows the query. After a change of the operator, and once more a moment later, Payload writes the value that its own
 * state holds: none, the first one, or one of another field that stood here. It does not know what this filter wrote, so the
 * text of the person stays.
 */
function follow (shown: Shown | null, now: Condition, reader: ConditionReader): Shown {
  // Payload adds a group at the end, so a condition that did not change stays the same one.
  if (shown && shown.name === now.name && shown.operator === now.operator && shown.value === now.value && shown.count <= now.count) {
    return shown.count === now.count ? shown : { ...shown, count: now.count, };
  }
  // Any other change of the count can bring another condition to this place.
  if (shown && shown.name === now.name && shown.count === now.count) {
    const sameOperator = shown.operator === now.operator;

    if (sameOperator && shown.sent && shown.sent.value === now.value) return { ...shown, value: now.value, sent: null, };
    if (now.value === undefined || (!sameOperator && (now.value === shown.first || !accepts(reader, now.value, now.operator)))) {
      const text = sameOperator || (shown.operator !== "exists" && now.operator !== "exists") ? shown.text : "";

      return { ...shown, ...now, text, sent: { value: read(reader, text, now.operator) ?? undefined, }, rewrites: shown.rewrites + 1, };
    }
  }

  return {
    ...now,
    text: show(reader, now.value, now.operator),
    sent: null,
    first: shown ? shown.first : now.value,
    rewrites: shown?.rewrites ?? 0,
  };
}

/**
 * The text of one condition in the list view of Payload, whose own input gives the query only the text that it holds. `attach`
 * is the ref of the element around the input: its place on the page tells the place of the condition.
 */
export function useListCondition (name: string, reader: ConditionReader) {
  const { query, handleWhereChange, } = useListQuery();
  const box = useRef<HTMLDivElement>(null);
  const [place, setPlace] = useState<ReturnType<typeof placeInQuery>>(null);
  const [stored, setShown] = useState<Shown | null>(null);
  const [mistake, setMistake] = useMistake(box);
  const written = useRef(0);
  const groups = conditionGroups(query?.where);
  const condition = place ? groups.at(place.or)?.and.at(place.and)?.[name] : undefined;
  const operator = condition && Object.keys(condition)[0];
  let shown = stored;

  if (condition && operator) {
    shown = follow(stored, { name, operator, value: valueText(condition[operator]), count: groups.length, }, reader);
    if (shown !== stored) setShown(shown);
  }

  const text = shown?.text ?? "";
  const invalid = Boolean(operator && !isBlankEntry(text) && read(reader, text, operator) === null);

  const write = (value: string | undefined) => {
    if (!place || !operator) return;
    const or = groups.map((group, orIndex) => orIndex !== place.or ? group : {
      ...group, and: group.and.map((other, andIndex) => andIndex === place.and ? { [name]: { [operator]: value, }, } : other),
    });

    void handleWhereChange?.({ or, } as Where);
  };

  useEffect(() => {
    if (!shown || written.current === shown.rewrites) return;
    written.current = shown.rewrites;
    if (shown.sent && shown.sent.value !== shown.value) write(shown.sent.value);
  });

  const enter = (entered: string) => {
    if (!shown || !operator) return;
    const value = isBlankEntry(entered) ? undefined : read(reader, entered, operator);

    setMistake(value === null ? "unnamed" : "none");
    if (value === null || value === (shown.sent ?? shown).value) {
      setShown({ ...shown, text: entered, });

      return;
    }
    setShown({ ...shown, text: entered, sent: { value, }, });
    write(value);
  };

  /** Writes the text of the value again in the usual form. */
  const settle = () => {
    if (!shown || isBlankEntry(shown.text)) return;
    const value = read(reader, shown.text, shown.operator);

    if (value) setShown({ ...shown, text: show(reader, value, shown.operator), });
  };

  // The place is known when the element is on the page, and it stays: Payload mounts a moved condition again.
  const attach = useCallback((element: HTMLDivElement | null) => {
    box.current = element;
    if (element) setPlace(placeInQuery(element));
  }, []);

  return {
    attach,
    operator,
    text,
    invalid,
    // While the person types, the text may still become a value.
    alerting: invalid && mistake !== "unnamed",
    enter,
    settle,
  };
}
