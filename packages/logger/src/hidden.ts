type Undo = () => void;

/**
 * Changes values in the objects of the caller for the time of a call, and puts the old values back at its end.
 * This is only for objects that a getter gives: the instance can keep them where no copy can replace them, such as
 * a private field, a closure or a `Map`. JavaScript runs nothing else during the call.
 */
export type HiddenValues = {
  /** Runs a call, and then undoes the changes that were made in it. Calls can be nested. */
  run<Result>(call: () => Result): Result;
  /** Changes a property until the end of the call. False if the object does not allow it. */
  set(object: object, key: PropertyKey, value: unknown): boolean;
  isActive(): boolean;
  /** The number of changes that are in place now. */
  count(): number;
};

/** Changes a property and gives the way back, or nothing if the property did not change. */
function change(object: object, key: PropertyKey, value: unknown): Undo | undefined {
  const property = Object.getOwnPropertyDescriptor(object, key);
  let undo: Undo;

  if (property && "value" in property && property.writable) {
    // An assignment keeps the object fast. It calls no setter, because the property is a value.
    Reflect.set(object, key, value);
    undo = () => { Reflect.set(object, key, property.value); };
  } else {
    // A new property is hidden from JSON.
    Reflect.defineProperty(object, key, {
      value, writable: true, configurable: true, enumerable: property?.enumerable === true,
    });
    undo = property
      ? () => { Reflect.defineProperty(object, key, property); }
      : () => { Reflect.deleteProperty(object, key); };
  }

  const isChanged = () => Object.is(Object.getOwnPropertyDescriptor(object, key)?.value, value);

  if (!isChanged()) return undefined;

  // `toJSON` can write into the object too. Its value stays.
  return () => { if (isChanged()) undo(); };
}

export function createHiddenValues(): HiddenValues {
  const changes: Undo[] = [];
  let isActive = false;

  return {
    run(call) {
      const wasActive = isActive;
      const start = changes.length;

      isActive = true;
      try {
        return call();
      } finally {
        while (changes.length > start) {
          try {
            changes.pop()?.();
          } catch {
            // Only a `Proxy` can throw here. The other values must still come back.
          }
        }
        isActive = wasActive;
      }
    },
    set(object, key, value) {
      try {
        const undo = change(object, key, value);

        if (undo) changes.push(undo);

        return undo !== undefined;
      } catch {
        return false;
      }
    },
    isActive: () => isActive,
    count: () => changes.length,
  };
}
