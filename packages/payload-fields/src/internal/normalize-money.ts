import type { Field } from "payload";

import { parseNumber } from "@nexload-sdk/persian/digits";

import { UNREADABLE_ENTRY } from "./unreadable-entry.js";

export type BlockMap = Map<string, { fields: Field[] }>;

function isPlainObject (value: unknown): value is Record<string, unknown> {
  if (!value || typeof value !== "object") return false;
  const proto = Object.getPrototypeOf(value);

  return proto === Object.prototype || proto === null;
}

/**
 * After this hook Payload runs `parseFloat` on the text of a number field, which would store the first digits of a text
 * that is no number. The refusal word holds no digit, so the money field then refuses the save by its name. A fraction
 * stays a number, so that validation can refuse it.
 */
function normalizeMoneyValue (text: string): number | string | null {
  const trimmed = text.trim();

  return trimmed ? parseNumber(trimmed) ?? UNREADABLE_ENTRY : null;
}

/** The names that these fields give to the data of their container. */
function dataKeys (fields: Field[]): string[] {
  return fields.flatMap((field) => {
    if ("name" in field && field.name) return [field.name];
    if (field.type === "tabs") return field.tabs.flatMap((tab) => "name" in tab && tab.name ? [tab.name] : dataKeys(tab.fields));

    return "fields" in field ? dataKeys(field.fields) : [];
  });
}

/**
 * Payload takes the type of a row that has none from the stored row, which is not known here. So a value is changed
 * only when every block that has its name reads it in the same way.
 */
function normalizeUntypedRow (row: Record<string, unknown>, definitions: Array<{ fields: Field[] }>, blocks: BlockMap): Record<string, unknown> {
  const readings = definitions.map(({ fields, }) => ({
    keys: new Set(dataKeys(fields)),
    row: normalizeMoneyFields(fields, row, blocks) as Record<string, unknown>,
  }));
  const changes = Object.keys(row).flatMap((key) => {
    const [first, ...others] = readings.filter(({ keys, }) => keys.has(key)).map((reading) => reading.row[key]);

    return first !== undefined && first !== row[key] && others.every((other) => JSON.stringify(other) === JSON.stringify(first)) ? [[key, first]] : [];
  });

  return changes.length > 0 ? { ...row, ...Object.fromEntries(changes), } : row;
}

/**
 * Copy-on-write normalization: never mutates `data`; returns the same reference
 * when nothing changed, otherwise shallow copies only the containers along changed paths.
 */
export function normalizeMoneyFields (fields: Field[], data: unknown, blocks: BlockMap): unknown {
  if (Array.isArray(data)) {
    let out: unknown[] = data;

    data.forEach((item, index) => {
      const next = normalizeMoneyFields(fields, item, blocks);

      if (next !== item) {
        if (out === data) out = [...data];
        out[index] = next;
      }
    });

    return out;
  }
  if (!isPlainObject(data)) return data;

  let out: Record<string, unknown> = data;
  const assign = (key: string, value: unknown) => {
    if (out === data) out = { ...data, };
    out[key] = value;
  };
  const nested = (key: string, nestedFields: Field[]) => {
    const current = out[key];
    const next = normalizeMoneyFields(nestedFields, current, blocks);

    if (next !== current) assign(key, next);
  };

  for (const field of fields) {
    if (field.type === "number" && (field.custom as { nexload?: { money?: unknown } } | undefined)?.nexload?.money && "name" in field) {
      const val = out[field.name];

      if (typeof val === "string") {
        const next = normalizeMoneyValue(val);

        if (next !== val) assign(field.name, next);
      }
    } else if (field.type === "group" && "name" in field && field.name) {
      nested(field.name, field.fields);
    } else if (field.type === "row" || field.type === "collapsible" || field.type === "group") {
      // Without a name the fields of a container lie next to it.
      out = normalizeMoneyFields(field.fields, out, blocks) as Record<string, unknown>;
    } else if (field.type === "tabs" && "tabs" in field) {
      for (const tab of field.tabs) {
        if ("name" in tab && tab.name) {
          nested(tab.name, tab.fields);
        } else {
          out = normalizeMoneyFields(tab.fields, out, blocks) as Record<string, unknown>;
        }
      }
    } else if (field.type === "array" && "fields" in field && "name" in field) {
      nested(field.name, field.fields);
    } else if (field.type === "blocks" && "name" in field) {
      const rows = out[field.name];

      if (Array.isArray(rows)) {
        const candidates: Array<{ slug: string, fields: Field[] }> = [];

        for (const block of field.blocks ?? []) candidates.push(block);
        for (const ref of field.blockReferences ?? []) {
          const resolved = typeof ref === "string" ? blocks.get(ref) : ref;

          if (resolved) candidates.push({ slug: typeof ref === "string" ? ref : ref.slug, fields: resolved.fields, });
        }
        let nextRows: unknown[] = rows;

        rows.forEach((block, index) => {
          if (!isPlainObject(block)) return;
          const def = candidates.find((b) => b.slug === block.blockType);

          if (!def && block.blockType) return;
          const next = def ? normalizeMoneyFields(def.fields, block, blocks) : normalizeUntypedRow(block, candidates, blocks);

          if (next !== block) {
            if (nextRows === rows) nextRows = [...rows];
            nextRows[index] = next;
          }
        });
        if (nextRows !== rows) assign(field.name, nextRows);
      }
    }
  }

  return out;
}
