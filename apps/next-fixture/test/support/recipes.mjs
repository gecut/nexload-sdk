import { readFileSync } from "node:fs";

const root = new URL("../../../../", import.meta.url);

/** The parts of a README in order: each line of text, and each code block as a whole with its language. */
function readParts(readme) {
  return [...readme.matchAll(/^```(\w*)[^\n]*\n([\s\S]*?)^```$|^.+$/gmu)].map(([line, language, code]) => ({ code, language, line }));
}

/**
 * The first `ts` or `tsx` block of a README for one file. A block that starts with the comment `// <file>` wins, and the
 * comment is left out. Next comes the block after a heading with the path in backticks, then after any line with it.
 */
export function readRecipe(readmePath, file) {
  const parts = readParts(readFileSync(new URL(readmePath, root), "utf8"));
  const isRecipe = ({ language }) => /^tsx?$/u.test(language);
  const comment = `// ${file}\n`;
  const own = parts.find((part) => isRecipe(part) && part.code.startsWith(comment));

  if (own) return own.code.slice(comment.length);

  const names = ({ code, line }) => code === undefined && line.includes(`\`${file}\``);
  const heading = parts.findIndex((part) => names(part) && part.line.startsWith("#"));
  const place = heading === -1 ? parts.findIndex(names) : heading;
  const next = place === -1 ? undefined : parts.slice(place).find(isRecipe);

  if (!next) throw new Error(`${readmePath} has no block for ${file}`);

  return next.code;
}
