import type { Fields } from "./copy.js";

import { cloneInstance, copyGraph, isObject, isPlain, isSame, setOwn } from "./copy.js";

export const UNSERIALIZABLE = "[unable to serialize]";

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
  }

  return paths;
}

type Getters = { name: PropertyKey; get: () => unknown; enumerable: boolean }[];

const knownGetters = new WeakMap<object, Getters>();

/** The getters that an instance inherits. */
function gettersOf(prototype: object | null): Getters {
  if (!prototype || prototype === Object.prototype) return [];

  let getters = knownGetters.get(prototype);

  if (!getters) {
    const own: Getters = [];

    for (const name of Reflect.ownKeys(prototype)) {
      const property = Object.getOwnPropertyDescriptor(prototype, name);

      if (property?.get) own.push({ name, get: property.get, enumerable: property.enumerable === true });
    }

    const inherited = gettersOf(Object.getPrototypeOf(prototype) as object | null);

    getters = [...own, ...inherited.filter(({ name }) => !Object.hasOwn(prototype, name))];
    knownGetters.set(prototype, getters);
  }

  return getters;
}

export function hasGetters(source: object): boolean {
  return gettersOf(Object.getPrototypeOf(source) as object | null).length > 0;
}

/** Objects without properties that a path can censor, such as a `URL`, a `Map` or a `Buffer`. */
function isOpaque(value: unknown): value is object {
  return isObject(value) && (ArrayBuffer.isView(value) || (!Array.isArray(value) && Object.keys(value).length === 0));
}

/** Objects that a copy can replace. An opaque object needs its original. */
function isWritable(value: object): boolean {
  return Array.isArray(value) || (!isOpaque(value) && Object.prototype.toString.call(value) === "[object Object]");
}

/**
 * Stands for `source` while pino censors it. Pino works on a clone with the same prototype, and it ends with a call
 * of `toJSON`, which gives the clone to `onClone`.
 * Pino clones only what its paths name, so a path through a getter would write into the objects of the caller.
 * Here such a getter first gives the clone its own copies.
 */
function createView(source: Fields, onClone: (clone: Fields) => void): Fields {
  const prototype = Object.getPrototypeOf(source) as object | null;
  const shared = Object.create(prototype) as Fields;
  const view = Object.create(shared) as Fields;
  const copies = new Map<object, unknown>();
  let isIsolated = false;

  for (const { name, get, enumerable } of gettersOf(prototype)) {
    Object.defineProperty(shared, name, {
      configurable: true,
      enumerable,
      get(this: Fields) {
        if (!isIsolated) {
          isIsolated = true;
          for (const key of Reflect.ownKeys(source)) {
            if (key === "toJSON" || !(key in this)) continue;

            const original = isOpaque(source[key]) && isObject(this[key]) ? source[key] : this[key];

            setOwn(this, key, copyGraph(original, isWritable, copies));
          }
        }

        let value: unknown;

        try {
          value = get.call(this);
        } catch {
          // The getter needs the original, for a private field.
          value = copyGraph(get.call(source), isWritable, copies);
        }
        // A getter can give a new object each time. Pino and `toJSON` must see the same one.
        if (isObject(value)) setOwn(this, name, value);

        return value;
      },
    });
  }

  for (const key of Reflect.ownKeys(source)) {
    // Pino does not clone symbols.
    const owner = typeof key === "symbol" ? shared : view;

    // Pino assigns the properties of its clone, which fails on a getter or a read-only property of the prototype.
    if (key in shared) Object.defineProperty(shared, key, { value: undefined, writable: true, configurable: true });
    // The clone of an opaque object is broken, and pino would call its getters.
    const value = isOpaque(source[key]) ? {} : source[key];

    Object.defineProperty(owner, key, { value, enumerable: true, writable: true, configurable: true });
  }
  delete view.toJSON;
  Object.defineProperty(shared, "toJSON", {
    configurable: true,
    value(this: Fields) {
      onClone(this);
    },
  });

  return view;
}

/** The source with the properties that pino changed in the clone, or the source itself. */
function applyChanges(source: Fields, clone: Fields): Fields {
  let result = source;

  const change = () => result === source ? (result = cloneInstance(source)) : result;

  for (const key of Reflect.ownKeys(clone)) {
    if (isObject(clone[key]) && isOpaque(source[key])) continue;
    if (!isSame(clone[key], source[key])) setOwn(change(), key, clone[key]);
  }
  for (const key of Object.getOwnPropertyNames(source)) {
    // The `remove` option of pino.
    if (key !== "toJSON" && !Object.hasOwn(clone, key)) delete change()[key];
  }

  return result;
}

/**
 * Runs `read`, which calls `toJSON`, on the source as the paths of the caller censor it: only pino knows them.
 * The result is plain, so pino can then censor the paths in it like in any other value, and a console can print it.
 */
export function readCensored(source: Fields, censor: Stringify, read: (source: Fields) => unknown): unknown {
  // What remains if pino censored the whole value, or if the value cannot be read.
  let result: unknown = UNSERIALIZABLE;

  if (Object.getOwnPropertyNames(source).some((name) => name !== "toJSON")) {
    censor(createView(source, (clone) => {
      result = read(applyChanges(source, clone));
    }));
  } else {
    // Without own properties, such as in a `URL`, only the result has something to censor.
    result = read(source);
  }

  // Pino does not clone all that it changes: not behind a getter, and not if an exact path and a wildcard meet.
  // An instance with `toJSON` can need its private fields, so it stays.
  return copyGraph(
    isObject(result) && hasGetters(result) ? { ...result } : result,
    (value) => isPlain(value) || (isWritable(value) && typeof (value as Fields).toJSON !== "function"),
  );
}
