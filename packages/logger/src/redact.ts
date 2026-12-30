import type { LoggerPaths, Stringify } from "./custom-paths.js";

import { isBrowser } from "./context.node.js";
import { cloneInstance, copyReadable, copyTree, isObject, replaceObject, setOwn, UNSERIALIZABLE } from "./copy.js";
import {
  canEnter, canName, censorIn, censorSource, convertAlong, findSymbol, hasGetters, namesOf, pathsOf, readGiven,
} from "./custom-paths.js";
import { createHiddenValues } from "./hidden.js";
import { serializeError } from "./serialize-error.js";
import { contentOf, holdsName, isBuiltIn, isHeaders, isUnclonable } from "./web-objects.js";

const KEYS = ["password", "token", "secret", "apiKey", "authorization", "cookie", "otp", "phone", "mobile", "merchant"];
const HEADER_KEYS = ["authorization", "cookie"];
// JSON writes no headers of a web object. So those that a console shows need no default path to be censored.
const WEB_HEADER_KEYS = [...HEADER_KEYS, "set-cookie"];
// `body` is a sensitive key at the top level and in `req`, but not in other values.
const KEYS_AND_BODY = [...KEYS, "body"];
const WEB_KEYS = [...KEYS_AND_BODY, "set-cookie"];
const NO_KEYS: string[] = [];

export const DEFAULT_REDACT_PATHS: readonly string[] = [
  ...KEYS.flatMap((key) => [key, `*.${key}`]),
  "req.headers.authorization", "req.headers.cookie", "headers.authorization", "headers.cookie", "body", "req.body",
];

type Fields = Record<string, unknown>;
type Serializers = Record<string, unknown>;
type ToJSON = (this: unknown, key: string) => unknown;

/** The parts of a pino instance that the redactor reads. `child` and `setBindings` are public. */
type PinoInstance = {
  child(bindings: Fields, options?: { serializers?: Serializers; redact?: unknown }): PinoInstance;
  setBindings(bindings: Fields): void;
  [SERIALIZERS]?: Serializers;
  [FORMATTERS]?: { log?: (record: Fields) => Fields };
};

export type Redactor = {
  /** Censors the fields of a line. Returns the same object when nothing changes, and never changes its input. */
  fields(record: Fields): Fields;
  /**
   * Censors a value that pino writes into the message, for `%j`. `%s` and `%d` keep their result.
   * `isMessage` tells that the value is the whole message: pino then writes it like a field.
   */
  argument(value: unknown, isMessage: boolean): unknown;
  /** The `onChild` option of pino: censors the bindings of the child. */
  onChild(child: object): void;
  /**
   * Runs a call that writes a line of this pino instance. It puts the redaction behind the serializers and the log
   * formatter that a caller gave to the instance, and the redactor censors the paths of the instance meanwhile.
   */
  run(logger: object, call: () => void): void;
};

// Pino shares these two symbols between all of its versions.
export const SERIALIZERS = Symbol.for("pino.serializers");
export const FORMATTERS = Symbol.for("pino.formatters");

function hasOwnKey(source: object, keys: readonly string[]): boolean {
  for (const key of keys) {
    if (Object.hasOwn(source, key)) return true;
  }

  return false;
}

/** Pino keeps the bindings of a logger as text. */
function findBindingsSymbol(logger: object): symbol | undefined {
  return findSymbol(logger, "pino.chindings");
}

function bindingsText(logger: object, symbol = findBindingsSymbol(logger)): string {
  const text = symbol && (logger as Record<symbol, unknown>)[symbol];

  return typeof text === "string" ? text : "";
}

/** Numbers that JavaScript cannot hold go through `JSON.parse` and `JSON.stringify` as marked strings. */
const NUMBER_MARK = String.raw`\u0000number:`;
const MARKED_NUMBER = /"\\u0000number:(-?\d[\d.eE+-]*)"/g;

function markNumbers(json: string): string {
  return json.replaceAll(/"(?:[^"\\]|\\.)*"|-?\d[\d.eE+-]*/g, (token) =>
    token.startsWith("\"") || String(Number(token)) === token ? token : `"${NUMBER_MARK}${token}"`);
}

