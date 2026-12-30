import * as z from "zod";

export type LengthBounds = {
  minimum?: number
  maximum?: number
  /** Lets length 0 pass whatever the minimum is. */
  allowEmpty?: boolean
};

/**
 * Bounds `value.length`: UTF-16 units of a string, as Payload counts them, or rows of an array.
 * `z.minLength()` and `z.maxLength()` count the code points of a string.
 */
export function lengthCheck (
  origin: "array" | "string", bounds: LengthBounds
): z.core.$ZodCheck<string | readonly unknown[]> {
  const { allowEmpty = false, maximum, minimum, } = bounds;
  const check = z.check<string | readonly unknown[]>((payload) => {
    const { value, } = payload;
    const issue = { origin, inclusive: true, input: value, inst: check, continue: true, };

    if (minimum !== undefined && value.length < minimum && !(allowEmpty && value.length === 0)) {
      payload.issues.push({ ...issue, code: "too_small", minimum, });
    }
    if (maximum !== undefined && value.length > maximum) {
      payload.issues.push({ ...issue, code: "too_big", maximum, });
    }
  });

  // A wrong row must not hide a wrong number of rows. A string check runs only on a string.
  if (origin === "array") check._zod.def.when = ({ value, }) => Array.isArray(value);
  // `z.toJSONSchema()` reads the bounds from the bag.
  check._zod.onattach.push(({ _zod: { bag, }, }) => {
    if (minimum !== undefined && !allowEmpty) bag.minimum = Math.max(
      minimum, Number(bag.minimum ?? minimum)
    );
    if (maximum !== undefined) bag.maximum = Math.min(
      maximum, Number(bag.maximum ?? maximum)
    );
  });

  return check;
}
