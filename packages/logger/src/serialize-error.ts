import { isProduction } from "./environment.js";

const MAX_MESSAGE_LENGTH = 500;
const MAX_TYPE_LENGTH = 100;
const MAX_DEPTH = 2;
const MAX_ERRORS = 3;
const UNSERIALIZABLE = "[unserializable error]";

// Short constant codes: names such as `ECONNREFUSED`, and the five characters of an SQLSTATE such as `23505`.
const SAFE_CODE = /^(?:[A-Z][A-Z0-9_]{1,99}|[0-9A-Z]{5})$/;

// A failed query of Drizzle: `Failed query: <sql>\nparams: <values>`. The values are user data.
const QUERY_MARK = "Failed query:";
const PARAMS_MARK = "\nparams:";

/** The line break before a frame of a stack. */
export const FRAME_MARK = "\n    at ";

/** Reads one property. A getter that throws must not hide the other fields. */
function read(source: object, key: string): unknown {
  try {
    return (source as Record<string, unknown>)[key];
  } catch {
    return undefined;
  }
}

function toText(value: unknown): string {
  if (typeof value === "string") return value;

  try {
    return String(value);
  } catch {
    return UNSERIALIZABLE;
  }
}

function safeMessage(text: string): string {
  const query = text.indexOf(QUERY_MARK);
  const params = query === -1 ? -1 : text.indexOf(PARAMS_MARK, query);

  return text.slice(0, params === -1 ? MAX_MESSAGE_LENGTH : Math.min(params, MAX_MESSAGE_LENGTH));
}

function safeStack(stack: string, rawMessage: unknown, message: string): string {
  // The exact message goes first: a parameter can hold text that looks like a stack frame.
  const text = typeof rawMessage === "string" && rawMessage !== message
    ? stack.replace(rawMessage, () => message)
    : stack;
  const query = text.indexOf(QUERY_MARK);
  let params = query === -1 ? -1 : text.indexOf(PARAMS_MARK, query);
  let result = "";
  let position = 0;

  // What is left comes from a message that changed later, or from another error in the same stack. The end of the
  // values is not known here: if one of them holds a line like a frame, the rest of the values stays from there on.
  while (params !== -1) {
    result += text.slice(position, params);
    position = text.indexOf(FRAME_MARK, params);
    if (position === -1) return result;
    params = text.indexOf(PARAMS_MARK, position);
  }

  return result + text.slice(position);
}

/** An error, or an object that was one before it crossed a realm or a serializer. */
function isErrorLike(value: unknown): value is object {
  return typeof value === "object" && value !== null &&
    (value instanceof Error || typeof read(value, "message") === "string");
}

function firstErrors(error: AggregateError): unknown[] | undefined {
  try {
    return Array.isArray(error.errors) ? error.errors.slice(0, MAX_ERRORS) : undefined;
  } catch {
    return undefined;
  }
}

function describe(error: unknown): string {
  return safeMessage(toText(isErrorLike(error) ? read(error, "message") ?? "" : error));
}

function serialize(error: unknown, depth: number): Record<string, unknown> {
  const message = describe(error);

  if (!isErrorLike(error)) return { type: typeof error, message };

  const isError = error instanceof Error;
  const name = read(error, "name");
  const code = read(error, "code");
  const result: Record<string, unknown> = {
    type: typeof name === "string" ? name.slice(0, MAX_TYPE_LENGTH) : isError ? "Error" : "object",
    message,
  };

  if (typeof code === "string" && SAFE_CODE.test(code)) result.code = code;

  if (isError && !isProduction()) {
    const stack = read(error, "stack");

    if (typeof stack === "string" && stack) result.stack = safeStack(stack, read(error, "message"), message);
  }

  if (depth >= MAX_DEPTH) return result;

  const cause = read(error, "cause");

  if (cause !== undefined) result.cause = serializeError(cause, depth + 1);

  const errors = error instanceof AggregateError ? firstErrors(error) : undefined;

  if (errors) result.errors = errors.map((entry) => serializeError(entry, depth + 1));

  return result;
}

/**
 * Turns whatever was thrown into a bounded record. It never throws, and it copies only the type, the message,
 * a safe code, the causes and the errors of an `AggregateError`, because other properties can hold user data.
 */
export function serializeError(error: unknown, depth = 0): Record<string, unknown> {
  try {
    return serialize(error, depth);
  } catch {
    return { type: "Error", message: UNSERIALIZABLE };
  }
}

/** The message of `serializeError(error)`, without the work for the other fields. */
export function errorMessage(error: unknown): string {
  try {
    return describe(error);
  } catch {
    return UNSERIALIZABLE;
  }
}