/** Pino assigns the properties of its clone, which fails on a getter with the same name. */
function isCloneable(source: Fields): boolean {
  const prototype = Object.getPrototypeOf(source) as object;

  return Object.keys(source).every((key) => !(key in prototype));
}

/** Whether JSON or a console shows something else than the properties of the value. */
function isConvertible(source: Fields): boolean {
  // Pino clones a list to a plain one, without the class.
  if (Array.isArray(source)) return false;

  return typeof source.toJSON === "function" || (isBrowser && isUnclonable(source));
}

/** `%s` and `%d` of a format string read the original value, only `%j` reads the censored one. */
function textOf(original: unknown) {
  return {
    [Symbol.toPrimitive]: (hint: string) => hint === "number" ? Number(original) : String(original),
  };
}

/**
 * Censors the default keys at the top level and one level below. Pino could do this from `DEFAULT_REDACT_PATHS`,
 * but its wildcard paths clone every value of every line, which is slow and breaks a `URL` or a `Buffer`.
 * Pino censors the caller's own paths, after the redactor. `censorPaths` does the same for a record that is not
 * part of a line, and is there only if the caller set some paths.
 */
export function createRedactor(options: {
  censor: string; defaults: boolean; censorPaths?: Stringify;
}): Redactor {
  const { censor } = options;
  const keysOf = (keys: string[]) => options.defaults ? keys : NO_KEYS;
  const topKeys = new Set(keysOf(KEYS_AND_BODY));

  /** The objects behind getters are censored in their place while a line is written. */
  const hidden = createHiddenValues();
  /** Frozen objects, each with its censored copy, for the value that is converted now. */
  let frozen: [original: object, copy: object][] | undefined;

  /**
   * Censors own keys, so that `toJSON` and getters read the censored values. It works on a copy that keeps the
   * prototype, and gives the source itself when nothing changes. `maskChild` gets the objects under the names in
   * `children`.
   * An object behind a getter `isShared`: the instance can also reach it in a way that a copy does not cover. So it
   * is changed in its place until the end of the line. A copy is only for one that cannot change.
   */
  function maskInstance(
    source: Fields,
    keys: readonly string[],
    isShared: boolean,
    children: Iterable<string> = NO_KEYS,
    maskChild: (name: string, child: Fields, isShared: boolean) => Fields = (_name, child) => child,
  ): Fields {
    const given: { name: string; child: Fields; masked: Fields }[] = [];
    let result = source;

    const set = (name: string, value: unknown, isInPlace = isShared) => {
      if (result === source) {
        if (isInPlace && hidden.set(source, name, value)) return;
        result = cloneInstance(source);
      }
      setOwn(result, name, value);
    };

    for (const name of children) {
      const child = source[name];

      if (!isObject(child) || Array.isArray(child)) continue;

      const isOwn = Object.hasOwn(source, name);
      const before = hidden.count();
      const masked = maskChild(name, child, isShared || !isOwn);

      if (!isOwn && (masked !== child || hidden.count() > before)) given.push({ name, child, masked });
      else if (masked !== child) set(name, masked);
    }

    for (const key of keys) {
      const property = Object.getOwnPropertyDescriptor(source, key);

      if (property && !("value" in property && property.value === undefined)) set(key, censor);
    }

    // The getters must give the censored objects, also on a copy.
    for (const { name, child, masked } of given) {
      const next = readGiven(result, source, name, child);

      if (next === child && masked !== child) {
        // It is frozen: only a copy of the objects that hold it can give the censored one.
        (frozen ??= []).push([child, masked]);
        result = replaceObject(result, child, masked);
        if (result[name] !== masked) throw new Error(UNSERIALIZABLE);
      } else if (next !== child) {
        set(name, next ? maskChild(name, next, true) : masked, true);
      }
    }

    return result;
  }

  /** A plain copy with censored keys, or the source itself when it has none of them. */
  function mask(source: Fields, keys: readonly string[]): Fields {
    if (!hasOwnKey(source, keys)) return source;

    const copy = { ...source };

    for (const key of keys) {
      if (Object.hasOwn(copy, key) && copy[key] !== undefined) copy[key] = censor;
    }

    return copy;
  }

  const isRequest = (key: string) => options.defaults && key === "req";

  /** What the default paths reach in the value of a field. */
  function maskField(key: string, source: Fields, isShared = false): Fields {
    return isRequest(key)
      ? maskInstance(source, KEYS_AND_BODY, isShared, ["headers"],
        (_, headers, isHeadersShared) => maskInstance(headers, HEADER_KEYS, isHeadersShared))
      : maskInstance(source, keysOf(KEYS), isShared);
  }

  /** What the default paths reach in a format argument. It is like a whole record. */
  function maskArgument(source: Fields): Fields {
    if (!options.defaults) return source;

    const children = new Set(["req", "headers"]);

    // The paths also reach what the prototype shows.
    for (const name in source) children.add(name);

    return maskInstance(source, KEYS_AND_BODY, false, children, maskField);
  }

  /** The paths of the pino instance that writes a line now. A line is written without a pause. */
  let paths: LoggerPaths | undefined;

  /** Runs a call that writes a line or bindings. The hidden values come back after it. */
  function withPaths<Result>(next: LoggerPaths | undefined, call: () => Result): Result {
    const previous = paths;

    paths = next;
    try {
      return hidden.run(call);
    } finally {
      paths = previous;
    }
  }

  /** Censors the custom paths in the value of a field, or gives nothing if no path can name it. */
  function censorOf(key: string): Stringify | undefined {
    if (paths) return Object.hasOwn(paths.byKey, key) ? paths.byKey[key] : paths.others;

    const { censorPaths } = options;

    return censorPaths && canName(censorPaths, key) ? censorIn(censorPaths, key) : undefined;
  }

  /**
   * A console prints the content of a web object, such as `Headers`, and JSON does not. So a console gets the content
   * in the place of the object if a default key is in it, or if pino would clone the object for a path.
   * Gives nothing in the other cases, without a look at each entry.
   */
  function censorContent(
    source: Fields, finish: (plain: unknown) => unknown, censorPaths: Stringify | undefined,
  ): unknown {
    if (!isUnclonable(source)) return undefined;
    if (!(censorPaths && canEnter(censorPaths)) && !(options.defaults && holdsName(source, WEB_KEYS))) return undefined;

    return finish(contentOf(source, (headers) => mask(headers, keysOf(WEB_HEADER_KEYS))));
  }

  /**
   * Takes the result of `toJSON` before the keys are read, because it can show a key that the value does not have.
   * `toJSON` itself reads what the custom paths and `maskSource` censored, because it can rename or move a value.
   */
  function toPlain(
    source: Fields,
    key: string,
    maskSource: (source: Fields) => Fields,
    finish: (plain: unknown) => unknown,
    censorPaths: Stringify | undefined,
  ): unknown {
    const hasToJSON = typeof source.toJSON === "function";
    // Pino cannot censor bytes, and a copy of them is large. The `toJSON` of a copy of another built-in object fails.
    const isNative = ArrayBuffer.isView(source) || (censorPaths !== undefined && hasToJSON && isBuiltIn(source));
    const content = isBrowser && !hasToJSON ? censorContent(source, finish, censorPaths) : undefined;

    if (content !== undefined) return content;
    // A path can reach the own properties through a getter.
    if (!hasToJSON && (isNative || !hasGetters(source))) return finish(source);
    if (source instanceof Date) return new Date(source.getTime()).toJSON();

    const convertNow = (): unknown => {
      const before = hidden.count();
      let target = source;
      let hasReadGetter = false;

      if (censorPaths && !isNative) {
        const censored = censorSource(source, censorPaths, hidden);

        if (!censored) return UNSERIALIZABLE;
        ({ target, hasReadGetter } = censored);
        if (censored.copies.size > 0) frozen = [...censored.copies];
      }
      if (!isNative) target = maskSource(target);

      if (!hasToJSON) {
        const isUnchanged = target === source && hidden.count() === before;

        // A console shows more of an instance than JSON does. Only there the instance is better than its properties.
        if (isUnchanged && (!censorPaths || (isBrowser && !hasReadGetter && isCloneable(source)))) return finish(source);

        return finish(censorPaths ? copyTree({ ...target }, false, namesOf(censorPaths)) : { ...target });
      }

      let result = (target.toJSON as ToJSON).call(target, key);

      // The value can also hold a frozen object where a copy of the value cannot replace it, such as in a `Map`.
      for (const [original, copy] of frozen ?? []) {
        if (isObject(result)) result = replaceObject(result, original, copy);
      }

      // JSON does not call `toJSON` on the result again.
      if (isObject(result) && typeof result.toJSON === "function") result = { ...result, toJSON: undefined };
      // All headers have a `toJSON` on Bun. A console must not show more of them than on Node.
      if (isBrowser && isObject(result) && isHeaders(source)) result = mask(result, keysOf(WEB_HEADER_KEYS));
      if (censorPaths && !isNative) {
        result = copyTree(isObject(result) && hasGetters(result) ? { ...result } : result, false, namesOf(censorPaths));
      }

      return (isBrowser && isObject(result) ? censorContent(result, finish, censorPaths) : undefined) ?? finish(result);
    };

    const convert = (): unknown => {
      const outer = frozen;

      frozen = undefined;
      try {
        return convertNow();
      } finally {
        frozen = outer;
      }
    };

    if (hidden.isActive()) return convert();

    // Without a line around it, as in the browser, the hidden values come back now. So the result must not share them.
    return hidden.run(() => {
      const plain = convert();

      return hidden.count() > 0 ? copyTree(plain, true) : plain;
    });
  }

  function headersOf(headers: Fields, censorPaths: Stringify | undefined): unknown {
    try {
      return toPlain(
        headers,
        "headers",
        (source) => maskInstance(source, HEADER_KEYS, false),
        (plain) => isObject(plain) ? mask(plain, HEADER_KEYS) : plain,
        censorPaths,
      );
    } catch {
      return UNSERIALIZABLE;
    }
  }

  /**
   * Pino censors a copy of the values in a field, and JSON calls their `toJSON` after that. So what a custom path
   * goes into must be plain before pino gets it, at each depth.
   */
  function convertPath(source: Fields, censorPaths: Stringify | undefined): Fields {
    return censorPaths ? convertAlong(source, censorPaths, isConvertible, convertNested) : source;
  }

  function convertNested(source: Fields, key: string, censorPaths: Stringify): unknown {
    const finish = (plain: unknown) => isObject(plain) ? convertPath(plain, censorPaths) : plain;

    try {
      return typeof source.toJSON === "function"
        ? toPlain(source, key, (target) => target, finish, censorPaths)
        : censorContent(source, finish, censorPaths) ?? source;
    } catch {
      return UNSERIALIZABLE;
    }
  }

  /** Censors an object that is the value of a field. */
  function value(key: string, source: Fields, censorPaths: Stringify | undefined): unknown {
    try {
      if (source instanceof Error) return serializeError(source);
      if (Array.isArray(source)) return convertPath(source, censorPaths);

      return toPlain(source, key, (target) => maskField(key, target), (plain) => {
        if (!isObject(plain)) return plain;
        if (Array.isArray(plain)) return convertPath(plain, censorPaths);

        const masked = mask(plain, keysOf(isRequest(key) ? KEYS_AND_BODY : KEYS));

        // JSON does not write headers that are only a getter.
        if (!isRequest(key) || !Object.prototype.propertyIsEnumerable.call(masked, "headers") || !isObject(masked.headers)) {
          return convertPath(masked, censorPaths);
        }

        const headers = headersOf(masked.headers, censorPaths && censorIn(censorPaths, "headers"));

        return convertPath(headers === masked.headers ? masked : { ...masked, headers }, censorPaths);
      }, censorPaths);
    } catch {
      return UNSERIALIZABLE;
    }
  }

  /** A value with a serializer is left to it: the serializer must get the original value. */
  function redact(record: Fields, serializers: Serializers, censorPathsOf = censorOf): Fields {
    let copy: Fields | undefined;

    for (const key in record) {
      const current = record[key];
      let next: unknown;

      if (topKeys.has(key)) {
        if (current === undefined) continue;
        next = censor;
      } else if (isObject(current) && !Object.hasOwn(serializers, key)) {
        next = value(key, current, censorPathsOf(key));
      } else {
        continue;
      }

      if (next !== current && Object.hasOwn(record, key)) (copy ??= { ...record })[key] = next;
    }

    return copy ?? record;
  }

  // Pino runs its own serializer for `err`, which is `serializeError`.
  const ownSerializers: Serializers = { err: serializeError };
  const noSerializers: Serializers = {};
  const fields = (record: Fields) => redact(record, ownSerializers);

  function argument(source: unknown, isMessage: boolean): unknown {
    if (!isObject(source)) return source;

    const censorPaths = isMessage ? censorOf("msg") : paths?.argument;

    try {
      if (source instanceof Error) {
        const error = serializeError(source);

        return { ...error, ...textOf(`${String(error.type)}: ${String(error.message)}`) };
      }

      if (Array.isArray(source)) {
        const values: unknown[] = source;
        const items = values.map((item, index) => isObject(item)
          ? value(String(index), item, censorPaths && censorIn(censorPaths, String(index)))
          : item);

        return items.some((item, index) => item !== values[index]) ? items : source;
      }

      const plain = toPlain(source, "", maskArgument, (result) => {
        if (!isObject(result)) return result;
        if (Array.isArray(result)) return convertPath(result, censorPaths);

        return redact(result, noSerializers, (key) => censorPaths && censorIn(censorPaths, key));
      }, censorPaths);

      if (plain === source || Array.isArray(plain)) return plain;
      if (!isObject(plain)) return { toJSON: () => plain, ...textOf(source) };

      return { ...plain, ...textOf(source) };
    } catch {
      return UNSERIALIZABLE;
    }
  }

  const sensitiveKey = options.defaults ? new RegExp(`"(?:${KEYS_AND_BODY.join("|")})":`) : undefined;

  /** Censors the bindings that were added to the text after `before`. */
  function cleanBindings(logger: object, before: string): void {
    const symbol = findBindingsSymbol(logger);
    const text = bindingsText(logger, symbol);
    const start = text.startsWith(before) ? before.length : 0;
    const added = text.slice(start);

    if (!symbol || !sensitiveKey?.test(added)) return;

    let clean: string;

    try {
      const bindings = JSON.parse(markNumbers(`{${added.slice(1)}}`)) as Fields;
      const redacted = redact(bindings, noSerializers);

      if (redacted === bindings) return;
      clean = JSON.stringify(redacted).slice(1, -1).replaceAll(MARKED_NUMBER, "$1");
    } catch {
      clean = `"bindings":"${UNSERIALIZABLE}"`;
    }

    (logger as Record<symbol, unknown>)[symbol] = `${text.slice(0, start)},${clean}`;
  }

  /**
   * Runs `write` with the bindings. If it throws, each binding that `probe` cannot write becomes a placeholder. The
   * serializers leave the placeholder as it is, see `guard`. A binding is left out if a caller's censor fails on it too.
   */
  function writeBindings<Result>(
    bindings: Fields, write: (bindings: Fields) => Result, probe: (bindings: Fields) => unknown = write,
  ): Result {
    try {
      return write(bindings);
    } catch (error) {
      if (!isObject(bindings)) throw error;

      const canWrite = (key: string, binding: unknown) => {
        try {
          probe({ [key]: binding });

          return true;
        } catch {
          return false;
        }
      };
      const writable = copyReadable(bindings);

      for (const key of Object.keys(writable)) {
        if (canWrite(key, writable[key])) continue;
        if (canWrite(key, UNSERIALIZABLE)) writable[key] = UNSERIALIZABLE;
        else delete writable[key];
      }

      // What still throws is not a binding, for example an unknown level in the options of the child.
      return write(writable);
    }
  }

  const protectedMethods = new WeakSet<object>();

  /**
   * Censors bindings before pino writes them. Children inherit the two methods. What the logger already has is text:
   * its base fields, if a caller took `formatters.bindings` out of the options.
   */
  function protect(logger: PinoInstance): void {
    cleanBindings(logger, "");

    const { child, setBindings } = logger;

    logger.child = function protectedChild(this: PinoInstance, bindings, childOptions) {
      adopt(this);

      // The bindings are written with the paths of the child. A child without bindings shows them.
      const next = pathsOf(childOptions?.redact ? child.call(this, {}, { redact: childOptions.redact }) : this);

      return withPaths(next, () => writeBindings(bindings, (given) => {
        // The serializers of this logger, and those of the child, also run on the bindings.
        const inherited = this[SERIALIZERS] ?? ownSerializers;

        if (!childOptions?.serializers) return child.call(this, redact(given, inherited), childOptions);

        const serializers = guardAll(childOptions.serializers);

        return child.call(this, redact(given, { ...inherited, ...serializers }), { ...childOptions, serializers });
      }));
    };
    logger.setBindings = function protectedSetBindings(this: PinoInstance, bindings) {
      adopt(this);

      const before = bindingsText(this);

      withPaths(pathsOf(this), () => {
        const inherited = this[SERIALIZERS] ?? ownSerializers;

        // A probe must not change this logger.
        writeBindings(
          bindings,
          (given) => { setBindings.call(this, redact(given, inherited)); },
          (given) => child.call(this, redact(given, inherited)),
        );
      });
      cleanBindings(this, before);
    };
    protectedMethods.add(logger.child);
  }

  /**
   * Pino runs no formatter on the bindings of a child, and it calls this hook after it wrote them as text. So the
   * hook reads the text, which also holds the results of serializers. It also protects the parent, so that the
   * next bindings are censored while they are still values. The text is all there is for the first child of a
   * logger that Payload built, if that logger has not written a line yet: `run` protects it too.
   */
  function onChild(child: object): void {
    const parent = Object.getPrototypeOf(child) as PinoInstance;

    if (protectedMethods.has(parent.child)) {
      cleanBindings(child, bindingsText(parent));
    } else {
      cleanBindings(child, "");
      protect(parent);
    }
  }

  const guarded = new WeakSet<object>();
  // By the log formatter that `adopt` made: what it was made for, and the formatter of the caller.
  const adopted = new WeakMap<object, {
    serializers: Serializers; log: ((record: Fields) => Fields) | undefined;
  }>();

  function guard(key: string, serializer: (value: unknown) => unknown) {
    const guardedSerializer = (source: unknown) => {
      // It stands for a value that could not be read or written.
      if (source === UNSERIALIZABLE) return source;

      if (topKeys.has(key)) {
        try {
          return serializer(source) === undefined ? undefined : censor;
        } catch {
          // It got the censor and not the value for which it was made.
          return censor;
        }
      }

      const result = serializer(source);

      return isObject(result) ? value(key, result, censorOf(key)) : result;
    };
    guarded.add(guardedSerializer);

    return guardedSerializer;
  }

  function guardAll(serializers: Serializers): Serializers {
    const safe: Serializers = Object.assign(Object.create(null), serializers);

    for (const key of Object.keys(safe)) {
      const serializer = safe[key];

      if (typeof serializer === "function" && serializer !== serializeError && !guarded.has(serializer)) {
        safe[key] = guard(key, serializer as (value: unknown) => unknown);
      }
    }

    return safe;
  }

  function adopt(logger: PinoInstance): void {
    if (!protectedMethods.has(logger.child)) protect(logger);

    const serializers = logger[SERIALIZERS];
    const formatters = logger[FORMATTERS];

    if (!serializers || !formatters) return;

    let isOwn = formatters.log === fields;

    for (const key in serializers) isOwn &&= serializers[key] === serializeError;
    if (isOwn) return;

    const known = formatters.log && adopted.get(formatters.log);

    if (known?.serializers === serializers) return;

    const safe = guardAll(serializers);
    const format = known ? known.log : formatters.log === fields ? undefined : formatters.log;
    const log = (record: Fields) => redact(format ? format(record) : record, safe);

    adopted.set(log, { serializers: safe, log: format });
    logger[SERIALIZERS] = safe;
    logger[FORMATTERS] = { ...formatters, log };
  }

  function run(logger: object, call: () => void): void {
    adopt(logger as PinoInstance);
    withPaths(pathsOf(logger), call);
  }

  return { fields, argument, onChild, run };
}
