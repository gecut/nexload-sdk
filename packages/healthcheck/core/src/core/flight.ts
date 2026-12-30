import { createTimeoutError } from "./timeout.js";

/**
 * A call that never settles is forgotten when it is older than both limits, so the next caller
 * starts a new one: at most one new start per check in that time while the old call is stuck.
 */
export const STUCK_FLIGHT_MS = 30_000;
export const STUCK_FLIGHT_TIMEOUTS = 10;

export type FlightOutcome<T>
  = | { kind: "value", value: T }
    | { kind: "error", error: unknown }
    | { kind: "timeout" }
    | { kind: "aborted", reason: unknown };

export interface FlightResult<T> {
  outcome: FlightOutcome<T>
  observedAt: string
  startedAt: number
  /** The time of this caller is over. A timer may say so a little before the clock does. */
  waitOver: boolean
}

export interface FlightRequest<T> {
  owner: object
  key: string
  /** The time one call may take. */
  timeoutMs: number
  /** The time this caller may wait, when it is shorter. */
  waitMs?: number
  signal?: AbortSignal
  start: (signal: AbortSignal) => Promise<T> | T
}

export interface FlightPool {
  join<T> (request: FlightRequest<T>): Promise<FlightResult<T>>
}

/** Gets the outcome, or `undefined` when a late call has settled and the way is free for a new one. */
type Wake = (outcome: FlightOutcome<unknown> | undefined) => void;

interface Flight {
  observedAt: string
  startedAt: number
  timeoutMs: number
  /** Past its deadline or aborted: nobody gets its outcome any more. */
  late: boolean
  waiters: Set<Wake>
  abort: (reason: unknown) => void
}

/** Shares one running call per owner and key. `join` never rejects. */
export function createFlightPool (now: () => number): FlightPool {
  const flights = new WeakMap<object, Map<string, Flight>>();

  function find ({ owner, key, }: FlightRequest<unknown>): Flight | undefined {
    const flight = flights.get(owner)?.get(key);

    if (!flight) return undefined;

    const limit = Math.max(
      STUCK_FLIGHT_MS, STUCK_FLIGHT_TIMEOUTS * flight.timeoutMs
    );

    return now() - flight.startedAt < limit ? flight : undefined;
  }

  function launch ({ owner, key, timeoutMs, start, }: FlightRequest<unknown>): Flight {
    const controller = new AbortController();
    const waiters = new Set<Wake>();
    const wakeAll = (outcome: FlightOutcome<unknown> | undefined) => {
      for (const wake of waiters) wake(outcome);
    };
    const timer = setTimeout(
      () => {
        flight.late = true;
        wakeAll({ kind: "timeout", });
        controller.abort(createTimeoutError());
      }, timeoutMs
    );
    const flight: Flight = {
      observedAt: new Date().toISOString(),
      startedAt: now(),
      timeoutMs,
      late: false,
      waiters,
      abort (reason) {
        clearTimeout(timer);
        flight.late = true;
        controller.abort(reason);
      },
    };
    const settle = (outcome: FlightOutcome<unknown>) => {
      clearTimeout(timer);

      const byKey = flights.get(owner);

      if (byKey?.get(key) === flight) byKey.delete(key);

      wakeAll(flight.late ? undefined : outcome);
    };
    const byKey = flights.get(owner) ?? new Map<string, Flight>();

    flights.set(
      owner, byKey.set(
        key, flight
      )
    );
    // Starting inside the chain makes a synchronous throw an outcome like any other.
    void Promise.resolve()
      .then(() => {
        // Every caller may be gone by now. A check started here would get a signal that never fires its event.
        controller.signal.throwIfAborted();

        return start(controller.signal);
      })
      .then(
        (value) => settle({ kind: "value", value, }), (error: unknown) => settle({ kind: "error", error, })
      );

    return flight;
  }

  return {
    async join<T> (request: FlightRequest<T>): Promise<FlightResult<T>> {
      const { signal, timeoutMs, waitMs = timeoutMs, } = request;
      const limit = Math.min(
        timeoutMs, waitMs
      );
      let seen: Pick<Flight, "observedAt" | "startedAt"> = { observedAt: new Date().toISOString(), startedAt: now(), };
      let flight: Flight | undefined;
      let wake: Wake | undefined;
      let timer: ReturnType<typeof setTimeout> | undefined;
      let left: FlightOutcome<T> | undefined;
      let waitOver = false;

      const leave = (outcome: FlightOutcome<T>) => {
        left ??= outcome;
        wake?.(outcome);
      };
      const onWaitOver = () => {
        waitOver = true;
        leave({ kind: "timeout", });
      };
      const onAbort = () => {
        const waited = wake !== undefined && flight?.waiters.has(wake);
        leave({ kind: "aborted", reason: signal?.reason, });

        // The last caller is gone. The call keeps its place until it settles, so aborts cannot pile up calls.
        if (waited && flight?.waiters.size === 0 && !flight.late) flight.abort(signal?.reason);
      };

      if (signal?.aborted) {
        left = { kind: "aborted", reason: signal.reason, };
      } else if (limit <= 0) {
        onWaitOver();
      } else {
        signal?.addEventListener(
          "abort", onAbort, { once: true, }
        );
      }

      try {
        while (!left) {
          const current = find(request) ?? launch(request);
          flight = current;
          seen = current;
          // One timer for the whole wait. It starts after the timer of the call, so the call ends first when both are due.
          timer ??= setTimeout(
            onWaitOver, Math.ceil(limit)
          );

          const outcome = await new Promise<FlightOutcome<unknown> | undefined>((resolve) => {
            const waiter: Wake = (value) => {
              current.waiters.delete(waiter);
              resolve(value);
            };
            wake = waiter;
            current.waiters.add(waiter);
          });

          // A call that another caller gave less time says nothing about the time of this one.
          const cutShort = outcome?.kind === "timeout" && current.timeoutMs < timeoutMs;

          if (outcome && !cutShort) left = outcome as FlightOutcome<T>;
        }
      } finally {
        clearTimeout(timer);
        signal?.removeEventListener(
          "abort", onAbort
        );
      }

      return { outcome: left, observedAt: seen.observedAt, startedAt: seen.startedAt, waitOver, };
    },
  };
}
