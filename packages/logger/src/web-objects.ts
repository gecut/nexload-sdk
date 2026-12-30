import type { Fields } from "./copy.js";

import { isObject, isPlain, MAX_KEYS, TRUNCATED } from "./copy.js";

const COLLECTIONS = new Set(["[object Headers]", "[object URLSearchParams]", "[object FormData]", "[object Map]"]);
const MESSAGES = new Set(["[object Request]", "[object Response]"]);
const INSPECT = [Symbol.for("nodejs.util.inspect.custom"), Symbol.for("edge-runtime.inspect.custom")];

/** It reads the tag and not the class, because a framework can bring a class of its own. */
function tagOf(source: object): string {
  return Object.prototype.toString.call(source);
}

/** Whether the object is an unchanged one of the runtime, such as a `URL`, or `Headers` on Bun. */
export function isBuiltIn(source: object): boolean {
  const type = (globalThis as Record<string, unknown>)[tagOf(source).slice(8, -1)];

  return typeof type === "function" && type.prototype === Object.getPrototypeOf(source) && Reflect.ownKeys(source).length === 0;
}

function isCollection(source: Fields): boolean {
  return COLLECTIONS.has(tagOf(source)) && typeof source[Symbol.iterator] === "function";
}

export function isHeaders(source: object): boolean {
  return tagOf(source) === "[object Headers]";
}

function isMessage(source: Fields): boolean {
  return MESSAGES.has(tagOf(source)) && isObject(source.headers);
}

/**
 * Whether a console can fail on a clone that pino makes of the object, or show less of it. The clone has only the own
 * properties, and an object of the runtime keeps its state in another place.
 */
export function isUnclonable(source: Fields): boolean {
  if (isCollection(source) || isMessage(source)) return true;
  if (Array.isArray(source) || isPlain(source) || source instanceof Date) return false;

  const tag = tagOf(source);

  if (tag !== "[object Object]" && tag !== "[object Error]") return true;

  return Object.keys(source).length === 0 && INSPECT.some((symbol) => typeof source[symbol] === "function");
}

/** Whether a console would print one of these names of the object. It does not read the entries, which can be many. */
export function holdsName(source: Fields, names: readonly string[]): boolean {
  if (isMessage(source)) return holdsName(source.headers as Fields, names);
  if (!isCollection(source)) return names.some((name) => Object.hasOwn(source, name));
  if (typeof source.has !== "function") return true;

  const { has } = source as { has: (name: string) => boolean };

  return names.some((name) => has.call(source, name));
}

/** The entries as properties. A name that comes more than once has a list of its values. */
function entriesOf(source: Iterable<[unknown, unknown]>): Fields {
  const entries = new Map<string, unknown[]>();
  let left = MAX_KEYS;

  for (const [key, value] of source) {
    if (--left < 0) {
      entries.set("...", [TRUNCATED]);
      break;
    }

    const name = String(key);
    const values = entries.get(name);

    if (values) values.push(value);
    else entries.set(name, [value]);
  }

  return Object.fromEntries(Array.from(entries, ([name, values]) => [name, values.length > 1 ? values : values[0]]));
}

function itemsOf(source: Iterable<unknown>): unknown[] {
  const items: unknown[] = [];

  for (const item of source) {
    if (items.length === MAX_KEYS) return [...items, TRUNCATED];
    items.push(item);
  }

  return items;
}

/**
 * What a console prints of an object of the runtime, as plain values. `maskHeaders` gets each set of headers. Of an
 * object that it does not know, it gives the own properties, which is what JSON writes.
 */
export function contentOf(source: Fields, maskHeaders: (headers: Fields) => Fields): Fields {
  if (isCollection(source)) {
    const entries = entriesOf(source as unknown as Iterable<[unknown, unknown]>);

    return isHeaders(source) ? maskHeaders(entries) : entries;
  }

  if (isMessage(source)) {
    const { method, status, url } = source;
    const headers = source.headers as Fields;

    return {
      ...(tagOf(source) === "[object Request]" ? { method } : { status }),
      url,
      headers: maskHeaders(isCollection(headers) ? contentOf(headers, maskHeaders) : headers),
    };
  }

  // Bytes hold nothing that a path can censor in a useful way, and they can be many.
  if (ArrayBuffer.isView(source)) return {};
  if (tagOf(source) === "[object Set]" && typeof source[Symbol.iterator] === "function") {
    return itemsOf(source as unknown as Iterable<unknown>) as unknown as Fields;
  }

  return Object.fromEntries(Object.entries(source));
}
