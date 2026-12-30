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

/** Pino keeps the bindings of a logger as text under a symbol. Each copy of pino has its own symbol for it. */
const bindingsSymbols: symbol[] = [];

function findBindingsSymbol(logger: object): symbol | undefined {
  const known = bindingsSymbols.find((symbol) => symbol in logger);

  if (known) return known;

  for (let owner: object | null = logger; owner; owner = Object.getPrototypeOf(owner) as object | null) {
    const symbol = Object.getOwnPropertySymbols(owner).find(({ description }) => description === "pino.chindings");

    if (symbol) {
      bindingsSymbols.push(symbol);

      return symbol;
    }
  }

  return undefined;
}

function bindingsText(logger: object, symbol = findBindingsSymbol(logger)): string {
  const text = symbol && (logger as Record<symbol, unknown>)[symbol];

  return typeof text === "string" ? text : "";
}

/** The first two segments of the caller's paths: they name the own properties that pino will censor. */
function readPaths(paths: readonly string[]) {
  const first: string[] = [];
  const second = new Map<string, string[]>();

  for (const path of paths) {
    const [parent, child] = [...path.matchAll(/[^.[\]]+|\[([^[\]]*)\]/g)]
      .map(([text, inBrackets]) => (inBrackets ?? text).replace(/^(["'`])(.*)\1$/, "$2"));

    if (parent === undefined) continue;
    first.push(parent);
    if (child !== undefined) second.set(parent, [...second.get(parent) ?? [], child]);
  }

  return { first, second };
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
 * `paths` are the caller's own paths. Pino censors those, after the redactor.
 */
export function createRedactor(options: { censor: string; defaults: boolean; paths?: readonly string[] }): Redactor {
  const { censor } = options;
  const keysOf = (keys: string[]) => options.defaults ? keys : NO_KEYS;
  const topKeys = new Set(keysOf(KEYS_AND_BODY));
  const custom = readPaths(options.paths ?? []);

  /** A plain copy with censored keys, or the source itself when it has none of them. */
  function mask(source: Fields, keys: readonly string[]): Fields {
    if (!hasOwnKey(source, keys)) return source;

    const copy = { ...source };

    for (const key of keys) {
      if (Object.hasOwn(copy, key) && copy[key] !== undefined) copy[key] = censor;
    }

    return copy;
  }

  /** A copy that keeps the prototype, so that `toJSON` and getters read the censored values. */
  function maskInstance(source: Fields, keys: readonly string[]): Fields {
    const properties: PropertyDescriptorMap = Object.getOwnPropertyDescriptors(source);

    for (const key of keys) {
      const property = Object.hasOwn(properties, key) ? properties[key] : undefined;

      if (property && !("value" in property && property.value === undefined)) {
        properties[key] = { value: censor, enumerable: property.enumerable, writable: true, configurable: true };
      }
    }

    return Object.create(Object.getPrototypeOf(source) as object | null, properties) as Fields;
  }

  function willPinoCensor(source: Fields, names: readonly string[]): boolean {
    return names.some((name) => name === "*" ? Object.keys(source).length > 0 : Object.hasOwn(source, name));
  }

  /**
   * Takes the result of `toJSON` before the keys are read, because it can show a key that the value does not have.
   * `customNames` are the properties of this value that pino censors. For those `toJSON` has to wait for pino.
   */
  function toPlain(
    source: Fields,
    key: string,
    keys: readonly string[],
    customNames: readonly string[],
    finish: (plain: unknown) => unknown,
  ): unknown {
    const { toJSON } = source as { toJSON?: unknown };

    if (typeof toJSON !== "function") return finish(source);

    const read = (target: unknown) => {
      const result = (toJSON as ToJSON).call(target, key);

      // JSON does not call `toJSON` on the result again.
      return finish(isObject(result) && typeof result.toJSON === "function" ? { ...result, toJSON: undefined } : result);
    };
    const target = hasOwnKey(source, keys) ? maskInstance(source, keys) : source;

    if (!willPinoCensor(source, customNames)) return read(target);

    const waiting = target === source ? maskInstance(source, NO_KEYS) : target;

    return Object.defineProperty(waiting, "toJSON", {
      value(this: unknown) { return read(this); },
      enumerable: true, writable: true, configurable: true,
    });
  }

  function headersOf(headers: Fields): unknown {
    try {
      return toPlain(headers, "headers", HEADER_KEYS, NO_KEYS, (plain) => isObject(plain) ? mask(plain, HEADER_KEYS) : plain);
    } catch {
      return UNSERIALIZABLE;
    }
  }

  /** Censors an object that is the value of a field. */
  function value(key: string, source: Fields): unknown {
    try {
      if (source instanceof Error) return serializeError(source);
      if (Array.isArray(source)) return source;

      const isRequest = key === "req" && options.defaults;
      const keys = keysOf(isRequest ? KEYS_AND_BODY : KEYS);
      const customNames = custom.second.size === 0
        ? NO_KEYS
        : [...custom.second.get(key) ?? [], ...custom.second.get("*") ?? []];

      return toPlain(source, key, keys, customNames, (plain) => {
        if (!isObject(plain) || Array.isArray(plain)) return plain;

        const masked = mask(plain, keys);

        if (!isRequest || !Object.hasOwn(masked, "headers") || !isObject(masked.headers)) return masked;

        const headers = headersOf(masked.headers);

        return headers === masked.headers ? masked : { ...masked, headers };
      });
    } catch {
      return UNSERIALIZABLE;
    }
  }

  /** A value with a serializer is left to it: the serializer must get the original value. */
  function redact(record: Fields, serializers: Serializers): Fields {
    let copy: Fields | undefined;

    for (const key in record) {
      const current = record[key];
      let next: unknown;

      if (topKeys.has(key)) {
        if (current === undefined) continue;
        next = censor;
      } else if (isObject(current) && !Object.hasOwn(serializers, key)) {
        next = value(key, current);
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

  function argument(source: unknown): unknown {
    if (!isObject(source)) return source;

    try {
      if (source instanceof Error) {
        const error = serializeError(source);

        return { ...error, ...textOf(`${String(error.type)}: ${String(error.message)}`) };
      }

      if (Array.isArray(source)) {
        const items = source.map((item: unknown) => isObject(item) ? value("", item) : item);

        return items.some((item, index) => item !== source[index]) ? items : source;
      }

      const plain = toPlain(source, "", keysOf(KEYS_AND_BODY), custom.first, (result) =>
        isObject(result) && !Array.isArray(result) ? redact(result, noSerializers) : result);

      if (plain === source || Array.isArray(plain)) return plain;
      if (!isObject(plain)) return { toJSON: () => plain, ...textOf(source) };

      // A value whose `toJSON` waits for pino needs its prototype.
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
      const bindings = JSON.parse(`{${added.slice(1)}}`) as Fields;
      const redacted = redact(bindings, noSerializers);

      if (redacted === bindings) return;
      clean = JSON.stringify(redacted).slice(1, -1);
    } catch {
      clean = `"bindings":"${UNSERIALIZABLE}"`;
    }

    (logger as Record<symbol, unknown>)[symbol] = `${text.slice(0, start)},${clean}`;
  }

  const protectedMethods = new WeakSet<object>();

  /** Censors bindings before pino writes them. Children inherit the two methods. */
  function protect(logger: PinoInstance): void {
    const { child, setBindings } = logger;

    logger.child = function protectedChild(this: PinoInstance, bindings, childOptions) {
      const serializers = childOptions?.serializers
        ? { ...this[SERIALIZERS], ...childOptions.serializers }
        : this[SERIALIZERS] ?? ownSerializers;

      return child.call(this, redact(bindings, serializers), childOptions);
    };
    logger.setBindings = function protectedSetBindings(this: PinoInstance, bindings) {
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
   * logger that Payload built.
   */
  function onChild(child: object): void {
    const parent = Object.getPrototypeOf(child) as PinoInstance;

    if (!protectedMethods.has(parent.child)) protect(parent);
    cleanBindings(child, bindingsText(parent));
  }

  const guarded = new WeakSet<object>();
  // By the log formatter that `adopt` made: the serializers it belongs to, and the formatter of the caller.
  const adopted = new WeakMap<object, { serializers: Serializers; log: ((record: Fields) => Fields) | undefined }>();

  function guard(key: string, serializer: (value: unknown) => unknown) {
    const guardedSerializer = (source: unknown) => {
      const result = serializer(source);

      if (topKeys.has(key)) return result === undefined ? result : censor;

      return isObject(result) ? value(key, result) : result;
    };
    guarded.add(guardedSerializer);

    return guardedSerializer;
  }

  function adopt(logger: PinoInstance): void {
    const serializers = logger[SERIALIZERS];
    const formatters = logger[FORMATTERS];

    if (!serializers || !formatters) return;

    let isOwn = formatters.log === fields;

    for (const key in serializers) isOwn &&= serializers[key] === serializeError;
    if (isOwn) return;

    const known = formatters.log && adopted.get(formatters.log);

    if (known && known.serializers === serializers) return;

    const safe: Serializers = Object.assign(Object.create(null), serializers);

    for (const key of Object.keys(safe)) {
      const serializer = safe[key];

      if (typeof serializer === "function" && serializer !== serializeError && !guarded.has(serializer)) {
        safe[key] = guard(key, serializer as (value: unknown) => unknown);
      }
    }

    const format = known ? known.log : formatters.log === fields ? undefined : formatters.log;
    const log = (record: Fields) => redact(format ? format(record) : record, safe);

    adopted.set(log, { serializers: safe, log: format });
    logger[SERIALIZERS] = safe;
    logger[FORMATTERS] = { ...formatters, log };
  }

  return { fields, argument, onChild, adopt: adopt as (logger: object) => void };
}
