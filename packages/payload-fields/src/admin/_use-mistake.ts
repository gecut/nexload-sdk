import { type RefObject, useEffect, useState } from "react";

/** `unnamed`: the person may still be busy with the text. `named`: the message shows, and it stays until the mistake is gone. */
type Mistake = "none" | "unnamed" | "named";

/**
 * The mistake in the text of the person. An unnamed one is named when the focus has left `box`.
 * The message moves everything below it, so it waits for the end of a press: the pressed button must stay under the pointer,
 * or the browser gives it no click. Not every browser focuses a pressed button, so the target of a blur does not tell enough.
 */
export function useMistake (box: RefObject<HTMLElement | null>) {
  const [mistake, setMistake] = useState<Mistake>("none");

  useEffect(() => {
    if (mistake !== "unnamed") return;
    let pressed = false;
    let timer: ReturnType<typeof setTimeout> | undefined;

    // The click follows in the same task as the release, and after it the focus is where it belongs.
    const look = () => {
      clearTimeout(timer);
      if (pressed) return;
      timer = setTimeout(() => {
        if (!box.current?.contains(document.activeElement)) setMistake("named");
      });
    };
    const press = () => {
      pressed = true;
      clearTimeout(timer);
    };
    // Looks also without a blur: a focused day that goes away with the calendar sends none.
    const release = () => {
      pressed = false;
      look();
    };

    document.addEventListener("focusout", look);
    window.addEventListener("pointerdown", press, { capture: true, });
    window.addEventListener("pointerup", release, { capture: true, });
    window.addEventListener("pointercancel", release, { capture: true, });

    return () => {
      clearTimeout(timer);
      document.removeEventListener("focusout", look);
      window.removeEventListener("pointerdown", press, { capture: true, });
      window.removeEventListener("pointerup", release, { capture: true, });
      window.removeEventListener("pointercancel", release, { capture: true, });
    };
  }, [mistake, box]);

  return [mistake, setMistake] as const;
}
