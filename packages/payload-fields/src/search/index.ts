import type { TextField } from "payload";

import { toSearchIndexText } from "@nexload-sdk/persian/text";

export type SearchKeyFieldOptions = {
  name: string;
  sources: string[];
  localized?: boolean;
  /**
   * Whether the column gets an index. Default: `true`. A Postgres B-tree row holds 2,704 bytes,
   * so the save of a key over some 1,300 Persian characters can fail. Set `false` for long sources.
   */
  index?: boolean;
};

/**
 * Hidden, read-only text field, indexed by default, that maintains a normalized Persian search key
 * from the given source fields on every create/update.
 */
export function searchKeyField(o: SearchKeyFieldOptions): TextField {
  return {
    name: o.name,
    type: "text",
    index: o.index ?? true,
    localized: o.localized,
    admin: {
      hidden: true,
      readOnly: true,
    },
    hooks: {
      beforeChange: [
        ({ data, originalDoc, previousSiblingDoc, siblingData }) => {
          const sibling = siblingData as Record<string, unknown> | undefined;
          const incoming = sibling ?? data;
          const previous =
            !sibling || sibling === data
              ? (previousSiblingDoc ?? originalDoc)
              : previousSiblingDoc;

          return toSearchIndexText(
            ...o.sources.map((s) => {
              const raw =
                incoming && s in incoming ? incoming[s] : previous?.[s];

              return typeof raw === "string" || typeof raw === "number"
                ? raw
                : null;
            }),
          );
        },
      ],
    },
  };
}
