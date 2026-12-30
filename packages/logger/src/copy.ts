export type Fields = Record<PropertyKey, unknown>;

export function isObject(value: unknown): value is Fields {
  return typeof value === "object" && value !== null;
}

export function isPlain(value: object): boolean {
  const prototype = Object.getPrototypeOf(value) as object | null;

  return prototype === null || prototype === Object.prototype || Array.isArray(value);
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
  return Object.create(Object.getPrototypeOf(source) as object | null, propertiesOf(source)) as Fields;
}

/**
 * A deep copy of the objects that `isCopied` accepts. The copy shares all others with the source.
 * `copies` holds what is already copied: an object that is in the source twice is one object in the copy too.
 */
export function copyGraph(source: unknown, isCopied: (value: object) => boolean, copies = new Map<object, unknown>()): unknown {
  if (!isObject(source)) return source;
  if (copies.has(source)) return copies.get(source);
  if (!isCopied(source)) return source;

  const copy = Array.isArray(source) ? [...source as unknown[]] as unknown as Fields : cloneInstance(source);

  copies.set(source, copy);
  copies.set(copy, copy);

  for (const key of Reflect.ownKeys(copy)) {
    const value = Object.getOwnPropertyDescriptor(copy, key)?.value as unknown;

    if (isObject(value)) copy[key] = copyGraph(value, isCopied, copies);
  }

  return copy;
}

/** The objects through which `source` reaches `target`, with `source` itself. */
function holdersOf(source: object, target: object): Set<object> {
  const parents = new Map<object, object[]>([[source, []]]);
  const open = [source];

  for (let holder = open.pop(); holder; holder = open.pop()) {
    // Bytes hold no objects.
    if (ArrayBuffer.isView(holder)) continue;

    for (const key of Reflect.ownKeys(holder)) {
      const value = Object.getOwnPropertyDescriptor(holder, key)?.value as unknown;

      if (!isObject(value)) continue;

      const known = parents.get(value);

      if (known) {
        known.push(holder);
      } else {
        parents.set(value, [holder]);
        if (value !== target) open.push(value);
      }
    }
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

/** Puts `replacement` where `source` holds `target`, at any depth. Copies only the objects on the way to it. */
export function replaceObject(source: Fields, target: object, replacement: object): Fields {
  const holders = holdersOf(source, target);

  return copyGraph(source, (value) => holders.has(value), new Map([[target, replacement]])) as Fields;
}

/** Whether two values have the same enumerable content. */
export function isSame(left: unknown, right: unknown, compared = new Set<object>()): boolean {
  if (Object.is(left, right)) return true;
  if (!isObject(left) || !isObject(right)) return false;
  if (compared.has(left)) return true;
  compared.add(left);

  const keys = Object.keys(left);

  return keys.length === Object.keys(right).length &&
    keys.every((key) => Object.hasOwn(right, key) && isSame(left[key], right[key], compared));
}
