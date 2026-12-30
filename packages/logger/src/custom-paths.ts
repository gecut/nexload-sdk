import type { Fields } from "./copy.js";
import type { HiddenValues } from "./hidden.js";

import { cloneInstance, isObject, replaceObject, setOwn, UNSERIALIZABLE } from "./copy.js";

export type Stringify = (value: unknown) => unknown;

/** What pino uses to censor paths for one logger. */
export type LoggerPaths = {
  /** By the first segment of a path. */
  byKey: Record<string, Stringify>;
  /** For the other fields, if a path starts with `*`. */
  others?: Stringify;
  /** For a format argument, where the paths start at the argument itself. */
  argument?: Stringify;
};

/** Each copy of pino has its own symbols for the internals of a logger. The copies of a process are few. */
const pinoSymbols = new Map<string, symbol[]>();

export function findSymbol(logger: object, description: string): symbol | undefined {
  const symbols = pinoSymbols.get(description) ?? [];
  const known = symbols.find((symbol) => symbol in logger);

  if (known) return known;

  for (let owner: object | null = logger; owner; owner = Object.getPrototypeOf(owner) as object | null) {
    const found = Object.getOwnPropertySymbols(owner).find((symbol) => symbol.description === description);

    if (found) {
      pinoSymbols.set(description, [...symbols, found]);

      return found;
    }
  }

  return undefined;
}

/** Where the paths of a function of pino go from a value. A probe fills it when it is first needed. */
type Reach = {
  isRead?: true;
  /** The properties that paths name. */
  names: Set<PropertyKey>;
  /** Whether a wildcard leads into each property. */
  isAny?: boolean;
  /** Whether `names` are all the properties that a path can change. */
  isExact?: boolean;
  /** Whether a path goes into the value. */
  isEntered?: boolean;
  /** Whether pino clones the value. It writes into the value itself if a name and a wildcard lead to it. */
  isCloned?: boolean;
  /** For the values of the named properties, and for those of all others. */
  children: Map<PropertyKey, Reach>;
  others?: Reach;
};

const knownReach = new WeakMap<Stringify, Reach>();

const createReach = (): Reach => ({ names: new Set(), children: new Map() });

const knownPaths = new WeakMap<object, LoggerPaths>();

/**
 * The paths that pino censors for this logger. The options of a child, or options that a caller extended, can have
 * paths that the SDK does not know. Pino keeps a function for each first segment, and always one for arguments.
 */
export function pathsOf(logger: object): LoggerPaths | undefined {
  const symbol = findSymbol(logger, "pino.stringifiers");
  const byKey = symbol && (logger as Record<symbol, unknown>)[symbol];

  if (!isObject(byKey)) return undefined;

  let paths = knownPaths.get(byKey);

  if (!paths) {
    const symbols = Object.getOwnPropertySymbols(byKey);
    const find = (description: string) => {
      const found = symbols.find((candidate) => candidate.description === description);

      return found && byKey[found] as Stringify;
    };
    const others = find("pino.wildcardFirst");

    paths = {
      byKey: byKey as Record<string, Stringify>,
      others,
      argument: others || Object.keys(byKey).length > 0 ? find("pino.redactFmt") : undefined,
    };
    knownPaths.set(byKey, paths);
    for (const censor of [...Object.values(paths.byKey), paths.others, paths.argument]) {
      if (censor) knownReach.set(censor, createReach());
    }
  }

  return paths;
}

const knownGetters = new WeakMap<object, boolean>();

/**
 * Whether an instance inherits getters, or methods that a loop finds, such as those of `Headers`. Pino writes the censor
 * of a wildcard path under the names of such methods. A copy of the own properties does not have them.
 */
export function hasGetters(source: object): boolean {
  const prototype = Object.getPrototypeOf(source) as object | null;

  if (!prototype || prototype === Object.prototype) return false;

  let result = knownGetters.get(prototype);

  if (result === undefined) {
    result = Reflect.ownKeys(prototype).some((name) => {
      const property = Object.getOwnPropertyDescriptor(prototype, name);

      return property?.get !== undefined || property?.enumerable === true;
    }) || hasGetters(prototype);
    knownGetters.set(prototype, result);
  }

  return result;
}

/** The method with which pino ends: `JSON.stringify` calls it on the clone. */
function endWith(onClone: (clone: unknown) => void) {
  return function toJSON(this: unknown): void {
    onClone(this);
  };
}

/**
 * Finds where the paths of `censor` go. There is only the function of pino. So it once censors a probe, which records
 * the names that pino asks for.
 */
