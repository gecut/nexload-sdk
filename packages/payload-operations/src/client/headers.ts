export function createOperationInit (
  baseInit: RequestInit | undefined,
  callOptions: Omit<RequestInit, "body" | "method"> | undefined,
  body: RequestInit["body"]
): RequestInit {
  const headers = createHeaders(baseInit?.headers);

  createHeaders(callOptions?.headers).forEach((
    value, key
  ) => {
    headers.set(
      key, value
    );
  });

  headers.set(
    "Content-Type", "application/json"
  );
  headers.delete("Content-Length");

  return {
    ...baseInit,
    ...callOptions,
    body,
    headers,
    method: "POST",
  };
}

/** `new Headers(init)`, but its error does not quote a value, which can be a token. */
export function createHeaders (init: RequestInit["headers"]): Headers {
  const headers = attempt(() => new Headers(init));

  if (headers === undefined) {
    throw new TypeError(describeInvalidHeaders(init));
  }

  return headers;
}

/** The result, or `undefined` for an error. The caller throws one without the text of the first. */
function attempt<T> (run: () => T): T | undefined {
  try {
    return run();
  } catch {
    return undefined;
  }
}

function describeInvalidHeaders (init: RequestInit["headers"]): string {
  for (const [name, value] of listEntries(init)) {
    if (attempt(() => new Headers([[name, ""]])) === undefined) {
      return "A request header has a name that is not valid.";
    }

    if (attempt(() => new Headers([[name, value]])) === undefined) {
      return `The value of the request header "${name}" is not valid.`;
    }
  }

  return "The request headers are not valid.";
}

/** The pairs of `init`, or none when it is neither a list of pairs nor a plain object. */
function listEntries (init: unknown): readonly [string, string][] {
  if (typeof init !== "object" || init === null) {
    return [];
  }

  const entries: unknown[] = Array.isArray(init) ? init : Object.entries(init);

  return entries.filter((entry): entry is [string, string] => Array.isArray(entry) && entry.length === 2);
}
