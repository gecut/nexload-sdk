import type { Field, NamedGroupField, TextField } from "payload";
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

const relationFields = {
  owner: field.relationship({ relationTo: "users", required: true }),
  editor: field.relationship({ relationTo: "users" }),
  legacyOwner: field.relationship({ relationTo: "users", required: true, idSchema: z.number() }),
  photos: field.upload({ relationTo: "media", hasMany: true, required: true }),
  subject: field.relationship({ relationTo: ["posts", "users"], required: true }),
};
type RelationValues<TId> = {
  owner: TId;
  editor?: TId | null;
  legacyOwner: number;
  photos: TId[];
  subject: { relationTo: "posts" | "users"; value: TId };
};
const relationContainers = {
  group: field.group({ fields: relationFields }),
  nullableGroup: field.group({ nullable: true, fields: relationFields }),
  rows: field.array({ fields: relationFields }),
  nullableRows: field.array({ nullable: true, fields: relationFields }),
  layout: field.blocks({ blocks: { hero: { fields: relationFields }, note: { fields: { text: field.text() } } } }),
  deep: field.array({
    required: true,
    fields: { inner: field.group({ required: true, fields: relationFields }) },
  }),
  deepLayout: field.group({
    fields: { layout: field.blocks({ required: true, blocks: { hero: { fields: relationFields } } }) },
  }),
  unknownShape: field.group({ fields: { ...relationFields, raw: field.native({ payload: { type: "json" } }) } }),
};
type HeroValues<TId> = RelationValues<TId> & { blockType: "hero"; id?: string; blockName?: string | null };
type Flat<TValue> = { [TKey in keyof TValue]: TValue[TKey] };

const uuidEntity = defineEntity({
  name: "NestedUuidRelations",
  relationshipIdSchema: z.uuid(),
  fields: relationContainers,
});
type UuidFields = typeof uuidEntity.fields;
const uuidGroup: Exact<z.infer<UuidFields["group"]["schema"]>, RelationValues<string>> = true;
const uuidNullableGroup: Exact<z.infer<UuidFields["nullableGroup"]["schema"]>, RelationValues<string> | null> = true;
const uuidRows: Exact<z.infer<UuidFields["rows"]["schema"]>, RelationValues<string>[]> = true;
const uuidNullableRows: Exact<z.infer<UuidFields["nullableRows"]["schema"]>, RelationValues<string>[] | null> = true;
type UuidHero = Extract<z.infer<UuidFields["layout"]["schema"]>[number], { blockType: "hero" }>;
const uuidBlock: Exact<Flat<UuidHero>, Flat<HeroValues<string>>> = true;
const uuidDeep: Exact<z.infer<UuidFields["deep"]["schema"]>, { inner: RelationValues<string> }[]> = true;
const uuidDeepBlock: Exact<
  Flat<z.infer<UuidFields["deepLayout"]["schema"]>["layout"][number]>, Flat<HeroValues<string>>
> = true;
const uuidUnknownShape: Exact<UuidFields["unknownShape"]["schema"], undefined> = true;
void [uuidGroup, uuidNullableGroup, uuidRows, uuidNullableRows, uuidBlock, uuidDeep, uuidDeepBlock, uuidUnknownShape];

const uuidPicked = uuidEntity.schema(({ pick }) => pick(["group", "deep"], { optional: "auto" }));
const uuidPickedValues: Exact<z.infer<typeof uuidPicked>, {
  group?: RelationValues<string>;
  deep: { inner: RelationValues<string> }[];
}> = true;
void uuidPickedValues;

type UuidGroupValue = z.infer<UuidFields["group"]["schema"]>;
// @ts-expect-error relationshipIdSchema also replaces the default ID schema of a nested relationship
const invalidNestedOwner: UuidGroupValue["owner"] = 1;
void invalidNestedOwner;

const defaultIdEntity = defineEntity({ name: "NestedDefaultRelations", fields: relationContainers });
type DefaultIdFields = typeof defaultIdEntity.fields;
const defaultGroup: Exact<z.infer<DefaultIdFields["group"]["schema"]>, RelationValues<string | number>> = true;
const defaultDeep: Exact<
  z.infer<DefaultIdFields["deep"]["schema"]>, { inner: RelationValues<string | number> }[]
> = true;
void [defaultGroup, defaultDeep];
// @ts-expect-error the fields of an entity are frozen
defaultIdEntity.fields.group = relationContainers.group;

// A container typed as a plain FieldDefinition says nothing about its fields, so binding keeps its schema.
declare const plainGroup: FieldDefinition<"group", z.ZodType<{ owner: number }>, NamedGroupField, true>;
const plainGroupEntity = defineEntity({ name: "PlainGroup", relationshipIdSchema: z.uuid(), fields: { plainGroup } });
const plainGroupValue: Exact<
  z.infer<typeof plainGroupEntity.fields.plainGroup.schema>, { owner: number }
> = true;
void plainGroupValue;

const brandedId = z.union([z.string().brand("UserId"), z.number()]);
const brandedEntity = defineEntity({
  name: "BrandedRelations",
  relationshipIdSchema: brandedId,
  fields: { owner: field.relationship({ relationTo: "users" }), ...relationContainers },
});
const brandedOwner: Exact<z.infer<typeof brandedEntity.fields.owner.schema>, z.infer<typeof brandedId>> = true;
const brandedNestedOwner: Exact<
  z.infer<typeof brandedEntity.fields.group.schema>["owner"], z.infer<typeof brandedId>
> = true;
void [brandedOwner, brandedNestedOwner];

// An entity can take the fields of another entity. The ID schema of the new entity replaces the bound one.
const numberIdEntity = defineEntity({
  name: "ReboundRelations",
  relationshipIdSchema: z.number(),
  fields: { ...uuidEntity.fields, owner: brandedEntity.fields.owner },
});
type ReboundFields = typeof numberIdEntity.fields;
const reboundOwner: Exact<z.infer<ReboundFields["owner"]["schema"]>, number> = true;
const reboundGroup: Exact<z.infer<ReboundFields["group"]["schema"]>, RelationValues<number>> = true;
const reboundDeep: Exact<z.infer<ReboundFields["deep"]["schema"]>, { inner: RelationValues<number> }[]> = true;
const reboundBlock: Exact<
  Flat<z.infer<ReboundFields["deepLayout"]["schema"]>["layout"][number]>, Flat<HeroValues<number>>
> = true;
void [reboundOwner, reboundGroup, reboundDeep, reboundBlock];

const explicitIdFields = { legacy: field.group({ fields: { owner: relationFields.legacyOwner } }) };
const explicitOnce = defineEntity({ name: "ExplicitOnce", relationshipIdSchema: z.uuid(), fields: explicitIdFields });
const explicitTwice = defineEntity({
  name: "ExplicitTwice", relationshipIdSchema: z.string(), fields: explicitOnce.fields,
});
const explicitKept: Exact<z.infer<typeof explicitTwice.fields.legacy.schema>, { owner: number }> = true;
void explicitKept;

// Without its own relationshipIdSchema the new entity keeps the bound schema.
const inheritingEntity = defineEntity({ name: "InheritingRelations", fields: uuidEntity.fields });
const inheritedGroup: Exact<z.infer<typeof inheritingEntity.fields.group.schema>, RelationValues<string>> = true;
void inheritedGroup;
