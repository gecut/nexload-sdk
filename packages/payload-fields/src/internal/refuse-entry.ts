import type { FieldHookArgs } from "payload";

import { t } from "../i18n/messages.js";
import { entryLabel } from "./entry-label.js";

/**
 * Stops a save from a `beforeValidate` hook, with the answer that a failed validation gives.
 *
 * It does not ask whether Payload will validate, because a hook cannot know: Payload skips the validation of a draft,
 * and in every collection that of a field whose own condition or whose parent's condition fails.
 */
export async function refuseEntry (args: FieldHookArgs, messageKey: string): Promise<never> {
  const { collection, global, path, req, } = args;
  // Loaded here, because the factories are also part of browser bundles, where package.json leaves `payload` out.
  const { ValidationError, } = await import("payload");

  throw new ValidationError({
    collection: collection?.slug,
    errors: [
      {
        label: entryLabel(args),
        message: t(req.i18n.language, messageKey),
        path: path.join("."),
      }
    ],
    global: global?.slug,
    req,
  }, req.t);
}
