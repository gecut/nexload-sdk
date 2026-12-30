import { BUILT_IN_ERROR_STATUS, createInternalError } from "./built-in-errors.js";
import { CMSOperationError } from "./cms-operation-error.js";

/**
 * Codes that say more than the status does. `INPUT_VALIDATION_FAILED` promises that the operation
 * did not run and carries `data.issues`; a bare 422 or 500 does not tell that.
 */
const CODES_WITH_OWN_MEANING = new Set([
  "INPUT_VALIDATION_FAILED",
  "OUTPUT_VALIDATION_FAILED"
]);

const CODE_BY_STATUS = new Map<number, string>(Object.entries(BUILT_IN_ERROR_STATUS)
  .filter(([code]) => !CODES_WITH_OWN_MEANING.has(code))
  .map(([code, status]) => [
    status,
    code
  ]));

/**
 * The error for an answer whose body is not an error envelope of the operation: only its HTTP status
 * is known. A status outside 400 to 599 is a server error with status 500.
 */
export function createHTTPStatusError (
  status: number,
  cause?: unknown
): CMSOperationError<string, undefined, false> {
  if (status < 400 || status > 599) {
    return createInternalError(cause);
  }

  return new CMSOperationError({
    cause,
    code: CODE_BY_STATUS.get(status) ?? (status < 500 ? "BAD_REQUEST" : "INTERNAL_SERVER_ERROR"),
    data: undefined,
    defined: false,
    message: `The server answered with HTTP status ${status}.`,
    status,
  });
}
