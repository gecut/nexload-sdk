import type { Field, TextField } from "payload";
import { z } from "zod";

import {
  defaultIdSchema,
  defineEntity,
  field,
  type BlockDefinitionOptions,
  type BlocksFieldOptions,
  type EntityInspection,
  type FieldDefinition,
  type InferEntityFields,
} from "../../src/index.js";
import { type EntityPayloadFacade, payloadFields } from "../../src/payload/index.js";

const entity = defineEntity({
  name: "Types",
  idSchema: z.string().uuid(),
  relationshipIdSchema: z.string().uuid(),
  fields: {
    title: field.text({ required: true }),
    status: field.select({ values: ["draft", "published"] as const }),
    tags: field.select({ values: ["a", "b"] as const, hasMany: true }),
    owner: field.relationship({ relationTo: "users" }),
    legacyOwner: field.relationship({ relationTo: "users", idSchema: z.number().int().safe() }),
    settings: field.group({ fields: { enabled: field.boolean(), label: field.text({ nullable: true }) } }),
    rows: field.array({ fields: { amount: field.money({ currency: "IRR" }) } }),
    raw: field.native({ payload: { type: "json" } }),
    known: field.native({ payload: { type: "text" }, schema: z.string().min(1) }),
  },
});

const titleDefinition: FieldDefinition<"text", z.ZodType<string>, TextField> = entity.fields.title;
void titleDefinition;

const status: z.infer<typeof entity.fields.status.schema> = "draft";
const tags: z.infer<typeof entity.fields.tags.schema> = ["a"];
const settings: z.infer<typeof entity.fields.settings.schema> = { enabled: true, label: null };
const rows: z.infer<typeof entity.fields.rows.schema> = [{ amount: 100 }];
const owner: z.infer<typeof entity.fields.owner.schema> = "550e8400-e29b-41d4-a716-446655440000";
const legacyOwner: z.infer<typeof entity.fields.legacyOwner.schema> = 1;
void [status, tags, settings, rows, owner, legacyOwner];

type Values = InferEntityFields<typeof entity>;
const known: Values["known"] = "value";
const raw: Values["raw"] = undefined as never;
void [known, raw];

const facade: EntityPayloadFacade<typeof entity.fields> = payloadFields(entity);
const compiledTitle: Field = facade.field("title");
const compiledPicked: Field[] = payloadFields(entity).pick(["rows", "title"]);
const compiledAll: Field[] = payloadFields(entity).all();
void [compiledTitle, compiledPicked, compiledAll];
entity.schema(({ fields, pick }) => z.union([
  fields.title,
  pick(["status", "title"], { optional: "all", required: ["title"] }).transform(({ title }) => title),
]));

defaultIdSchema.parse("id");

// @ts-expect-error the context has no z
entity.schema(({ z }) => z.string());
// @ts-expect-error unknown payload key
payloadFields(entity).field("missing");
// @ts-expect-error unknown payload key in pick
payloadFields(entity).pick(["missing"]);
// @ts-expect-error entities no longer carry a payload facade
void entity.payload;
// @ts-expect-error schema-less native field is omitted
entity.schema(({ fields }) => fields.raw);
// @ts-expect-error schema-less native field cannot be picked
entity.schema(({ pick }) => pick(["raw"]));
// @ts-expect-error select values remain literal
const invalidStatus: z.infer<typeof entity.fields.status.schema> = "archived";
// @ts-expect-error hasMany select requires an array
const invalidTags: z.infer<typeof entity.fields.tags.schema> = "a";
// @ts-expect-error entity relationshipIdSchema replaces the default ID schema
const invalidOwner: z.infer<typeof entity.fields.owner.schema> = 1;
// @ts-expect-error Payload name is entity-owned
field.native({ payload: { name: "x", type: "text" } });
// @ts-expect-error layout fields are not data fields
field.native({ payload: { type: "row", fields: [] } });
void [invalidStatus, invalidTags, invalidOwner];

type Exact<X, Y> =
  (<T>() => T extends X ? 1 : 2) extends
  (<T>() => T extends Y ? 1 : 2) ? true : false;

const autoEntity = defineEntity({
  name: "AutoTypes",
  fields: {
    title: field.text({ required: true }),
    bio: field.text(),
    summary: field.text({ required: false }),
    notes: field.text({ required: false as boolean }),
  },
});

const autoSchema = autoEntity.schema(({ pick }) =>
  pick(["title", "bio"], { optional: "auto" })
);
type AutoInferred = z.infer<typeof autoSchema>;
const assertAuto: Exact<AutoInferred, { title: string; bio?: string }> = true;
void assertAuto;

const allAutoSchema = autoEntity.schema(({ pick }) =>
  pick(["title", "bio", "summary", "notes"], { optional: "auto" })
);
type AllAutoInferred = z.infer<typeof allAutoSchema>;
const assertAllAuto: Exact<AllAutoInferred, {
  title: string;
  bio?: string;
  summary?: string;
  notes?: string;
}> = true;
void assertAllAuto;

