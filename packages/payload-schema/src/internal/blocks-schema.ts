import * as z from "zod";

import type { AnyCanonicalSchema } from "../core/types.js";
import type { BlockSeed } from "./field-definition.js";

import { compositeChildSchema } from "./composite-child.js";
import { buildRowsSchema, type RowOptions } from "./rows-schema.js";

export type BuildBlocksSchemaOptions = RowOptions & { nullable?: boolean };

export function buildBlocksSchema (
  blocks: ReadonlyArray<BlockSeed>,
  options: BuildBlocksSchemaOptions = {}
): AnyCanonicalSchema {
  const blockSchemas = blocks.map((block) => {
    const shape = Object.fromEntries(
      block.children.map(([
        name,
        child
      ]) => [
        name,
        compositeChildSchema(child)
      ])
    ) as Record<string, AnyCanonicalSchema>;

    return z.strictObject({
      blockType: z.literal(block.slug),
      ...shape,
      id: z.string().optional(),
      blockName: z.string().nullable().optional(),
    });
  });

  const union = z.discriminatedUnion(
    "blockType",
    blockSchemas as unknown as [
      z.ZodObject<Record<string, AnyCanonicalSchema>>,
      ...z.ZodObject<Record<string, AnyCanonicalSchema>>[]
    ]
  );
  const arraySchema = buildRowsSchema(
    union, options
  );

  return options.nullable ? arraySchema.nullable() : arraySchema;
}
