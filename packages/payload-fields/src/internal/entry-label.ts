import type { FieldHookArgs, FlattenedField } from "payload";

import { fieldLabel } from "./field-label.js";

/** Names a field with its parents and rows like Payload's own validation, for example "Rows 2 > Price". */
export function entryLabel ({ collection, data, global, path, req, }: FieldHookArgs): string | undefined {
  const { language, } = req.i18n;
  const parts: string[] = [];
  let fields: FlattenedField[] | undefined = (collection ?? global)?.flattenedFields;
  let value: unknown = data;
  const enter = (key: string | number) => {
    value = (value as Record<string, unknown> | undefined)?.[key];
  };

  for (let index = 0; index < path.length; index++) {
    const name = path[index];
    const field = fields?.find((each) => each.name === name);

    if (!field || name === undefined) return undefined;
    enter(name);
    const label = "label" in field && field.label === false ? undefined : fieldLabel("label" in field ? field.label : undefined, language) ?? field.name;

    if (field.type !== "array" && field.type !== "blocks") {
      if (label) parts.push(label);
      fields = "flattenedFields" in field ? field.flattenedFields : undefined;
      continue;
    }

    const row = path[++index];

    if (row === undefined) return undefined;
    enter(row);

    if (field.type === "array") {
      if (label) parts.push(`${label} ${Number(row) + 1}`);
      fields = field.flattenedFields;
      continue;
    }

    const slug = (value as { blockType?: string } | undefined)?.blockType ?? "";
    const block = req.payload.blocks[slug] ?? field.blocks.find((each) => each.slug === slug);

    if (label) parts.push(label, `${req.t("fields:block")} ${Number(row) + 1} (${fieldLabel(block?.labels?.singular, language) ?? slug})`);
    fields = block?.flattenedFields;
  }

  return parts.map((part) => part.charAt(0).toUpperCase() + part.slice(1)).join(" > ") || undefined;
}