function readReach(reach: Reach, censor: Stringify): Reach {
  if (reach.isRead) return reach;
  reach.isRead = true;

  const { names } = reach;
  const anyName = "any";
  const seen = { isAnyRead: false, isCloned: false };
  let hasFailed = false;
  let result: unknown;

  const note = (key: PropertyKey) => {
    if (key !== "toJSON" && typeof key === "string") names.add(key);
  };
  // What pino finds under a name that no path has. Only a wildcard path makes it look inside: for a clone, or for a name.
  const child = new Proxy({}, {
    getPrototypeOf() {
      seen.isAnyRead = true;

      return Object.prototype;
    },
    has() {
      seen.isAnyRead = true;

      return false;
    },
    get(_target, key) {
      if (key !== "toJSON" && typeof key === "string") seen.isAnyRead = true;

      return undefined;
    },
  });
  const prototype = new Proxy(Object.create(null) as object, {
    has(_target, key) {
      note(key);

      return false;
    },
    get(_target, key) {
      if (key === "toJSON") return endWith((clone) => { result = clone; });
      note(key);

      return undefined;
    },
    set(_target, key, value, clone: object) {
      seen.isCloned = true;

      return Reflect.defineProperty(clone, key, { value, enumerable: true, writable: true, configurable: true });
    },
  });
  const probe = Object.create(prototype, {
    [anyName]: { value: child, enumerable: true, writable: true, configurable: true },
  }) as Fields;

  try {
    censor(probe);
  } catch {
    // The caller's own censor function can fail on the probe. Pino calls it after it cloned what the paths reach.
    hasFailed = true;
  }

  const isWhole = !hasFailed && isObject(result);

  // A wildcard at the end of a path puts the censor in the place of the child.
  const isAnyChanged = probe[anyName] !== child || (isWhole && (result as Fields)[anyName] !== child);

  reach.isCloned = seen.isCloned;
  reach.isEntered = seen.isCloned || seen.isAnyRead || isAnyChanged || names.size > 0;
  reach.isAny = seen.isAnyRead;
  reach.isExact = isWhole && seen.isCloned && !isAnyChanged && !seen.isAnyRead;
  // Without all the names no property can stand for the others.
  if (!hasFailed) reach.others = createReach();

  return reach;
}

/** The properties of a value at which the paths of `censor` start, or nothing if it can be any property. */
export function namesOf(censor: Stringify): ReadonlySet<PropertyKey> | undefined {
  const known = knownReach.get(censor);

  // Other functions are made for one value. A probe for each of them would cost more than it saves.
  if (!known) return undefined;

  const { isExact, names } = readReach(known, censor);

  return isExact ? names : undefined;
}