const autoWithRequiredBio = autoEntity.schema(({ pick }) =>
  pick(["title", "bio"], { optional: "auto", required: ["bio"] })
);
type AutoWithRequiredBioInferred = z.infer<typeof autoWithRequiredBio>;
const assertAutoWithRequiredBio: Exact<AutoWithRequiredBioInferred, { title: string; bio: string }> = true;
void assertAutoWithRequiredBio;

const nativeAutoEntity = defineEntity({
  name: "NativeAutoTypes",
  fields: {
    reqNative: field.native({ payload: { type: "text", required: true }, schema: z.string() }),
    optNative: field.native({ payload: { type: "text" }, schema: z.string() }),
  },
});

const nativeAutoSchema = nativeAutoEntity.schema(({ pick }) =>
  pick(["reqNative", "optNative"], { optional: "auto" })
);
type NativeAutoInferred = z.infer<typeof nativeAutoSchema>;
const assertNativeAuto: Exact<NativeAutoInferred, { reqNative: string; optNative?: string }> = true;
void assertNativeAuto;

const blocksEntity = defineEntity({
  name: "BlocksEntity",
  fields: {
    layout: field.blocks({
      blocks: {
        hero: {
          fields: {
            title: field.text({ required: true }),
          },
        },
        quote: {
          fields: {
            body: field.text({ required: true }),
          },
        },
      },
    }),
  },
});

type InferredLayout = z.infer<typeof blocksEntity.fields.layout.schema>;

const validHeroRow: InferredLayout = [
  { blockType: "hero", title: "Hero Title" },
];
const validQuoteRowWithExtras: InferredLayout = [
  { blockType: "quote", body: "Quote body", id: "row-id", blockName: "Named block" },
];
const validQuoteRowWithNullBlockName: InferredLayout = [
  { blockType: "quote", body: "Quote body", id: "row-id", blockName: null },
];
void [validHeroRow, validQuoteRowWithExtras, validQuoteRowWithNullBlockName];

// @ts-expect-error unknown blockType
const invalidBlockType: InferredLayout = [{ blockType: "unknown" }];
// @ts-expect-error missing required child title in hero block
const missingRequiredChild: InferredLayout = [{ blockType: "hero" }];
// @ts-expect-error wrong child type in hero block
const wrongChildType: InferredLayout = [{ blockType: "hero", title: 123 }];
// @ts-expect-error unknown property in hero block
const unknownPropInBlock: InferredLayout = [{ blockType: "hero", title: "x", unknown: true }];
void [invalidBlockType, missingRequiredChild, wrongChildType, unknownPropInBlock];

const blockDefOptions: BlockDefinitionOptions = {
  fields: { title: field.text() },
};
const blocksOptions: BlocksFieldOptions = {
  blocks: { test: blockDefOptions },
};
void [blockDefOptions, blocksOptions];

const compositeTypesEntity = defineEntity({
  name: "CompositeTypesEntity",
  fields: {
    meta: field.group({
      fields: {
        tag: field.text({ required: true }),
        note: field.text(),
      },
    }),
    rows: field.array({
      fields: {
        label: field.text({ required: true }),
        hint: field.text(),
      },
    }),
    layout: field.blocks({
      blocks: {
        hero: {
          fields: {
            heading: field.text({ required: true }),
            sub: field.text(),
          },
        },
      },
    }),
  },
});

type InferredGroup = z.infer<typeof compositeTypesEntity.fields.meta.schema>;
const assertCompositeGroup: Exact<InferredGroup, { tag: string; note?: string | null }> = true;
void assertCompositeGroup;

type InferredArray = z.infer<typeof compositeTypesEntity.fields.rows.schema>;
const assertCompositeArray: Exact<InferredArray, Array<{ label: string; hint?: string | null }>> = true;
void assertCompositeArray;

type InferredBlocksType = z.infer<typeof compositeTypesEntity.fields.layout.schema>;
type InferredHeroBlockMember = Extract<InferredBlocksType[number], { blockType: "hero" }>;
const assertCompositeBlockMember: Exact<InferredHeroBlockMember, {
  blockType: "hero";
  heading: string;
  sub?: string | null;
  id?: string;
  blockName?: string | null;
}> = true;
void assertCompositeBlockMember;

field.blocks({
  blocks: { hero: { fields: { title: field.text() } } },
  // @ts-expect-error shared blocks need a native field: the canonical schema needs the fields of each block
  payload: { blockReferences: ["hero"] },
});
const inspectedBlocks: Record<string, EntityInspection["fields"]> | undefined
  = compositeTypesEntity.inspect().fields.layout?.blocks;
void inspectedBlocks;
