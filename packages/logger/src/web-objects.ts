import type { Fields } from "./copy.js";

import { isObject } from "./copy.js";

const COLLECTIONS = new Set(["[object Headers]", "[object URLSearchParams]", "[object FormData]", "[object Map]"]);
const MESSAGES = new Set(["[object Request]", "[object Response]"]);

/** It reads the tag and not the class, because a framework can bring a class of its own. */
function tagOf(source: object): string {
  return Object.prototype.toString.call(source);
}

/** Whether the object is an unchanged one of the runtime, such as a `URL`, or `Headers` on Bun. */
export function isBuiltIn(source: object): boolean {
  const type = (globalThis as Record<string, unknown>)[tagOf(source).slice(8, -1)];

  return typeof type === "function" && type.prototype === Object.getPrototypeOf(source) && Reflect.ownKeys(source).length === 0;
}

/**
 * Whether a console prints more of the object than its properties. JSON writes `{}` for it, and a key or a path finds
 * nothing to censor in it.
 */
export function isWebObject(source: Fields): boolean {
  const tag = tagOf(source);

  return COLLECTIONS.has(tag) ? typeof source[Symbol.iterator] === "function" : MESSAGES.has(tag) && isObject(source.headers);
}

/** The entries as properties. A name that comes more than once has a list of its values. */
function entriesOf(source: Iterable<[string, unknown]>): Fields {
  const entries = [...source];
  const result = Object.fromEntries(entries) as Fields;

  if (Object.keys(result).length === entries.length) return result;

  const lists = new Map<string, unknown[]>();

  for (const [key, value] of entries) {
    const list = lists.get(key);

    if (list) list.push(value);
    else lists.set(key, [value]);
  }
  for (const [key, list] of lists) if (list.length > 1) result[key] = list;

  return result;
}

/** What a console prints of a web object, as plain properties. `maskHeaders` gets those of a request or a response. */
export function contentOf(source: Fields, maskHeaders: (headers: Fields) => Fields): Fields | undefined {
  if (!isWebObject(source)) return undefined;

  const tag = tagOf(source);

  if (COLLECTIONS.has(tag)) return entriesOf(source as unknown as Iterable<[string, unknown]>);

  const { method, status, url } = source;
  const headers = source.headers as Fields;

  return {
    ...(tag === "[object Request]" ? { method } : { status }),
    url,
    headers: maskHeaders(contentOf(headers, maskHeaders) ?? headers),
  };
}
