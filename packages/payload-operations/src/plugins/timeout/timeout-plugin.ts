import type { CMSClientTransportRequest } from "../../transport/types.js";

import { isControlFlowError } from "../../errors/control-flow.js";
import { defineClientPlugin } from "../define-client-plugin.js";
import { CMSClientTimeoutError } from "./cms-client-timeout-error.js";
import { startDeadline } from "./deadline.js";

/** The longest time that a timer can hold. Above it, Node fires after 1 ms. */
const MAX_TIMEOUT = 2_147_483_647;

export interface TimeoutPluginOptions {
  /** Milliseconds for the whole call, its body included. A function chooses them for each request. */
  timeout: number | ((request: CMSClientTransportRequest) => number)
}

export function timeoutPlugin (options: TimeoutPluginOptions) {
  const { timeout: configured, } = options;

  if (typeof configured !== "function") {
    assertTimeout(configured);
  }

  return defineClientPlugin({
    name: "timeout",
    wrapTransport: (next) => async (request) => {
      const timeout = typeof configured === "function"
        ? configured(request)
        : configured;
      assertTimeout(timeout);

      const deadline = startDeadline(
        timeout, request.init.signal
      );

      try {
        const response = await next({
          ...request,
          init: {
            ...request.init,
            signal: deadline.signal,
          },
        });

        // The body still has to load, so the deadline goes on until the call has ended. Nobody tells
        // the end of a native SDK call: its deadline runs out, but does not keep the process alive.
        if (request.onSettled) {
          request.onSettled(deadline.dispose);
        } else {
          deadline.unref();
        }

        return response;
      } catch (error) {
        deadline.dispose();

        if (
          deadline.timedOut()
          && request.source === "operation"
          && !isControlFlowError(error)
        ) {
          throw new CMSClientTimeoutError(
            timeout, error
          );
        }

        throw error;
      }
    },
  });
}

function assertTimeout (timeout: unknown): asserts timeout is number {
  if (
    typeof timeout !== "number"
    || !Number.isInteger(timeout)
    || timeout <= 0
  ) {
    throw new TypeError("Timeout must be a positive finite integer.");
  }

  if (timeout > MAX_TIMEOUT) {
    throw new TypeError(`Timeout must not exceed ${MAX_TIMEOUT}ms.`);
  }
}
