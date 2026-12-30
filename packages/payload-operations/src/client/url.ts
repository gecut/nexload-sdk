export function assertAndNormalizeBaseURL (baseURL: string): string {
  if (typeof baseURL !== "string" || baseURL.trim().length === 0) {
    throw new TypeError("Payload baseURL must be a non-empty string.");
  }

  if (baseURL.includes("?") || baseURL.includes("#")) {
    throw new TypeError("Payload baseURL must not include a query or hash.");
  }

  // `fetch` refuses such a URL on each call, and its error quotes the whole URL, also the password in it.
  if (!isUrlWithoutCredentials(baseURL)) {
    throw new TypeError("Payload baseURL must be a valid URL without a username and password.");
  }

  return baseURL.replace(
    /\/+$/g, ""
  );
}

/** A path counts as valid, because a browser resolves it against its page. */
function isUrlWithoutCredentials (value: string): boolean {
  try {
    const url = new URL(
      value, "http://base.invalid"
    );

    return url.username === "" && url.password === "";
  } catch {
    return false;
  }
}

export function joinOperationURL (
  baseURL: string,
  operationPath: string
): string {
  return `${baseURL}${operationPath}`;
}
