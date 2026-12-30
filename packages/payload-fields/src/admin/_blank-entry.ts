const BLANK = /^[\s\p{Cf}]*$/u;

/** Nothing to see: an input that somebody clears can keep the invisible mark in front of its text. */
export const isBlankEntry = (text: string): boolean => BLANK.test(text);
