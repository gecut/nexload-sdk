import * as z from "zod";

/** Bounds the UTF-16 units of a text, as Payload counts them. `min()` and `max()` of Zod count code points. */
export function textLength ({ maximum, minimum, }: { minimum?: number; maximum?: number }): z.core.$ZodCheck<string> {
  const check = z.check<string>(({ issues, value, }) => {
    const issue = { origin: "string", inclusive: true, input: value, inst: check, continue: true, } as const;

    if (minimum !== undefined && value.length < minimum) issues.push({ ...issue, code: "too_small", minimum, });
    if (maximum !== undefined && value.length > maximum) issues.push({ ...issue, code: "too_big", maximum, });
  });

  // `z.toJSONSchema()` reads the bounds from the bag.
  check._zod.onattach.push(({ _zod: { bag, }, }) => {
    if (minimum !== undefined) bag.minimum = minimum;
    if (maximum !== undefined) bag.maximum = maximum;
  });

  return check;
}
