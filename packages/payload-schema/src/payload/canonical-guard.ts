import type { FieldHook, FieldHookArgs } from "payload";

import type { FieldSeed } from "../internal/field-definition.js";

import { parseCanonical } from "../internal/canonical-parse.js";
import { localeValues } from "./canonical-hook.js";
import { fieldError, issuesMessage } from "./canonical-issues.js";
import { isCanonicalValidate } from "./canonical-validate.js";

type ConfigNode = {
  admin?: { condition?: unknown }
  blockReferences?: ReadonlyArray<ConfigNode | string>
  blocks?: ReadonlyArray<ConfigNode | string>
  fields?: readonly ConfigNode[]
  name?: string
  slug?: string
  tabs?: readonly ConfigNode[]
};
type Data = Record<string, unknown> | undefined;

function blockFields (
  { blockReferences, blocks, }: ConfigNode, blockType: unknown, req: FieldHookArgs["req"]
): readonly ConfigNode[] | undefined {
  const block = (blockReferences ?? blocks)?.find((candidate) => (
    typeof candidate === "string" ? candidate : candidate.slug
  ) === blockType);

  return typeof block === "string"
    ? req.payload.blocks[block]?.fields as readonly ConfigNode[] | undefined
    : block?.fields;
}

/**
 * Says whether Payload validates the field in every case: no `admin.condition` on the field or on a container around it.
 *
 * Payload does not tell a hook that a condition hid the field. To ask the condition again is not safe, because hooks of
 * other fields can have changed its input. A field that is not below the fields of the collection, for example in a block
 * of a rich text, can have a hidden container that is not visible here.
 */
function isAlwaysValidated ({ collection, data, field, global, path, req, }: FieldHookArgs): boolean {
  // `undefined`: the field is not below these nodes.
  const isOpen = (
    nodes: readonly ConfigNode[] | undefined, depth: number, siblingData: Data
  ): boolean | undefined => {
    for (const node of nodes ?? []) {
      if (node.name && node.name !== path[depth]) continue;
      const nextDepth = node.name ? depth + 1 : depth;
      const value = node.name ? siblingData?.[node.name] : siblingData;
      const row = Array.isArray(value) ? value[Number(path[nextDepth])] as Data : undefined;
      let below: boolean | undefined;

      if (node === field) {
        below = true;
      } else if (row) {
        below = isOpen(
          node.fields ?? blockFields(
            node, row.blockType, req
          ), nextDepth + 1, row
        );
      } else {
        below = isOpen(
          node.tabs ?? node.fields, nextDepth, value as Data
        );
      }
      if (below !== undefined) return below && !node.admin?.condition;
    }

    return undefined;
  };

  return isOpen(
    (collection ?? global)?.fields as readonly ConfigNode[] | undefined, 0, data as Data
  ) ?? false;
}

/** The write leaves a draft behind. */
function isDraft ({ collection, data, global, }: FieldHookArgs): boolean {
  return data?._status === "draft" && Boolean((collection ?? global)?.versions?.drafts);
}

/**
 * Payload stores a draft without validation unless `drafts.validate` is on.
 * It does not tell a hook whether the write asked for a draft, so the status decides. Publishing checks the value.
 */
function isUncheckedDraft (args: FieldHookArgs): boolean {
  const drafts = (args.collection ?? args.global)?.versions?.drafts;

  return isDraft(args) && !(typeof drafts === "object" && drafts.validate);
}

/**
 * A write that moves a document to the trash or back, or that unpublishes all locales, validates only the fields that it
 * sends. The other fields hold a copy of the stored value here.
 */
function isUntouchedInUnpublishedWrite (args: FieldHookArgs): boolean {
  const { collection, data, operation, originalDoc, previousValue, value, } = args;

  if (operation !== "update") return false;
  const publishes = data?._status === "published" && originalDoc?._status !== "published";
  const movesInTrash = Boolean(collection?.trash)
    && (Boolean(data?.deletedAt) || (Boolean(originalDoc?.deletedAt) && !publishes));

  return (movesInTrash || isDraft(args)) && JSON.stringify(value) === JSON.stringify(previousValue);
}

/**
 * Refuses a wrong value that `validate` may not report, because the host replaced `validate` or a condition can hide
 * the field. Every other wrong value is left to `validate`, so that Payload reports all fields together.
 */
export function canonicalGuard (
  seed: FieldSeed, entity: string, fieldPath: string
): FieldHook {
  const { isEmpty, kind, runtimeSchema, } = seed;

  return (args) => {
    const { field, value, } = args;

    if (value === null || value === undefined || !runtimeSchema || isUncheckedDraft(args)) return value;
    const entries: Array<[locale: string | undefined, value: unknown]> = localeValues(args) ?? [
      [
        undefined,
        value
      ]
    ];
    const failures = entries.flatMap(([
      locale,
      entry
    ]) => {
      if (entry === null || entry === undefined || (typeof entry === "string" && isEmpty?.(entry))) return [];
      const result = parseCanonical(
        runtimeSchema, entry, { entity, fieldPath, fieldKind: kind, }
      );

      return result.success ? [] : [{ locale, message: issuesMessage(result.error), }];
    });

    if (failures.length === 0) return value;
    const isReportedByValidate = "validate" in field && isCanonicalValidate(field.validate) && isAlwaysValidated(args);

    if (isReportedByValidate || isUntouchedInUnpublishedWrite(args)) return value;
    throw fieldError(
      args, failures
    );
  };
}
