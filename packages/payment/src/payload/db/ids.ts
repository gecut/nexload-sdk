import type { PayloadRequest } from "payload";

/** The type of the ids of `collection`: its own id field when it has one, else the default of the database. */
function idTypeOf(req: PayloadRequest, collection: string): "number" | "text" {
  return req.payload.collections[collection]?.customIDType ?? req.payload.db.defaultIDType;
}

/**
 * `id` as `collection` stores it. Relationship values must have that type, and the ids of operations and of the public
 * types are strings. On numeric ids a text that is not a number in its plain form stays as it is, so that Payload
 * refuses it and names the field, instead of storing the id of another row.
 */
export function storedIdOf(req: PayloadRequest, collection: string, id: string | number): string | number {
  if (idTypeOf(req, collection) === "text") return String(id);

  const value = Number(id);

  return Number.isFinite(value) && String(value) === id ? value : id;
}

/** Whether `id`, as `storedIdOf` returned it, can be the id of a row of `collection`. */
export function isStoredId(req: PayloadRequest, collection: string, id: string | number): boolean {
  return idTypeOf(req, collection) === "text" || Number.isSafeInteger(id);
}
