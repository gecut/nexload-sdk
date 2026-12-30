import type { CMSOperationResultOf } from "./types.js";

import { isDefinedError } from "./is-defined-error.js";

/**
 * Turns a call into plain data that survives serialization, for example the return value of a
 * `"use cache"` function. Only a defined error becomes a result. Every other error is thrown as it
 * is, so a cache never stores a timeout or an outage.
 */
export async function toResult<const TPromise extends PromiseLike<unknown>> (promise: TPromise): Promise<CMSOperationResultOf<TPromise>> {
  try {
    const data = await promise;

    return { data, ok: true, } as CMSOperationResultOf<TPromise>;
  } catch (error) {
    if (!isDefinedError(error)) {
      throw error;
    }

    return {
      error: {
        code: error.code,
        data: error.data,
        message: error.message,
        status: error.status,
      },
      ok: false,
    } as CMSOperationResultOf<TPromise>;
  }
}
