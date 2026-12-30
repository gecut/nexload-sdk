import type { AwaitedData, CMSSafeResult, DefinedErrorOf } from "./types.js";

import { isControlFlowError } from "./control-flow.js";
import { isDefinedError } from "./is-defined-error.js";

/**
 * Resolves to `[null, data, false]`, `[definedError, undefined, true]` or `[error, undefined, false]`.
 * Rejects only with an error that Next.js throws to steer a render, such as that of `redirect()`.
 */
export async function safe<const TPromise extends PromiseLike<unknown>> (promise: TPromise): Promise<CMSSafeResult<AwaitedData<TPromise>, DefinedErrorOf<TPromise>>> {
  try {
    const data = await promise;

    return [
      null,
      data as AwaitedData<TPromise>,
      false
    ];
  } catch (error) {
    if (isControlFlowError(error)) {
      throw error;
    }

    if (isDefinedError(error)) {
      return [
        error as DefinedErrorOf<TPromise>,
        undefined,
        true
      ];
    }

    return [
      error,
      undefined,
      false
    ];
  }
}
