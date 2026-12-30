export function stripInvisible(input: string | number | null | undefined): string {
  return (typeof input === "string" || typeof input === "number" ? String(input) : "").replace(
    /(?:\u061c|\u200b|\u200d|\u200e|\u200f|[\u202a-\u202e]|[\u2066-\u2069]|\ufeff)/gu,
    "",
  );
}
