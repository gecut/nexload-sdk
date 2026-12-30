import type { Fields as AnyFields } from "./copy.js";
import type { LoggerPaths, Stringify } from "./custom-paths.js";

import { cloneInstance, isObject, replaceObject, setOwn } from "./copy.js";
import { findSymbol, hasGetters, pathsOf, readCensored, UNSERIALIZABLE } from "./custom-paths.js";
import { serializeError } from "./serialize-error.js";

const KEYS = ["password", "token", "secret", "apiKey", "authorization", "cookie", "otp", "phone", "mobile", "merchant"];
const HEADER_KEYS = ["authorization", "cookie"];
// `body` is a sensitive key at the top level and in `req`, but not in other values.
const KEYS_AND_BODY = [...KEYS, "body"];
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
const SERIALIZERS = Symbol.for("pino.serializers");
const FORMATTERS = Symbol.for("pino.formatters");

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

/**
 * A copy that keeps the prototype, so that `toJSON` and getters read the censored values. It is the source itself
 * when there is nothing to censor. `maskChild` gets the objects under the names in `children`.
 */
function maskInstance(
  source: Fields,
  censor: string,
  keys: readonly string[],
  children: Iterable<string> = NO_KEYS,
  maskChild: (name: string, child: Fields) => Fields = (_name, child) => child,
): Fields {
  let result = source;

  const set = (name: string, value: unknown) => {
    if (result === source) result = cloneInstance(source);
    setOwn(result, name, value);
  };

  for (const name of children) {
    const child = result[name];

    if (!isObject(child) || Array.isArray(child)) continue;

    const masked = maskChild(name, child);

    if (masked === child) continue;
    if (!Object.hasOwn(source, name)) {
      // A getter gives an object that the source keeps under another name. It must also give the masked one, so that
      // a custom path through it still reaches that name.
      result = replaceObject(result, child, masked);
      if (result[name] === masked) continue;
    }
    set(name, masked);
  }
  for (const key of keys) {
    const property = Object.getOwnPropertyDescriptor(source, key);

    if (property && !("value" in property && property.value === undefined)) set(key, censor);
  }

  return result;
}

