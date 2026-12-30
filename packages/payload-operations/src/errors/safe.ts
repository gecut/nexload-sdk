import type { AwaitedData, CMSSafeResult, DefinedErrorOf } from "./types.js";

import { isDefinedError } from "./is-defined-error.js";

export async function safe<const TPromise extends PromiseLike<unknown>> (promise: TPromise): Promise<CMSSafeResult<AwaitedData<TPromise>, DefinedErrorOf<TPromise>>> {
  try {
    const data = await promise;

    return [
      null,
      data as AwaitedData<TPromise>,
      false
    ];
  } catch (error) {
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
