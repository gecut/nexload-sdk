export type Fields = Record<PropertyKey, unknown>;

/** A log call must stay cheap, also if a value leads to the whole application. Pino has limits like these too. */
const MAX_KEYS = 1000;
const MAX_DEPTH = 8;
const TRUNCATED = "[Truncated]";

export const UNSERIALIZABLE = "[unable to serialize]";

export function isObject(value: unknown): value is Fields {
  return typeof value === "object" && value !== null;
}

/** A copy for bindings that cannot be spread, with a placeholder for each property that cannot be read. */
export function copyReadable(source: object): Record<string, unknown> {
  let keys: string[];

  try {
    keys = Object.keys(source);
  } catch {
    // Only a `Proxy` can throw here.
    return {};
  }

  return Object.fromEntries(keys.map((key) => {
    try {
      return [key, (source as Record<string, unknown>)[key]];
    } catch {
      return [key, UNSERIALIZABLE];
    }
  }));
}

/** The own properties, ready to change, also those of a frozen object. */
function propertiesOf(source: object): PropertyDescriptorMap {
  const properties: PropertyDescriptorMap = {};

  for (const key of Reflect.ownKeys(source)) {
    const property = Object.getOwnPropertyDescriptor(source, key);

    if (!property) continue;
    property.configurable = true;
    if ("value" in property) property.writable = true;
    // A plain assignment of `__proto__` would change the prototype.
    Object.defineProperty(properties, key, { value: property, enumerable: true });
  }

  return properties;
}

/** Sets a property without a call of a setter. A new property is hidden from JSON. */
export function setOwn(target: object, key: PropertyKey, value: unknown): void {
  const enumerable = Object.getOwnPropertyDescriptor(target, key)?.enumerable === true;

  Object.defineProperty(target, key, { value, enumerable, writable: true, configurable: true });
}

/** A shallow copy with the prototype, so that methods and getters still work. */
export function cloneInstance(source: object): Fields {
  if (Array.isArray(source)) return [...source as unknown[]] as unknown as Fields;

  return Object.create(Object.getPrototypeOf(source) as object | null, propertiesOf(source)) as Fields;
}

/** The value of an own property, without a call of its getter. */
function ownValue(source: object, key: PropertyKey): unknown {
  return Object.getOwnPropertyDescriptor(source, key)?.value;
}

/** The objects through which `source` reaches `target`, with `source` itself. The nearest objects come first. */
function holdersOf(source: object, target: object): Set<object> {
  const parents = new Map<object, object[]>([[source, []]]);
  let keysLeft = MAX_KEYS;

  // A `Map` also gives the objects that are added during the loop.
  for (const holder of parents.keys()) {
    // Bytes hold no objects.
    if (holder === target || ArrayBuffer.isView(holder)) continue;

    for (const key of Reflect.ownKeys(holder)) {
      if (--keysLeft < 0) break;

      const value = ownValue(holder, key);

      if (!isObject(value)) continue;

      const known = parents.get(value);

      if (known) known.push(holder);
      else parents.set(value, [holder]);
    }
    if (keysLeft < 0) break;
  }

  const holders = new Set<object>();
  const found = [target];

  for (let object = found.pop(); object; object = found.pop()) {
    for (const parent of parents.get(object) ?? []) {
      if (holders.has(parent)) continue;
      holders.add(parent);
      found.push(parent);
    }
  }

  return holders;
}

/**
 * Puts `replacement` where `source` holds `target`. Copies only the objects on the way to it, and gives `source`
 * itself if it finds none. It is for frozen objects.
 */
export function replaceObject(source: Fields, target: object, replacement: object): Fields {
  const holders = holdersOf(source, target);
  const copies = new Map<object, object>([[target, replacement]]);

  function copy(value: object): object {
    const known = copies.get(value);

    if (known) return known;
    if (!holders.has(value)) return value;

    const result = cloneInstance(value);

    copies.set(value, result);
    for (const key of Reflect.ownKeys(value)) {
      const child = ownValue(value, key);

      if (isObject(child)) setOwn(result, key, copy(child));
    }

    return result;
  }

  return copy(source) as Fields;
}

