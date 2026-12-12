const ALPHABET = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_";
const LOOKUP = new Map<string, number>([...ALPHABET].map((char, index) => [char, index]));

export function toBase64Url(bytes: Uint8Array): string {
  let out = "";
  let acc = 0;
  let bits = 0;

  for (const byte of bytes) {
    acc = (acc << 8) | byte;
    bits += 8;

    while (bits >= 6) {
      bits -= 6;
      out += ALPHABET.charAt((acc >> bits) & 63);
    }

    acc &= (1 << bits) - 1;
  }

  if (bits > 0) out += ALPHABET.charAt((acc << (6 - bits)) & 63);

  return out;
}

/** Strict decoder: throws on characters outside the alphabet, an impossible length or non-zero padding bits. */
export function fromBase64Url(text: string): Uint8Array {
  if (text.length % 4 === 1) throw new Error("invalid base64url length");

  const out = new Uint8Array(Math.floor((text.length * 3) / 4));
  let acc = 0;
  let bits = 0;
  let pos = 0;

  for (const char of text) {
    const value = LOOKUP.get(char);

    if (value === undefined) throw new Error("invalid base64url character");

    acc = (acc << 6) | value;
    bits += 6;

    if (bits >= 8) {
      bits -= 8;
      out[pos++] = (acc >> bits) & 255;
      acc &= (1 << bits) - 1;
    }
  }

  if (acc !== 0) throw new Error("non-canonical base64url");

  return out;
}
