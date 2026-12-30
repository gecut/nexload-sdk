import type { TextField } from "payload";

import { toSearchIndexText } from "@nexload-sdk/persian/text";

import { inLocale } from "../internal/in-locale.js";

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

type Values = Record<string, unknown> | undefined;

/**
 * Hidden, read-only text field, indexed by default, that maintains a normalized Persian search key
 * from the given source fields on every create/update. A save with `locale: "all"` gives a localized key the text
 * of each locale, and any other key the texts of all of them.
 */
export function searchKeyField(o: SearchKeyFieldOptions): TextField {
  const localizedSources = o.sources.map((name) => ({ name, localized: true }));
  const readSources = (incoming: Values, previous: Values) =>
    o.sources.map((s) => {
      const raw = incoming && s in incoming ? incoming[s] : previous?.[s];

      return typeof raw === "string" || typeof raw === "number" ? raw : null;
    });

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
        ({ data, originalDoc, previousSiblingDoc, req, siblingData }) => {
          const sibling = siblingData as Record<string, unknown> | undefined;
          const incoming = sibling ?? data;
          const previous =
            !sibling || sibling === data
              ? (previousSiblingDoc ?? originalDoc)
              : previousSiblingDoc;

          const localization = req?.locale === "all" && req.payload.config.localization;

          if (!localization) return toSearchIndexText(...readSources(incoming, previous));
          // With `locale: "all"` a localized source holds one text for each locale.
          const { localeCodes } = localization;
          const textsIn = (locale: string) =>
            readSources(inLocale(incoming, localizedSources, locale), inLocale(previous, localizedSources, locale));

          return o.localized
            ? Object.fromEntries(localeCodes.map((locale) => [locale, toSearchIndexText(...textsIn(locale))]))
            : toSearchIndexText(...new Set(localeCodes.flatMap(textsIn)));
        },
      ],
    },
  };
}