/** The first segment of a path, as pino reads it. */
const FIRST_SEGMENT = /^(?:\[["'`]?(.*?)["'`]?\]|[^.[\]]+)/;

/** Tells the paths of a function that censors a whole record. No probe can read them, because pino copies the record. */
export function rememberPaths(censor: Stringify, paths: readonly string[]): void {
  const names = new Set(paths.map((path) => {
    const first = FIRST_SEGMENT.exec(path);

    return first?.[1] ?? first?.[0] ?? "*";
  }));
  const isAny = names.delete("*");

  knownReach.set(censor, {
    isRead: true, names, isAny, isExact: !isAny, isEntered: true, isCloned: true, children: new Map(), others: createReach(),
  });
}

/** Whether a path can name this property of a value. */
export function canName(censor: Stringify, key: string): boolean {
  const reach = knownReach.get(censor);

  return !reach || !readReach(reach, censor).isExact || reach.names.has(key);
}

/**
 * Whether a path goes into the value that `censor` gets, so that pino clones the value. It also does this if another
 * path ends at the value and replaces it.
 */
export function canEnter(censor: Stringify): boolean {
  const reach = knownReach.get(censor);

  return !reach || readReach(reach, censor).isEntered === true;
}

function childReach({ names, children, others }: Reach, key: PropertyKey): Reach {
  if (!names.has(key)) return others ?? createReach();

  let child = children.get(key);

  if (!child) children.set(key, child = createReach());

  return child;
}

/** The same censoring for the value of one property. */
export function censorIn(censor: Stringify, key: PropertyKey): Stringify {
  const child: Stringify = (value) => censor({ [key]: value });
  const reach = knownReach.get(censor);

  if (reach) knownReach.set(child, childReach(readReach(reach, censor), key));

  return child;
}

/**
 * Gives `convert` each object below `source` into which a path goes and that `isSpecial` picks, with the paths inside
 * it. Also copies the objects into which pino would write without a clone. Gives a changed copy, or `source` itself.
 * The cost depends on what the paths reach, not on the size of the objects.
 */
export function convertAlong(
  source: Fields,
  censor: Stringify,
  isSpecial: (value: Fields) => boolean,
  convert: (value: Fields, key: string, censor: Stringify) => unknown,
): Fields {
  function walk(value: Fields, reach: Reach, censorValue: Stringify): Fields {
    // Pino cannot censor a part of bytes or of a date.
    if (!reach.isEntered || ArrayBuffer.isView(value) || value instanceof Date) return value;

    const names = reach.names as Set<string>;
    // A name also leads to a property that a wildcard does not list.
    const keys = reach.isAny ? new Set([...Object.keys(value), ...names]) : names;
    let result = value;

    if (!reach.isCloned) {
      result = cloneInstance(value);
      // The setter of an own property can write into the original.
      for (const key of keys) if (Object.getOwnPropertyDescriptor(value, key)?.set) setOwn(result, key, value[key]);
    }

    for (const key of keys) {
      const child = Object.hasOwn(value, key) ? value[key] : undefined;

      if (!isObject(child)) continue;

      const next = childReach(reach, key);
      const censorChild: Stringify = (view) => censorValue({ [key]: view });

      if (!readReach(next, censorChild).isEntered) continue;

      const isConverted = isSpecial(child);

      if (isConverted) knownReach.set(censorChild, next);

      const converted = isConverted ? convert(child, key, censorChild) : walk(child, next, censorChild);

      if (converted === child) continue;
      if (result === value) result = cloneInstance(value);
      setOwn(result, key, converted);
    }

    return result;
  }

  const known = knownReach.get(censor);

  return known ? walk(source, readReach(known, censor), censor) : source;
}

/** What pino changed in one object that it cloned: new values, or the changes of a nested clone. */
type Changes = Map<string, { value: unknown } | { nested: Changes } | "removed">;

/** Adds an entry to a map of maps. */
function setIn<Value>(map: Map<object, Map<PropertyKey, Value>>, owner: object, key: PropertyKey, value: Value): void {
  const entries = map.get(owner);

  if (entries) entries.set(key, value);
  else map.set(owner, new Map([[key, value]]));
}

/**
 * Lets pino censor `source`, and records what it reads and writes.
 * Pino clones only what its paths name, and only own properties. It reads and changes all other objects as they are,
 * such as the value of a getter. So it gets proxies: they show the objects of the caller and keep each change for
 * themselves. The cost depends on what the paths reach, not on the size of the objects.
 */
function recordCensoring(source: Fields, censor: Stringify, names: ReadonlySet<PropertyKey> | undefined) {
  const views = new Map<object, object>();
  const originals = new Map<object, object>();
  const prototypes = new Map<object, object>();
  /** What pino changed in objects that it did not clone. */
  const writes = new Map<object, Map<PropertyKey, unknown>>();
  /** The objects that getters gave. A getter can give a new one each time, so pino must always see the first. */
  const given = new Map<object, Map<PropertyKey, Fields>>();
  let hasReadGetter = false;
  let result: unknown;

  // A large value can have many properties that no path names.
  const isShown = (owner: object, key: PropertyKey) => owner !== source || (key !== "toJSON" && (!names || names.has(key)));
  const original = (value: unknown) => isObject(value) ? originals.get(value) ?? value : value;

  function read(owner: object, key: PropertyKey): unknown {
    const known = given.get(owner)?.get(key);

    if (known) return known;

    const property = Object.getOwnPropertyDescriptor(owner, key);

    if (property && "value" in property) return property.value;

    const value = (owner as Fields)[key];

    // Pino reads the own getters of a clone always, and it can.
    if (!property && value !== undefined && typeof value !== "function") hasReadGetter = true;
    if (isObject(value)) setIn(given, owner, key, value);

    return value;
  }

  function show(owner: object, key: PropertyKey): unknown {
    // Pino ends with a call of `toJSON` on its clone, or on the view if it cloned nothing.
    if (owner === source && key === "toJSON") return endWith((clone) => { result = clone; });

    const written = writes.get(owner);

    return viewOf(written?.has(key) ? written.get(key) : read(owner, key));
  }

  /** The prototype of a clone. The getters read the original, which can need its private fields. */
  function prototypeOf(owner: object): object | null {
    const prototype = Object.getPrototypeOf(owner) as object | null;

    if (Array.isArray(owner) || (owner !== source && (!prototype || prototype === Object.prototype))) return prototype;

    let view = prototypes.get(owner);

    if (!view) {
      view = new Proxy(Object.create(owner === source && names ? null : prototype) as object, {
        has: (_target, key) => key in owner,
        get: (_target, key) => show(owner, key),
        // Pino lists the properties of what it clones. A wildcard then reads the inherited ones that a loop finds,
        // such as the getters of a `Request`. The getters of a class are not among them.
        ownKeys() {
          for (const _key in prototype) {
            hasReadGetter = true;
            break;
          }

          return [];
        },
        // An assignment to a clone must not fail on a getter with the same name.
        set: (_target, key, value, clone: object) =>
          Reflect.defineProperty(clone, key, { value, enumerable: true, writable: true, configurable: true }),
      });
      prototypes.set(owner, view);
    }

    return view;
  }

  function viewOf(value: unknown): unknown {
    if (!isObject(value)) return value;

    let view = views.get(value);

    if (!view) {
      const isArray = Array.isArray(value);

      // Pino needs the real object of a date, and a copy of bytes is large. No path can censor a part of them.
      view = value instanceof Date || ArrayBuffer.isView(value) ? {} : new Proxy(isArray ? [] : {}, {
        get: (_target, key) => show(value, key),
        set(_target, key, next) {
          setIn(writes, value, key, original(next));

          return true;
        },
        deleteProperty(_target, key) {
          setIn(writes, value, key, undefined);

          return true;
        },
        has: (_target, key) => key in value,
        ownKeys: () => value === source && names
          ? [...names].filter((key) => Object.hasOwn(value, key)) as string[]
          : Reflect.ownKeys(value).filter((key) => isShown(value, key)),
        getOwnPropertyDescriptor(target, key) {
          if (isArray && key === "length") return Reflect.getOwnPropertyDescriptor(target, key);

          const property = Object.getOwnPropertyDescriptor(value, key);

          return property && { value: undefined, writable: true, configurable: true, enumerable: property.enumerable === true };
        },
        getPrototypeOf: () => prototypeOf(value),
      });
      views.set(value, view);
      originals.set(view, value);
    }

    return view;
  }

  /** The changes in a clone of pino. All that it did not clone is still the same view. */
  function changesIn(clone: Fields, owner: Fields): Changes | undefined {
    const changes: Changes = new Map();

    for (const key of Object.keys(clone)) {
      const value = original(clone[key]);
      const before = read(owner, key);

      if (Object.is(value, before)) continue;
      if (!isObject(value) || !isObject(before)) {
        changes.set(key, { value });
      } else if (!(before instanceof Date || ArrayBuffer.isView(before))) {
        const nested = changesIn(value, before);

        if (nested) changes.set(key, { nested });
      }
    }
    for (const key of Object.keys(owner)) {
      // The `remove` option of pino.
      if (!Object.hasOwn(clone, key) && isShown(owner, key)) changes.set(key, "removed");
    }

    return changes.size > 0 ? changes : undefined;
  }

  censor(viewOf(source));

  if (!isObject(result)) return undefined;

  return {
    writes,
    given,
    hasReadGetter,
    isViewed: (value: object) => views.has(value),
    changes: original(result) === source ? undefined : changesIn(result, source),
  };
}

export type Censored = {
  /** What `toJSON` must read: the source itself, or a copy with changed properties. */
  target: Fields;
  /** Whether a path goes, or can go, through an inherited getter. Pino cannot do this on a clone of an instance with private fields. */
  hasReadGetter: boolean;
  /** The censored copies of objects that cannot change, such as frozen ones. */
  copies: ReadonlyMap<object, object>;
};

const noCopies: ReadonlyMap<object, object> = new Map();

/**
 * Censors what `toJSON` reads. Only pino knows the paths of the caller. The own properties change in a copy, as pino
 * does it. What a getter gives changes in its place until the end of the line, see `HiddenValues`.
 * Gives nothing if pino censored the whole value. Throws if a value cannot be censored.
 */
export function censorSource(source: Fields, censor: Stringify, hidden: HiddenValues): Censored | undefined {
  const names = namesOf(censor);
  let hasReadText = false;

  /** Whether pino can change something under this name. It changes own properties, and what an object holds. */
  const canChange = (name: PropertyKey) => {
    if (!(name in source)) return false;
    if (Object.hasOwn(source, name)) return true;

    const value = source[name];

    hasReadText ||= value !== undefined && typeof value !== "function";

    return isObject(value);
  };

  // Often no path names a property of the source. Then only the result has something to censor.
  const isNamed = names
    ? [...names].some(canChange)
    : hasGetters(source) || Object.getOwnPropertyNames(source).some((name) => name !== "toJSON");

  if (!isNamed) return { target: source, hasReadGetter: hasReadText, copies: noCopies };

  const record = recordCensoring(source, censor, names);

  if (!record) return undefined;

  const { writes, given, isViewed, changes, hasReadGetter } = record;

  if (writes.size === 0 && !changes) return { target: source, hasReadGetter, copies: noCopies };

  const copies = new Map<object, Fields>();
  const replaced = new Set<object>();

  /** Changes an object in its place, or gives a changed copy. */
  function write(object: Fields, values: Map<PropertyKey, unknown> | undefined): Fields {
    let result = object;

    for (const [key, value] of values ?? []) {
      if (result === object && !hidden.set(object, key, value)) result = cloneInstance(object);
      if (result !== object) setOwn(result, key, value);
    }

    return result;
  }

  for (const [owner, values] of writes) {
    const result = write(owner as Fields, values);

    if (result !== owner) copies.set(owner, result);
  }

  function isTouched(value: Fields, done = new Set<object>()): boolean {
    if (writes.has(value)) return true;
    if (done.has(value)) return false;
    done.add(value);

    return Object.values(value).some((child) => isObject(child) && isViewed(child) && isTouched(child, done));
  }

  /** Censors `next` like `first`: a getter gave the two one after the other. */
  function repeat(first: Fields, next: Fields, done = new Set<object>()): Fields {
    if (first === next || done.has(first)) return next;
    done.add(first);
    replaced.add(first);

    const nested = new Map(writes.get(first));

    for (const key of Object.keys(first)) {
      const child = first[key];
      const nextChild = next[key];

      if (!isObject(child) || !isObject(nextChild) || !isViewed(child) || nested.has(key)) continue;

      const result = repeat(child, nextChild, done);

      if (result !== nextChild) nested.set(key, result);
    }

    return write(next, nested);
  }

  /** Makes sure that the getters of `target` give censored objects. It is `owner` or its copy. */
  function keepGiven(owner: Fields, target: Fields): Fields {
    let result = target;

    for (const [name, first] of given.get(owner) ?? []) {
      const next = readGiven(result, owner, name, first);

      if (next === first || (next && !isTouched(first))) continue;

      const censored = next ? repeat(first, next) : copies.get(first) ?? first;

      if (result !== owner) setOwn(result, name, censored);
      else result = write(owner, new Map([[name, censored]]));
    }

    return result;
  }

  function apply(owner: Fields, ownerChanges: Changes | undefined): Fields {
    if (!ownerChanges) return keepGiven(owner, copies.get(owner) ?? owner);

    const result = cloneInstance(copies.get(owner) ?? owner);

    replaced.add(owner);
    for (const [key, change] of ownerChanges) {
      if (change === "removed") delete result[key];
      else setOwn(result, key, "nested" in change ? apply(owner[key] as Fields, change.nested) : change.value);
    }

    return keepGiven(owner, result);
  }

  for (const owner of given.keys()) {
    if (owner === source) continue;

    const result = keepGiven(owner as Fields, copies.get(owner) ?? owner as Fields);

    if (result !== owner) copies.set(owner, result);
  }

  let target = apply(source, changes);

  for (const [owner, copy] of copies) {
    const next = replaceObject(target, owner, copy);

    if (next === target && !replaced.has(owner) && owner !== source) throw new Error(UNSERIALIZABLE);
    target = next;
  }
  for (const [name, first] of given.get(source) ?? []) {
    if (copies.has(first) && target[name] === first) throw new Error(UNSERIALIZABLE);
  }

  return { target, hasReadGetter, copies };
}

/**
 * Reads a getter again on `copy`, which can be a changed copy of `owner`. Gives `first` if the getter still gives it,
 * another object if the getter makes a new one each time, and nothing if only `owner` has what the getter needs.
 */
export function readGiven(copy: Fields, owner: Fields, name: PropertyKey, first: object): Fields | undefined {
  let next: unknown;

  try {
    next = copy[name];
  } catch {
    // A private field.
  }
  if (isObject(next)) return next;
  if (copy === owner || owner[name] !== first) throw new Error(UNSERIALIZABLE);

  return undefined;
}
