import { serializeError } from "./serialize-error.js";

const KEYS = ["password", "token", "secret", "apiKey", "authorization", "cookie", "otp", "phone", "mobile", "merchant"];
const HEADER_KEYS = ["authorization", "cookie"];
// `body` is a sensitive key at the top level and in `req`, but not in other values.
const KEYS_AND_BODY = [...KEYS, "body"];
const NO_KEYS: string[] = [];
const UNSERIALIZABLE = "[unable to serialize]";

export const DEFAULT_REDACT_PATHS: readonly string[] = [
  ...KEYS.flatMap((key) => [key, `*.${key}`]),
  "req.headers.authorization", "req.headers.cookie", "headers.authorization", "headers.cookie", "body", "req.body",
];

type Fields = Record<string, unknown>;
type Serializers = Record<string, unknown>;
type ToJSON = (this: unknown, key: string) => unknown;

/** The parts of a pino instance that the redactor reads. `child` and `setBindings` are public. */
type PinoInstance = {
  child(bindings: Fields, options?: { serializers?: Serializers }): PinoInstance;
  setBindings(bindings: Fields): void;
  [SERIALIZERS]?: Serializers;
  [FORMATTERS]?: { log?: (record: Fields) => Fields };
};

export type Redactor = {
  /** Censors the fields of a line. Returns the same object when nothing changes, and never changes its input. */
  fields(record: Fields): Fields;
  /** Censors a value that pino writes into the message, for `%j`. `%s` and `%d` keep their result. */
  argument(value: unknown): unknown;
  /** The `onChild` option of pino: censors the bindings of the child. */
  onChild(child: object): void;
  /** Puts the redaction behind the serializers and the log formatter that a caller gave to this pino instance. */
  adopt(logger: object): void;
};

// Pino shares these two symbols between all of its versions.
const SERIALIZERS = Symbol.for("pino.serializers");
const FORMATTERS = Symbol.for("pino.formatters");

function isObject(value: unknown): value is Fields {
  return typeof value === "object" && value !== null;
}

function hasOwnKey(source: object, keys: readonly string[]): boolean {
  for (const key of keys) {
    if (Object.hasOwn(source, key)) return true;
  }

  return false;
}

/** Each copy of pino has its own symbols for the internals of a logger. The copies of a process are few. */
const pinoSymbols = new Map<string, symbol[]>();

