import type {
  CMSOperationCallOptions,
  CMSOperationContract
} from "../contract/types.js";
import type { CMSClientTransport } from "../transport/types.js";

import {
  createFrameworkError,
  createInputValidationError
} from "../errors/built-in-errors.js";
import { sanitizeZodIssues } from "../errors/validation-error.js";
import { parseValue } from "../internal/codec.js";
import { createOperationInit } from "./headers.js";
import { parseOperationResponse } from "./response.js";
import { joinOperationURL } from "./url.js";

export interface RequestOperationOptions {
  baseInit?: RequestInit
  baseURL: string
  callOptions?: CMSOperationCallOptions
  definition: CMSOperationContract
  input: unknown
  name: string
  path: string
  transport: CMSClientTransport
}

export async function requestOperation (options: RequestOperationOptions): Promise<unknown> {
  const inputResult = await parseValue(
    options.definition.input, options.input, { async: options.definition.async, name: options.name, }
  );

  if (!inputResult.success) {
    throw createInputValidationError(
      sanitizeZodIssues(inputResult.error.issues), inputResult.error
    );
  }

  let body: string | undefined;

  try {
    body = options.input === undefined
      ? undefined
      : JSON.stringify(options.input);
  } catch (error) {
    throw createFrameworkError(
      "BAD_REQUEST", "Operation input is not JSON serializable.", { cause: error, }
    );
  }

  if (options.input !== undefined && body === undefined) {
    throw createFrameworkError(
      "BAD_REQUEST", "Operation input is not JSON serializable."
    );
  }

  const init = createOperationInit(
    options.baseInit, options.callOptions, body
  );
  const settlement = createSettlement();
  let result: unknown;

  try {
    const response = await options.transport({
      init,
      onSettled: settlement.onSettled,
      operation: {
        name: options.name,
        path: options.path,
      },
      source: "operation",
      url: joinOperationURL(
        options.baseURL, options.path
      ),
    });

    result = await parseOperationResponse(
      response, options.definition, { name: options.name, signal: init.signal, }
    );
  } catch (error) {
    // The failure of the call says more than one of a callback.
    settlement.settle();
    throw error;
  }

  const [callbackFailure] = settlement.settle();

  if (callbackFailure !== undefined) {
    throw callbackFailure.error;
  }

  return result;
}

interface CallbackFailure {
  readonly error: unknown
}

interface Settlement {
  onSettled: (callback: () => void) => void
  /** Runs the callbacks and returns the failures among them. */
  settle: () => readonly CallbackFailure[]
}

function createSettlement (): Settlement {
  const callbacks: (() => void)[] = [];
  let settled = false;

  return {
    onSettled: (callback) => {
      if (settled) {
        callback();
      } else {
        callbacks.push(callback);
      }
    },
    settle: () => {
      settled = true;

      return runAll(callbacks);
    },
  };
}

/** Runs every callback, also after one that throws, so that no plugin keeps a timer of the call. */
function runAll (callbacks: readonly (() => void)[]): CallbackFailure[] {
  const failures: CallbackFailure[] = [];

  for (const callback of callbacks) {
    try {
      callback();
    } catch (error) {
      failures.push({ error, });
    }
  }

  return failures;
}
