/** The text of the element with this id, without the tags in it. */
export function readElement(html, id) {
  const [, tag, rest] = new RegExp(`<(\\w+)[^>]*\\bid="${id}"[^>]*>([\\s\\S]*)`, "u").exec(html) ?? [];

  return rest?.slice(0, rest.indexOf(`</${tag}>`)).replaceAll(/<[^>]*>/gu, "");
}

/** The parsed JSON-LD blocks of a page. */
export function readJsonLd(html) {
  return [...html.matchAll(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/gu)].map(([, text]) => JSON.parse(text));
}
