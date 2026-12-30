import type { Field } from "payload";

import { normalizeNumberText, parseNumber } from "@nexload-sdk/persian/digits";

import { UNREADABLE_ENTRY } from "./unreadable-entry.js";

export type BlockMap = Map<string, { fields: Field[] }>;

/** What a field list does with the value of one of its names. */
type Reading = "amount" | "other" | { fields: Field[] } | { blocks: Array<{ slug: string, fields: Field[] }> };

/** The field lists that can describe an object. There is more than one when its block type is not known. */
interface Shape {
  readings: Map<string, Reading[]>
  /** Filled on the first use of a name. */
  values: Map<string, ValueShape>
}

/** `rows` gives the shape of an object in a group, an array or a list of blocks. */
type ValueShape = "amount" | "other" | { rows: (blockType: unknown) => Shape };

function isPlainObject (value: unknown): value is Record<string, unknown> {
  if (!value || typeof value !== "object") return false;
  const proto = Object.getPrototypeOf(value);

  return proto === Object.prototype || proto === null;
}

/** Reads the text of an amount. `null` also for a number whose fraction would be lost by rounding. */
export function readAmountText (text: string): number | null {
  const value = parseNumber(text);

  return Number.isInteger(value) && /\.\d*[1-9]/.test(normalizeNumberText(text) ?? "") ? null : value;
}

/**
 * After this hook Payload runs `parseFloat` on the text of a number field, which would store the first digits of a text
 * that is no number. The refusal word holds no digit, so the money field then refuses the save by its name. A fraction
 * stays a number, so that validation can refuse it.
 */
function normalizeMoneyValue (text: string): number | string | null {
  const trimmed = text.trim();

  return trimmed ? readAmountText(trimmed) ?? UNREADABLE_ENTRY : null;
}

/** Collects the names that these fields give to the data of their container. */
function collectReadings (fields: Field[], blocks: BlockMap, readings: Map<string, Reading[]>): void {
  const add = (name: string, reading: Reading) => {
    const known = readings.get(name);

    if (known) known.push(reading);
    else readings.set(name, [reading]);
  };

  for (const field of fields) {
    if (field.type === "tabs") {
      for (const tab of field.tabs) {
        if ("name" in tab && tab.name) add(tab.name, { fields: tab.fields, });
        else collectReadings(tab.fields, blocks, readings);
      }
    } else if (field.type === "row" || field.type === "collapsible" || (field.type === "group" && !("name" in field && field.name))) {
      // Without a name the fields of a container lie next to it.
      collectReadings(field.fields, blocks, readings);
    } else if (field.type === "ui" || !("name" in field) || !field.name) {
      // Holds no data.
    } else if (field.type === "group" || field.type === "array") {
      add(field.name, { fields: field.fields, });
    } else if (field.type === "blocks") {
      const references = (field.blockReferences ?? []).flatMap((reference) => {
        if (typeof reference !== "string") return [reference];
        const block = blocks.get(reference);

        return block ? [{ slug: reference, fields: block.fields, }] : [];
      });

      add(field.name, { blocks: [...(field.blocks ?? []), ...references], });
    } else {
      const isMoney = field.type === "number" && (field.custom as { nexload?: { money?: unknown } } | undefined)?.nexload?.money;

      add(field.name, isMoney ? "amount" : "other");
    }
  }
}

/**
 * Payload takes the type of a block row that has none from the stored row, which is not known here. Such a row is read
 * by all blocks that it can be, together and once: this runs before access control, so the work must follow the size of
 * the data, also when blocks hold each other.
 */
function createShapes (blocks: BlockMap): (lists: Iterable<Field[]>) => Shape {
  const ids = new Map<Field[], number>();
  const shapes = new Map<string, Shape>();

  return (lists) => {
    const unique = [...new Set(lists)];

    for (const list of unique) if (!ids.has(list)) ids.set(list, ids.size);
    const key = unique.map((list) => ids.get(list) ?? 0).sort((a, b) => a - b).join();
    let shape = shapes.get(key);

    if (!shape) {
      shape = { readings: new Map(), values: new Map(), };
      for (const list of unique) collectReadings(list, blocks, shape.readings);
      shapes.set(key, shape);
    }

    return shape;
  };
}

/** A value is read only when every field list that has its name reads it in the same way. */
function createValueShape (readings: Reading[], shapeOf: (lists: Iterable<Field[]>) => Shape): ValueShape {
  if (readings.every((reading) => reading === "amount")) return "amount";
  const lists: Field[][] = [];
  const untyped: Field[][] = [];
  const typed = new Map<unknown, Field[][]>();

  for (const reading of readings) {
    if (typeof reading === "string") return "other";
    if ("fields" in reading) {
      lists.push(reading.fields);
      continue;
    }
    const slugs = new Set<string>();

    for (const { slug, fields, } of reading.blocks) {
      // Payload takes the first block of a slug.
      if (slugs.has(slug)) continue;
      slugs.add(slug);
      untyped.push(fields);
      typed.set(slug, [...(typed.get(slug) ?? []), fields]);
    }
  }
  const known = new Map<unknown, Shape>();

  return {
    rows: (blockType) => {
      const type = blockType || undefined;
      const candidates = type === undefined ? untyped : typed.get(type);
      // All unknown types share one entry, because the client chooses them.
      const key = candidates ? type : null;
      let shape = known.get(key);

      if (!shape) {
        shape = shapeOf([...lists, ...(candidates ?? [])]);
        known.set(key, shape);
      }

      return shape;
    },
  };
}

/**
 * Copy-on-write normalization: never mutates `data`; returns the same reference
 * when nothing changed, otherwise shallow copies only the containers along changed paths.
 */
export function normalizeMoneyFields (fields: Field[], data: unknown, blocks: BlockMap): unknown {
  const shapeOf = createShapes(blocks);

  const readObject = (shape: Shape, data: Record<string, unknown>): Record<string, unknown> => {
    let out = data;

    for (const key of Object.keys(data)) {
      const readings = shape.readings.get(key);

      if (!readings) continue;
      let valueShape = shape.values.get(key);

      if (!valueShape) {
        valueShape = createValueShape(readings, shapeOf);
        shape.values.set(key, valueShape);
      }
      if (valueShape === "other") continue;
      const value = data[key];
      const next = valueShape === "amount"
        ? typeof value === "string" ? normalizeMoneyValue(value) : value
        : readRows(valueShape.rows, value);

      if (next !== value) {
        if (out === data) out = { ...data, };
        out[key] = next;
      }
    }

    return out;
  };
  const readRows = (rows: (blockType: unknown) => Shape, value: unknown): unknown => {
    if (Array.isArray(value)) {
      let out: unknown[] = value;

      value.forEach((item, index) => {
        const next = readRows(rows, item);

        if (next !== item) {
          if (out === value) out = [...value];
          out[index] = next;
        }
      });

      return out;
    }
    if (!isPlainObject(value)) return value;

    return readObject(rows(value.blockType), value);
  };

  return readRows(() => shapeOf([fields]), data);
}
