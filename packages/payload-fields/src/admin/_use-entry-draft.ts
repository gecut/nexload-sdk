import { useState } from "react";

/** `seen` is the value that the form gave last, `waiting` holds the sent values that it did not give back yet. */
type Draft<V> = { text: string, seen: V, waiting: V[] };

/**
 * The text of the person in an input whose form value has another form, like an amount or a date.
 * The form hands a sent value back one render late or later, so the text stays while the form gives the last value or one
 * of the sent ones. Any other value comes from outside, for example from a reset, and ends the draft.
 */
export function useEntryDraft<V> (value: V) {
  const [stored, setDraft] = useState<Draft<V> | null>(null);
  let draft = stored;

  if (draft && !Object.is(draft.seen, value)) {
    const arrived = draft.waiting.findIndex((sent) => Object.is(sent, value));

    draft = arrived < 0 ? null : { text: draft.text, seen: value, waiting: draft.waiting.slice(arrived + 1), };
    setDraft(draft);
  }

  return {
    /** `null` when the text of the form value must be shown. */
    text: draft?.text ?? null,
    /** The person changed the text, and `sent` goes to the form for it. */
    change: (text: string, sent: V) => setDraft((current) => {
      const { seen, waiting, } = current ?? { seen: value, waiting: [], };
      const last = waiting.length ? waiting[waiting.length - 1] : seen;

      return { text, seen, waiting: Object.is(last, sent) ? waiting : [...waiting, sent], };
    }),
    /** Another text for the same value. */
    settle: (text: string) => setDraft((current) => current && { ...current, text, }),
  };
}