/** What JSON writes for an object without `toJSON`. */
function ownProperties(this: unknown): Fields {
  return { ...this as Fields };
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
  censor: string; defaults: boolean; censorPaths?: (record: Fields) => void;
}): Redactor {
  const { censor } = options;
  const keysOf = (keys: string[]) => options.defaults ? keys : NO_KEYS;
  const topKeys = new Set(keysOf(KEYS_AND_BODY));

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
  function maskField(key: string, source: Fields): Fields {
    return isRequest(key)
      ? maskInstance(source, censor, KEYS_AND_BODY, ["headers"], (_, headers) => maskInstance(headers, censor, HEADER_KEYS))
      : maskInstance(source, censor, keysOf(KEYS));
  }

  /** What the default paths reach in a format argument. It is like a whole record. */
  function maskArgument(source: Fields): Fields {
    if (!options.defaults) return source;

    const children = new Set(["req", "headers"]);

    // The paths also reach what the prototype shows.
    for (const name in source) children.add(name);

    return maskInstance(source, censor, KEYS_AND_BODY, children, maskField);
  }

  /** The paths of the pino instance that writes a line now. A line is written without a pause. */
  let paths: LoggerPaths | undefined;

  function withPaths<Result>(next: LoggerPaths | undefined, call: () => Result): Result {
    const previous = paths;

    paths = next;
    try {
      return call();
    } finally {
      paths = previous;
    }
  }

  /** Censors the custom paths in the value of a field, or gives nothing if no path can name it. */
  function censorOf(key: string): Stringify | undefined {
    if (paths) return Object.hasOwn(paths.byKey, key) ? paths.byKey[key] : paths.others;

    const { censorPaths } = options;

    return censorPaths && ((value) => { censorPaths({ [key]: value }); });
  }

  /** The same for a value one level deeper. */
  function censorIn(censorParent: Stringify | undefined, key: string): Stringify | undefined {
    return censorParent && ((value) => censorParent({ [key]: value }));
  }

  /**
   * Takes the result of `toJSON` before the keys are read, because it can show a key that the value does not have.
   * `toJSON` itself reads a copy that `maskSource` and the custom paths censored, because it can rename or move a value.
   */
  function toPlain(
    source: Fields,
    key: string,
    maskSource: (source: Fields) => Fields,
    finish: (plain: unknown) => unknown,
    censorPaths: Stringify | undefined,
  ): unknown {
    const { toJSON } = source as { toJSON?: unknown };
    const isBytes = ArrayBuffer.isView(source);
    let write: ToJSON = ownProperties;

    if (typeof toJSON === "function") write = toJSON as ToJSON;
    // A path can reach the own properties through a getter.
    else if (isBytes || !hasGetters(source)) return finish(source);

    if (source instanceof Date) return new Date(source.getTime()).toJSON();

    const read = (target: AnyFields) => {
      const result = write.call(target, key);

      // JSON does not call `toJSON` on the result again.
      return finish(isObject(result) && typeof result.toJSON === "function" ? { ...result, toJSON: undefined } : result);
    };

    // Pino cannot censor bytes, and a copy of them is large.
    if (isBytes) return read(source as Fields);

    const target = maskSource(source);

    return censorPaths ? readCensored(target, censorPaths, read) : read(target);
  }

  function headersOf(headers: Fields, censorPaths: Stringify | undefined): unknown {
    try {
      return toPlain(
        headers,
        "headers",
        (source) => maskInstance(source, censor, HEADER_KEYS),
        (plain) => isObject(plain) ? mask(plain, HEADER_KEYS) : plain,
        censorPaths,
      );
    } catch {
      return UNSERIALIZABLE;
    }
  }

  /** Censors an object that is the value of a field. */
  function value(key: string, source: Fields, censorPaths: Stringify | undefined): unknown {
    try {
      if (source instanceof Error) return serializeError(source);
      if (Array.isArray(source)) return source;

      return toPlain(source, key, (target) => maskField(key, target), (plain) => {
        if (!isObject(plain) || Array.isArray(plain)) return plain;

        const masked = mask(plain, keysOf(isRequest(key) ? KEYS_AND_BODY : KEYS));

        // JSON does not write headers that are only a getter.
        if (!isRequest(key) || !Object.keys(masked).includes("headers") || !isObject(masked.headers)) return masked;

        const headers = headersOf(masked.headers, censorIn(censorPaths, "headers"));

        return headers === masked.headers ? masked : { ...masked, headers };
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
        const censorAt = (index: number): Stringify | undefined => censorPaths && ((view) => {
          const list: unknown[] = [];

          list[index] = view;

          return censorPaths(list);
        });
        const items = values.map((item, index) => isObject(item) ? value(String(index), item, censorAt(index)) : item);

        return items.some((item, index) => item !== values[index]) ? items : source;
      }

      const plain = toPlain(source, "", maskArgument, (result) =>
        isObject(result) && !Array.isArray(result)
          ? redact(result, noSerializers, (key) => censorIn(censorPaths, key))
          : result, censorPaths);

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

      return withPaths(next, () => {
        // The serializers of this logger, and those of the child, also run on the bindings.
        const inherited = this[SERIALIZERS] ?? ownSerializers;

        if (!childOptions?.serializers) return child.call(this, redact(bindings, inherited), childOptions);

        const serializers = guardAll(childOptions.serializers);

        return child.call(this, redact(bindings, { ...inherited, ...serializers }), { ...childOptions, serializers });
      });
    };
    logger.setBindings = function protectedSetBindings(this: PinoInstance, bindings) {
      adopt(this);

      const before = bindingsText(this);

      withPaths(pathsOf(this), () => {
        setBindings.call(this, redact(bindings, this[SERIALIZERS] ?? ownSerializers));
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
      const result = serializer(source);

      if (topKeys.has(key)) return result === undefined ? result : censor;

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
