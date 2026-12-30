import type { Condition, FieldHook, FieldHookArgs } from "payload";

import type { FieldSeed } from "../internal/field-definition.js";

import { parseCanonical } from "../internal/canonical-parse.js";
import { localeValues } from "./canonical-hook.js";
import { fieldError, issuesMessage } from "./canonical-issues.js";
import { isCanonicalValidate } from "./canonical-validate.js";

type ConfigNode = {
  admin?: { condition?: Condition }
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
 * Says whether `admin.condition` of the field or of a container around it hides the field.
 * Payload does not tell a hook. It gives a field below a hidden container no validation.
 */
function isHidden (args: FieldHookArgs): boolean {
  const { collection, data, field, global, operation, path, req, } = args;
  const passes = (
    node: ConfigNode, depth: number, siblingData: unknown, blockData: unknown
  ): boolean => {
    const condition = node.admin?.condition;

    return !condition || Boolean(condition(
      data as object, siblingData as object, { blockData: blockData as object, operation: operation as "create" | "update", path: path.slice(
        0, depth
      ), user: req.user, }
    ));
  };

  if (!passes(
    field as ConfigNode, path.length, args.siblingData, args.blockData
  )) return true;

  // `undefined`: the field is not below these nodes.
  const isHiddenBelow = (
    nodes: readonly ConfigNode[] | undefined, depth: number, siblingData: Data, blockData: Data
  ): boolean | undefined => {
    for (const node of nodes ?? []) {
      if (node.name && node.name !== path[depth]) continue;
      const nextDepth = node.name ? depth + 1 : depth;

      if (nextDepth === path.length) return false;
      const value = node.name ? siblingData?.[node.name] : siblingData;
      const row = Array.isArray(value) ? value[Number(path[nextDepth])] as Data : undefined;
      let below: boolean | undefined;

      if (!row) {
        below = isHiddenBelow(
          node.tabs ?? node.fields, nextDepth, value as Data, blockData
        );
      } else if (node.fields) {
        below = isHiddenBelow(
          node.fields, nextDepth + 1, row, blockData
        );
      } else {
        below = isHiddenBelow(
          blockFields(
            node, row.blockType, req
          ), nextDepth + 1, row, row
        );
      }
      if (below !== undefined) return below || !passes(
        node, nextDepth, siblingData, blockData
      );
    }

    return undefined;
  };

  return isHiddenBelow(
    (collection ?? global)?.fields as readonly ConfigNode[] | undefined, 0, data as Data, undefined
  ) ?? false;
}

/** Payload stores a draft without validation unless `drafts.validate` is on. */
function isUncheckedDraft ({ collection, data, global, }: FieldHookArgs): boolean {
  const drafts = (collection ?? global)?.versions?.drafts;

  return data?._status === "draft" && Boolean(drafts) && !(typeof drafts === "object" && drafts.validate);
}

/** A write that moves a document to the trash or back validates only the fields that it sends. */
function isUntouchedInTrashWrite ({ collection, data, operation, originalDoc, previousValue, value, }: FieldHookArgs): boolean {
  if (operation !== "update" || !collection?.trash) return false;
  const publishes = data?._status === "published" && originalDoc?._status !== "published";
  const movesInTrash = Boolean(data?.deletedAt) || (Boolean(originalDoc?.deletedAt) && !publishes);

  // Payload fills a field that the write does not send with a copy of the stored value.
  return movesInTrash && JSON.stringify(value) === JSON.stringify(previousValue);
}

/**
 * Refuses a wrong value that `validate` will not report, because the host replaced `validate` or a condition hides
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
    const isReportedByValidate = "validate" in field && isCanonicalValidate(field.validate) && !isHidden(args);

    if (isReportedByValidate || isUntouchedInTrashWrite(args)) return value;
    throw fieldError(
      args, failures
    );
  };
}
