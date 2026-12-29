import { readFileSync } from "node:fs";

// Built files write each import as `from "x"`, `import "x"` or `import("x")`.
const relativeImport = /(?:\bfrom\s*|\bimport\s*\(?\s*)"(\.[^"]+)"/g;

/** The text of a built entry and of every file of this package that it reaches, static or dynamic. */
export function readClosure(entryUrl) {
  const texts = new Map();
  const visit = (url) => {
    if (texts.has(url.href)) return;
    const text = readFileSync(url, "utf8");
    texts.set(url.href, text);
    for (const [, specifier] of text.matchAll(relativeImport)) visit(new URL(specifier, url));
  };

  visit(new URL(entryUrl));

  return [...texts.values()].join("\n");
}