function isPlain(value: object): boolean {
  const prototype = Object.getPrototypeOf(value) as object | null;

  return prototype === null || prototype === Object.prototype;
}

/** Whether a copy of the properties can stand for the object. A `URL`, a `Map` or an error needs its original. */
function isCopyable(value: Fields, keys: PropertyKey[], isDetached: boolean): boolean {
  if (Array.isArray(value) || isPlain(value)) return true;

  const isUntagged = Object.prototype.toString.call(value) === "[object Object]";

  // An original can give a hidden value back later, so only one without properties stays, such as a `URL`.
  return isDetached ? isUntagged || keys.length > 0 : isUntagged && keys.length > 0;
}

/**
 * A copy of the result of `toJSON`, because pino does not clone all that it censors: not behind a getter, and not
 * if an exact path and a wildcard path meet. What is beyond the limits stays shared with the source.
 *
 * `isDetached` is for a console, which keeps the objects after the hidden values are back in their place. The copy
 * then shares no object with own properties, because one of them could lead to such a value, and ends at the limits.
 *
 * With `names`, only these properties of the source are copied, because pino changes no others.
 */
export function copyTree(source: unknown, isDetached: boolean, names?: ReadonlySet<PropertyKey>): unknown {
  const copies = new Map<object, unknown>();
  let keysLeft = MAX_KEYS;

  /** What JSON would show of an instance while the values are hidden. A copy can lack its private fields. */
  function copyJson(value: Fields, depth: number): unknown {
    try {
      const json = (value.toJSON as () => unknown)();

      return json === value ? copy({ ...value, toJSON: undefined }, depth) : copy(json, depth + 1);
    } catch {
      return UNSERIALIZABLE;
    }
  }

  /** Copies an own property. A getter of a detached object is read now, because later it would give a hidden value. */
  function copyProperty(value: Fields, key: PropertyKey, result: Fields, depth: number): void {
    const property = Object.getOwnPropertyDescriptor(value, key);

    if (!isDetached || !property?.get) {
      if (isObject(property?.value)) setOwn(result, key, copy(property.value, depth));

      return;
    }

    let child: unknown;

    try {
      child = value[key];
    } catch {
      child = UNSERIALIZABLE;
    }
    setOwn(result, key, copy(child, depth));
  }

  function copy(value: unknown, depth: number): unknown {
    if (!isObject(value)) return value;
    if (copies.has(value)) return copies.get(value);

    const isCollection = isDetached && (value instanceof Map || value instanceof Set);

    // An instance with `toJSON` can need its private fields.
    const hasToJSON = !isCollection && !isPlain(value) && typeof value.toJSON === "function";

    if (hasToJSON && !isDetached) return value;

    const keys = ArrayBuffer.isView(value) ? [] : Reflect.ownKeys(value);
    const size = isCollection ? value.size : keys.length;

    if (!isCollection && !isCopyable(value, keys, isDetached)) return value;
    if (depth > MAX_DEPTH || size > keysLeft) return isDetached ? TRUNCATED : value;
    keysLeft -= size;

    if (value instanceof Map && isCollection) {
      const map = new Map<unknown, unknown>();

      copies.set(value, map);
      for (const [key, item] of value) map.set(copy(key, depth + 1), copy(item, depth + 1));

      return map;
    }
    if (value instanceof Set && isCollection) {
      const set = new Set<unknown>();

      copies.set(value, set);
      for (const item of value) set.add(copy(item, depth + 1));

      return set;
    }

    if (hasToJSON) {
      const json = copyJson(value, depth);

      copies.set(value, json);

      return json;
    }

    const result = cloneInstance(value);

    copies.set(value, result);
    for (const key of keys) copyProperty(value, key, result, depth + 1);

    return result;
  }

  if (!names || !isObject(source) || !isPlain(source)) return copy(source, 0);

  let result = source;

  for (const name of names) {
    if (!Object.hasOwn(source, name)) continue;
    if (result === source) result = { ...source };
    result[name] = copy(source[name], 1);
  }

  return result;
}