function findSymbol(logger: object, description: string): symbol | undefined {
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

const pathsInForce = new WeakMap<object, boolean>();

/**
 * Whether pino censors paths for this logger. The options of a child, or options that a caller extended, can have
 * paths that the redactor does not know. Pino keeps a function for each first segment, and always one for messages.
 */
function hasPaths(logger: object): boolean {
  const symbol = findSymbol(logger, "pino.stringifiers");
  const stringifiers = symbol && (logger as Record<symbol, unknown>)[symbol];

  if (!isObject(stringifiers)) return true;

  let result = pathsInForce.get(stringifiers);

  if (result === undefined) {
    result = Object.keys(stringifiers).length > 0 || Object.getOwnPropertySymbols(stringifiers).length > 1;
    pathsInForce.set(stringifiers, result);
  }

  return result;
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
  let properties: PropertyDescriptorMap | undefined;

  const set = (name: string, value: unknown) => {
    properties ??= Object.getOwnPropertyDescriptors(source) as PropertyDescriptorMap;
    const enumerable = Object.hasOwn(properties, name) && properties[name]?.enumerable;
    properties[name] = { value, enumerable: enumerable === true, writable: true, configurable: true };
  };

  for (const name of children) {
    const child = source[name];

    if (!isObject(child) || Array.isArray(child)) continue;

    const masked = maskChild(name, child);

    if (masked !== child) set(name, masked);
  }
  for (const key of keys) {
    const property = Object.getOwnPropertyDescriptor(source, key);

    if (property && !("value" in property && property.value === undefined)) set(key, censor);
  }

  return properties ? Object.create(Object.getPrototypeOf(source) as object | null, properties) as Fields : source;
}

/**
 * Stands for `source`, whose `toJSON` returned `result`, until pino writes the line. Pino censors the paths of the
 * caller on a clone of each value, and only pino knows these paths: a child logger can have its own.
 * So this object shows pino the properties of the source and those of the result, which it censors both.
 * Then `toJSON` compares the clone with what pino got: `read` runs again only if pino changed the source.
 */
function createView(source: Fields, result: unknown, names: readonly string[], read: (source: Fields) => unknown): Fields {
  const prototype = Object.getPrototypeOf(source) as object | null;
  const added = isObject(result) ? Object.keys(result).filter((name) => !Object.hasOwn(source, name)) : [];
  const values: Fields = {};

  for (const name of names) values[name] = source[name];
  for (const name of added) values[name] = (result as Fields)[name];
  delete values.toJSON;

  function toJSON(this: Fields): unknown {
    if (this === view) return result;

    const changed = Object.keys(values).filter((name) => !Object.is(this[name], values[name]));

    if (changed.length === 0) return result;

    // Nothing in the source reads these, not even through a getter.
    if (changed.every((name) => added.includes(name) && !(name in source))) {
      return Object.assign(Array.isArray(result) ? [...result as unknown[]] : { ...result as Fields },
        Object.fromEntries(changed.map((name) => [name, this[name]])));
    }

    const properties: PropertyDescriptorMap = Object.getOwnPropertyDescriptors(source);

    for (const name of changed) {
      if (name in source) properties[name] = { value: this[name], enumerable: true, writable: true, configurable: true };
    }

    try {
      return read(Object.create(prototype, properties) as Fields);
    } catch {
      return UNSERIALIZABLE;
    }
  }

  const methods = Object.create(prototype) as Fields;

  // Pino assigns the properties of its clone. A getter or a read-only property of the prototype would throw there.
  for (const name in values) {
    if (prototype && name in prototype) Object.defineProperty(methods, name, { writable: true, configurable: true });
  }
  Object.defineProperty(methods, "toJSON", { value: toJSON });

  const view = Object.create(methods, Object.getOwnPropertyDescriptors(values)) as Fields;

  return view;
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
 * Pino censors the caller's own paths, after the redactor.
 * `hasCustomPaths` tells that there are some, so that values with `toJSON` wait for pino.
 */
export function createRedactor(options: { censor: string; defaults: boolean; hasCustomPaths: boolean }): Redactor {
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
    return options.defaults
      ? maskInstance(source, censor, KEYS_AND_BODY, new Set([...Object.keys(source), "req", "headers"]), maskField)
      : source;
  }

  /**
   * Takes the result of `toJSON` before the keys are read, because it can show a key that the value does not have.
   * `toJSON` itself reads a copy that `maskSource` censored, because it can rename or move a value.
   * `isFinal` tells that pino has no paths to censor after this.
   */
  function toPlain(
    source: Fields,
    key: string,
    maskSource: (source: Fields) => Fields,
    finish: (plain: unknown) => unknown,
    isFinal: boolean,
  ): unknown {
    const { toJSON } = source as { toJSON?: unknown };

    if (typeof toJSON !== "function") return finish(source);
    if (source instanceof Date) return new Date(source.getTime()).toJSON();

    const read = (target: Fields) => {
      const result = (toJSON as ToJSON).call(target, key);

      // JSON does not call `toJSON` on the result again.
      return finish(isObject(result) && typeof result.toJSON === "function" ? { ...result, toJSON: undefined } : result);
    };

    // Pino cannot censor bytes, and a copy of them is large.
    if (ArrayBuffer.isView(source)) return read(source as Fields);

    const target = maskSource(source);
    const result = read(target);
    const names = isFinal ? NO_KEYS : Object.keys(target);

    // Without own properties, such as in a `URL`, pino has only the result to censor.
    return names.length === 0 ? result : createView(target, result, names, read);
  }

  function headersOf(headers: Fields, isFinal: boolean): unknown {
    try {
      return toPlain(
        headers,
        "headers",
        (source) => maskInstance(source, censor, HEADER_KEYS),
        (plain) => isObject(plain) ? mask(plain, HEADER_KEYS) : plain,
        isFinal,
      );
    } catch {
      return UNSERIALIZABLE;
    }
  }

  /** Censors an object that is the value of a field. */
  function value(key: string, source: Fields, isFinal = false): unknown {
    try {
      if (source instanceof Error) return serializeError(source);
      if (Array.isArray(source)) return source;

      return toPlain(source, key, (target) => maskField(key, target), (plain) => {
        if (!isObject(plain) || Array.isArray(plain)) return plain;

        const masked = mask(plain, keysOf(isRequest(key) ? KEYS_AND_BODY : KEYS));

        if (!isRequest(key) || !Object.hasOwn(masked, "headers") || !isObject(masked.headers)) return masked;

        const headers = headersOf(masked.headers, isFinal);

        return headers === masked.headers ? masked : { ...masked, headers };
      }, isFinal);
    } catch {
      return UNSERIALIZABLE;
    }
  }

  /** A value with a serializer is left to it: the serializer must get the original value. */
  function redact(record: Fields, serializers: Serializers, isFinal = false): Fields {
    let copy: Fields | undefined;

    for (const key in record) {
      const current = record[key];
      let next: unknown;

      if (topKeys.has(key)) {
        if (current === undefined) continue;
        next = censor;
      } else if (isObject(current) && !Object.hasOwn(serializers, key)) {
        next = value(key, current, isFinal);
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
  const fields = (record: Fields) => redact(record, ownSerializers, !options.hasCustomPaths);

  function argument(source: unknown): unknown {
    if (!isObject(source)) return source;

    try {
      if (source instanceof Error) {
        const error = serializeError(source);

        return { ...error, ...textOf(`${String(error.type)}: ${String(error.message)}`) };
      }

      if (Array.isArray(source)) {
        const items = source.map((item: unknown, index) => isObject(item) ? value(String(index), item) : item);

        return items.some((item, index) => item !== source[index]) ? items : source;
      }

      const plain = toPlain(source, "", maskArgument, (result) =>
        isObject(result) && !Array.isArray(result) ? redact(result, noSerializers) : result, false);

      if (plain === source || Array.isArray(plain)) return plain;
      if (!isObject(plain)) return { toJSON: () => plain, ...textOf(source) };

      // The `toJSON` of a view is on its prototype.
      return typeof plain.toJSON === "function"
        ? Object.assign(plain, textOf(source))
        : { ...plain, ...textOf(source) };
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
      // The serializers of this logger, and those of the child, also run on the bindings.
      adopt(this);

      const inherited = this[SERIALIZERS] ?? ownSerializers;

      if (!childOptions?.serializers) return child.call(this, redact(bindings, inherited), childOptions);

      const serializers = guardAll(childOptions.serializers);

      return child.call(this, redact(bindings, { ...inherited, ...serializers }), { ...childOptions, serializers });
    };
    logger.setBindings = function protectedSetBindings(this: PinoInstance, bindings) {
      adopt(this);

      const before = bindingsText(this);

      setBindings.call(this, redact(bindings, this[SERIALIZERS] ?? ownSerializers));
      cleanBindings(this, before);
    };
    protectedMethods.add(logger.child);
  }

  /**
   * Pino runs no formatter on the bindings of a child, and it calls this hook after it wrote them as text. So the
   * hook reads the text, which also holds the results of serializers. It also protects the parent, so that the
   * next bindings are censored while they are still values. The text is all there is for the first child of a
   * logger that Payload built, if that logger has not written a line yet: `adopt` protects it too.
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
    serializers: Serializers; log: ((record: Fields) => Fields) | undefined; isFinal: boolean;
  }>();

  function guard(key: string, serializer: (value: unknown) => unknown) {
    const guardedSerializer = (source: unknown) => {
      const result = serializer(source);

      if (topKeys.has(key)) return result === undefined ? result : censor;

      return isObject(result) ? value(key, result) : result;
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

    const isFinal = !hasPaths(logger);
    let isOwn = formatters.log === fields && (isFinal || options.hasCustomPaths);

    for (const key in serializers) isOwn &&= serializers[key] === serializeError;
    if (isOwn) return;

    const known = formatters.log && adopted.get(formatters.log);

    if (known && known.serializers === serializers && (isFinal || !known.isFinal)) return;

    const safe = guardAll(serializers);
    const format = known ? known.log : formatters.log === fields ? undefined : formatters.log;
    const log = (record: Fields) => redact(format ? format(record) : record, safe, isFinal);

    adopted.set(log, { serializers: safe, log: format, isFinal });
    logger[SERIALIZERS] = safe;
    logger[FORMATTERS] = { ...formatters, log };
  }

  return { fields, argument, onChild, adopt: adopt as (logger: object) => void };
}
