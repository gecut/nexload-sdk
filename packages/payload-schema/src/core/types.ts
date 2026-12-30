import type {
  ArrayField,
  Block,
  BlocksField,
  CheckboxField,
  DateField,
  DefaultValue,
  Field,
  FieldAffectingData,
  NamedGroupField,
  NumberField,
  PayloadRequest,
  RelationshipField,
  RichTextField,
  SelectField,
  TextareaField,
  TextField,
  UploadField
} from "payload";
import type * as z from "zod";

import type { DefaultIdSchema } from "./default-id.js";

export type PayloadDataField = Extract<FieldAffectingData, Field>;
export type AnyCanonicalSchema = z.ZodType<unknown, unknown>;
export type MaybeNullable<TValue, TNullable extends boolean> = TNullable extends true ? null | TValue : TValue;

export interface FieldDefinition<
  TKind extends string,
  TSchema extends AnyCanonicalSchema | undefined,
  TPayloadField extends PayloadDataField,
  TRequired extends boolean = boolean
> {
  readonly kind: TKind
  readonly schema: TSchema
  readonly __required?: TRequired
  readonly __payloadFieldType?: TPayloadField
}

export type AnyFieldDefinition = FieldDefinition<string, AnyCanonicalSchema | undefined, PayloadDataField, boolean>;
export type EntityFieldMap = Readonly<Record<string, AnyFieldDefinition>>;

type DynamicDefaultArguments = {
  locale?: string
  req: PayloadRequest
  user: PayloadRequest["user"]
};

export type DynamicDefaultValue<TValue> = (args: DynamicDefaultArguments) => Promise<TValue> | TValue;
export type CanonicalSchemaCustomizer<TValue> = (schema: z.ZodType<TValue, TValue>) => z.ZodType<TValue, TValue>;

type CommonReserved = "defaultValue" | "localized" | "name" | "required" | "type" | "virtual";
type NativePayloadExtras<TField, TReserved extends keyof TField = never> = Omit<TField, CommonReserved | TReserved>;

export interface CommonFieldOptions<
  TValue,
  TNullable extends boolean,
  TPayloadExtras,
  TRequired extends boolean = false
> {
  required?: TRequired
  nullable?: TNullable
  defaultValue?: MaybeNullable<TValue, TNullable>
  dynamicDefaultValue?: DynamicDefaultValue<MaybeNullable<TValue, TNullable>>
  schema?: CanonicalSchemaCustomizer<TValue>
  payload?: TPayloadExtras
}

export type TextFieldOptions<
  TNullable extends boolean = false,
  TRequired extends boolean = false
> = CommonFieldOptions<
  string,
  TNullable,
  NativePayloadExtras<TextField, "maxLength" | "minLength">,
  TRequired
> & {
  trim?: boolean
  lowercase?: boolean
  uppercase?: boolean
  minLength?: number
  maxLength?: number
  pattern?: RegExp
};

export type TextareaFieldOptions<
  TNullable extends boolean = false,
  TRequired extends boolean = false
> = CommonFieldOptions<
  string,
  TNullable,
  NativePayloadExtras<TextareaField, "maxLength" | "minLength">,
  TRequired
> & Omit<TextFieldOptions<TNullable, TRequired>, keyof CommonFieldOptions<string, TNullable, unknown, TRequired> | "payload">;

export type NumberFieldOptions<
  TNullable extends boolean = false,
  TRequired extends boolean = false
> = CommonFieldOptions<
  number,
  TNullable,
  NativePayloadExtras<NumberField, "max" | "min">,
  TRequired
> & {
  integer?: boolean
  safe?: boolean
  minimum?: number
  maximum?: number
  multipleOf?: number
};

export type MoneyFieldOptions<
  TNullable extends boolean = false,
  TRequired extends boolean = false
> = Omit<
  NumberFieldOptions<TNullable, TRequired>,
  "integer" | "safe"
> & { currency: string };

export type BooleanFieldOptions<
  TNullable extends boolean = false,
  TRequired extends boolean = false
> = CommonFieldOptions<
  boolean,
  TNullable,
  NativePayloadExtras<CheckboxField>,
  TRequired
>;

export type DateFieldOptions<
  TNullable extends boolean = false,
  TRequired extends boolean = false
> = CommonFieldOptions<
  string,
  TNullable,
  NativePayloadExtras<DateField>,
  TRequired
> & { minimum?: string, maximum?: string };

export interface SelectFieldOptions<
  TValues extends readonly string[],
  THasMany extends boolean = false,
  TNullable extends boolean = false,
  TRequired extends boolean = false
> {
  values: TValues
  labels?: Partial<Record<TValues[number], string>>
  hasMany?: THasMany
  required?: TRequired
  nullable?: TNullable
  defaultValue?: MaybeNullable<THasMany extends true ? TValues[number][] : TValues[number], TNullable>
  dynamicDefaultValue?: DynamicDefaultValue<
    MaybeNullable<THasMany extends true ? TValues[number][] : TValues[number], TNullable>
  >
  payload?: NativePayloadExtras<SelectField, "hasMany" | "options">
}

export interface RelationshipFieldOptions<
  TRelationTo extends string | readonly string[],
  THasMany extends boolean = false,
  TNullable extends boolean = false,
  TIdSchema extends AnyCanonicalSchema | undefined = undefined,
  TRequired extends boolean = false
> {
  relationTo: TRelationTo
  hasMany?: THasMany
  required?: TRequired
  nullable?: TNullable
  idSchema?: TIdSchema
  defaultValue?: MaybeNullable<
    RelationshipValueForOptions<TRelationTo, THasMany, TIdSchema>,
    TNullable
  >
  dynamicDefaultValue?: DynamicDefaultValue<unknown>
  payload?: NativePayloadExtras<RelationshipField, "hasMany" | "relationTo">
}

type RelationshipCanonicalValue<TRelationTo, THasMany extends boolean, TId>
  = TRelationTo extends readonly string[]
    ? THasMany extends true
      ? Array<{ relationTo: TRelationTo[number], value: TId }>
      : { relationTo: TRelationTo[number], value: TId }
    : THasMany extends true
      ? Array<TId>
      : TId;
type RelationshipCanonicalSchema<
  TRelationTo,
  THasMany extends boolean,
  TNullable extends boolean,
  TIdSchema extends AnyCanonicalSchema
> = z.ZodType<
  MaybeNullable<RelationshipCanonicalValue<TRelationTo, THasMany, z.output<TIdSchema>>, TNullable>,
  MaybeNullable<RelationshipCanonicalValue<TRelationTo, THasMany, z.input<TIdSchema>>, TNullable>
>;

/**
 * `TIdSchema` is the `idSchema` option of the field, or `undefined`. `TEntityIdSchema` is the ID schema that the
 * entity gave to a field without its own. They stay apart, because a later entity may replace only the second one.
 */
export type RelationshipFieldDefinition<
  TKind extends "relationship" | "upload",
  TRelationTo extends string | readonly string[],
  THasMany extends boolean,
  TNullable extends boolean,
  TIdSchema extends AnyCanonicalSchema | undefined,
  TPayloadField extends PayloadDataField,
  TRequired extends boolean = boolean,
  TEntityIdSchema extends AnyCanonicalSchema = DefaultIdSchema
> = FieldDefinition<
  TKind,
  RelationshipCanonicalSchema<
    TRelationTo,
    THasMany,
    TNullable,
    TIdSchema extends AnyCanonicalSchema ? TIdSchema : TEntityIdSchema
  >,
  TPayloadField,
  TRequired
> & {
  /** Exists only in the type, like `~container`. A string key, so that the types of two installed copies fit. */
  readonly "~relationship"?: {
    relationTo: TRelationTo
    hasMany: THasMany
    nullable: TNullable
    idSchema: TIdSchema
    entityIdSchema: TEntityIdSchema
  }
};

type SchemaLessKey<TFields extends EntityFieldMap> = {
  [TKey in keyof TFields]: TFields[TKey]["schema"] extends AnyCanonicalSchema ? never : TKey
}[keyof TFields];
type CompositeChildZodSchema<TField extends AnyFieldDefinition> =
  TField["schema"] extends AnyCanonicalSchema
    ? IsFieldRequired<TField> extends true
      ? TField["schema"]
      : null extends z.infer<TField["schema"]>
        ? z.ZodOptional<TField["schema"]>
        : z.ZodOptional<z.ZodNullable<TField["schema"]>>
    : never;
type ObjectSchemaForFields<TFields extends EntityFieldMap> = z.ZodObject<{
  [TKey in keyof TFields]: CompositeChildZodSchema<TFields[TKey]>
}>;
type GroupCanonicalSchema<TFields extends EntityFieldMap, TNullable extends boolean>
  = SchemaLessKey<TFields> extends never
    ? TNullable extends true
      ? z.ZodNullable<ObjectSchemaForFields<TFields>>
      : ObjectSchemaForFields<TFields>
    : undefined;
type ArrayCanonicalSchema<TFields extends EntityFieldMap, TNullable extends boolean>
  = SchemaLessKey<TFields> extends never
    ? TNullable extends true
      ? z.ZodNullable<z.ZodArray<ObjectSchemaForFields<TFields>>>
      : z.ZodArray<ObjectSchemaForFields<TFields>>
    : undefined;
type BlocksHaveSchemaLessChild<TBlocks extends Record<string, BlockDefinitionOptions>> = {
  [TSlug in keyof TBlocks]: SchemaLessKey<TBlocks[TSlug]["fields"]> extends never ? never : TSlug
}[keyof TBlocks];
type BlockMemberShape<TSlug extends string, TFields extends EntityFieldMap> = {
  blockType: z.ZodLiteral<TSlug>
  id: z.ZodOptional<z.ZodString>
  blockName: z.ZodOptional<z.ZodNullable<z.ZodString>>
} & {
  [TKey in keyof TFields]: CompositeChildZodSchema<TFields[TKey]>
};
type BlockMemberSchema<TSlug extends string, TFields extends EntityFieldMap> = z.ZodObject<
  BlockMemberShape<TSlug, TFields>
>;
type BlockUnionOutput<TBlocks extends Record<string, BlockDefinitionOptions>> = {
  [TSlug in keyof TBlocks & string]: z.infer<BlockMemberSchema<TSlug, TBlocks[TSlug]["fields"]>>
}[keyof TBlocks & string];
type BlockUnionInput<TBlocks extends Record<string, BlockDefinitionOptions>> = {
  [TSlug in keyof TBlocks & string]: z.input<BlockMemberSchema<TSlug, TBlocks[TSlug]["fields"]>>
}[keyof TBlocks & string];
type BlocksCanonicalSchema<
  TBlocks extends Record<string, BlockDefinitionOptions>,
  TNullable extends boolean
> = BlocksHaveSchemaLessChild<TBlocks> extends never
  ? TNullable extends true
    ? z.ZodNullable<z.ZodArray<z.ZodType<BlockUnionOutput<TBlocks>, BlockUnionInput<TBlocks>>>>
    : z.ZodArray<z.ZodType<BlockUnionOutput<TBlocks>, BlockUnionInput<TBlocks>>>
  : undefined;

export interface GroupFieldDefinition<
  TFields extends EntityFieldMap,
  TNullable extends boolean,
  TRequired extends boolean = boolean
> extends FieldDefinition<"group", GroupCanonicalSchema<TFields, TNullable>, NamedGroupField, TRequired> {
  readonly "~container"?: { fields: TFields, nullable: TNullable }
}

export interface ArrayFieldDefinition<
  TFields extends EntityFieldMap,
  TNullable extends boolean,
  TRequired extends boolean = boolean
> extends FieldDefinition<"array", ArrayCanonicalSchema<TFields, TNullable>, ArrayField, TRequired> {
  readonly "~container"?: { fields: TFields, nullable: TNullable }
}

export interface BlocksFieldDefinition<
  TBlocks extends Record<string, BlockDefinitionOptions>,
  TNullable extends boolean,
  TRequired extends boolean = boolean
> extends FieldDefinition<"blocks", BlocksCanonicalSchema<TBlocks, TNullable>, BlocksField, TRequired> {
  readonly "~container"?: { blocks: TBlocks, nullable: TNullable }
}

type BindFields<TFields extends EntityFieldMap, TRelationshipIdSchema extends AnyCanonicalSchema> = {
  readonly [TKey in keyof TFields]: BindField<TFields[TKey], TRelationshipIdSchema>
};
type BindBlocks<
  TBlocks extends Record<string, BlockDefinitionOptions>,
  TRelationshipIdSchema extends AnyCanonicalSchema
> = {
  [TSlug in keyof TBlocks]: { fields: BindFields<TBlocks[TSlug]["fields"], TRelationshipIdSchema> }
};
type BindField<TField extends AnyFieldDefinition, TRelationshipIdSchema extends AnyCanonicalSchema>
  = TField extends RelationshipFieldDefinition<
    infer TKind,
    infer TRelationTo,
    infer THasMany,
    infer TNullable,
    infer TIdSchema,
    infer TPayloadField,
    infer TRequired,
    infer _TEntityIdSchema
  >
    ? RelationshipFieldDefinition<
      TKind,
      TRelationTo,
      THasMany,
      TNullable,
      TIdSchema,
      TPayloadField,
      TRequired,
      TRelationshipIdSchema
    >
    // A definition typed as a plain `FieldDefinition` does not name its fields, so its type stays as it is.
    : "~container" extends keyof TField
      ? BindContainer<TField, TRelationshipIdSchema>
      : TField;
type BindContainer<TField extends AnyFieldDefinition, TRelationshipIdSchema extends AnyCanonicalSchema>
  = TField extends GroupFieldDefinition<infer TFields, infer TNullable, infer TRequired>
    ? GroupFieldDefinition<BindFields<TFields, TRelationshipIdSchema>, TNullable, TRequired>
    : TField extends ArrayFieldDefinition<infer TFields, infer TNullable, infer TRequired>
      ? ArrayFieldDefinition<BindFields<TFields, TRelationshipIdSchema>, TNullable, TRequired>
      : TField extends BlocksFieldDefinition<infer TBlocks, infer TNullable, infer TRequired>
        ? BlocksFieldDefinition<BindBlocks<TBlocks, TRelationshipIdSchema>, TNullable, TRequired>
        : TField;

/**
 * Identity, not assignability: a branded ID schema is assignable to the default one and must still be bound.
 * Known limit: a schema of your own with the exact type of the default one counts as the default here, but not at run time.
 * That shows only when the fields come from an entity that already bound another ID schema.
 */
type IsDefaultIdSchema<TIdSchema>
  = (<T>() => T extends TIdSchema ? 1 : 2) extends (<T>() => T extends DefaultIdSchema ? 1 : 2) ? true : false;

/** The fields of an entity after `relationshipIdSchema` reached each relationship, nested ones included. */
export type BindRelationshipSchemas<
  TFields extends EntityFieldMap,
  TRelationshipIdSchema extends AnyCanonicalSchema
> = IsDefaultIdSchema<TRelationshipIdSchema> extends true
  ? Readonly<TFields>
  : BindFields<TFields, TRelationshipIdSchema>;

export type UploadFieldOptions<
  TRelationTo extends string | readonly string[],
  THasMany extends boolean = false,
  TNullable extends boolean = false,
  TIdSchema extends AnyCanonicalSchema | undefined = undefined,
  TRequired extends boolean = false
> = Omit<RelationshipFieldOptions<TRelationTo, THasMany, TNullable, TIdSchema, TRequired>, "payload"> & { payload?: NativePayloadExtras<UploadField, "hasMany" | "relationTo"> };

export interface GroupFieldOptions<
  TFields extends EntityFieldMap,
  TNullable extends boolean = false,
  TRequired extends boolean = false
> {
  fields: TFields
  required?: TRequired
  nullable?: TNullable
  defaultValue?: unknown
  dynamicDefaultValue?: DynamicDefaultValue<unknown>
  payload?: NativePayloadExtras<NamedGroupField, "fields">
}

export interface ArrayFieldOptions<
  TFields extends EntityFieldMap,
  TNullable extends boolean = false,
  TRequired extends boolean = false
> {
  fields: TFields
  required?: TRequired
  nullable?: TNullable
  minRows?: number
  maxRows?: number
  defaultValue?: unknown
  dynamicDefaultValue?: DynamicDefaultValue<unknown>
  payload?: NativePayloadExtras<ArrayField, "fields" | "maxRows" | "minRows">
}

export interface BlockDefinitionOptions<TFields extends EntityFieldMap = EntityFieldMap> {
  fields: TFields
  payload?: NativePayloadExtras<Block, "fields" | "slug">
}

export interface BlocksFieldOptions<
  TBlocks extends Record<string, BlockDefinitionOptions> = Record<string, BlockDefinitionOptions>,
  TNullable extends boolean = false,
  TRequired extends boolean = false
> {
  blocks: TBlocks
  required?: TRequired
  nullable?: TNullable
  minRows?: number
  maxRows?: number
  defaultValue?: unknown
  dynamicDefaultValue?: DynamicDefaultValue<unknown>
  payload?: NativePayloadExtras<BlocksField, "blockReferences" | "blocks" | "maxRows" | "minRows">
}

export interface RichTextFieldOptions<
  TSchema extends AnyCanonicalSchema,
  TNullable extends boolean = false,
  TRequired extends boolean = false
> {
  schema: TSchema
  required?: TRequired
  nullable?: TNullable
  defaultValue?: MaybeNullable<z.input<TSchema>, TNullable>
  dynamicDefaultValue?: DynamicDefaultValue<MaybeNullable<z.input<TSchema>, TNullable>>
  payload?: NativePayloadExtras<RichTextField>
}

type RelationshipValueForOptions<
  TRelationTo,
  THasMany extends boolean,
  TIdSchema extends AnyCanonicalSchema | undefined
> = TRelationTo extends readonly string[]
  ? THasMany extends true
    ? Array<{
      relationTo: TRelationTo[number]
      value: TIdSchema extends AnyCanonicalSchema ? z.input<TIdSchema> : string | number
    }>
    : {
      relationTo: TRelationTo[number]
      value: TIdSchema extends AnyCanonicalSchema ? z.input<TIdSchema> : string | number
    }
  : THasMany extends true
    ? Array<TIdSchema extends AnyCanonicalSchema ? z.input<TIdSchema> : string | number>
    : TIdSchema extends AnyCanonicalSchema ? z.input<TIdSchema> : string | number;

export type NativePayloadInput = PayloadDataField extends infer F
  ? F extends unknown ? Omit<F, "defaultValue" | "name"> : never
  : never;

export interface NativeFieldOptions<
  TPayloadField extends NativePayloadInput | PayloadDataField = PayloadDataField,
  TSchema extends AnyCanonicalSchema | undefined = undefined
> {
  payload: (TPayloadField extends PayloadDataField
    ? Omit<TPayloadField, "defaultValue" | "name">
    : TPayloadField) & { name?: never; defaultValue?: never }
  schema?: TSchema
  defaultValue?: TSchema extends AnyCanonicalSchema ? z.input<TSchema> : never
  dynamicDefaultValue?: Extract<DefaultValue, (...args: never[]) => unknown>
}

export interface EntityInspectionField {
  kind: string
  payloadType: string
  requiredInPayload: boolean
  nullableInSchema: boolean
  hasSchema: boolean
  relationTo?: readonly string[]
  hasMany?: boolean
  currency?: string
  nested?: EntityInspectionFieldMap
  /** Fields of each block of a blocks field, by block slug. */
  blocks?: Record<string, EntityInspectionFieldMap>
  blockingFieldPath?: string
}

export type EntityInspectionFieldMap = Record<string, EntityInspectionField>;
export interface EntityInspection { name: string, fields: EntityInspectionFieldMap }

export type CanonicalSchemaMap<TFields extends EntityFieldMap> = {
  readonly [TKey in keyof TFields as TFields[TKey]["schema"] extends AnyCanonicalSchema ? TKey : never]:
  Extract<TFields[TKey]["schema"], AnyCanonicalSchema>
};

type SelectedKey<TKeys extends readonly PropertyKey[]> = TKeys[number];
type ArrayItem<TValue> = TValue extends readonly (infer TItem)[] ? TItem : never;
export type IsFieldRequired<TField> = TField extends FieldDefinition<
  string,
  AnyCanonicalSchema | undefined,
  PayloadDataField,
  infer TReq
>
  ? 0 extends 1 & TReq
    ? false
    : [TReq] extends [true]
      ? true
      : false
  : false;

type PickerSchema<
  TSchema extends AnyCanonicalSchema,
  TKey extends PropertyKey,
  TOptional,
  TRequired,
  TField = unknown
> = TKey extends ArrayItem<TRequired>
  ? TSchema
  : TOptional extends "all"
    ? z.ZodOptional<TSchema>
    : TOptional extends "auto"
      ? IsFieldRequired<TField> extends true
        ? TSchema
        : z.ZodOptional<TSchema>
      : TKey extends ArrayItem<TOptional>
        ? z.ZodOptional<TSchema>
        : TSchema;

export type ZodObjectForPickedFields<
  TFields extends EntityFieldMap,
  TKeys extends readonly (keyof CanonicalSchemaMap<TFields>)[],
  TOptional = undefined,
  TRequired = undefined
> = z.ZodObject<{
  [TKey in SelectedKey<TKeys>]: PickerSchema<
    Extract<CanonicalSchemaMap<TFields>[TKey], AnyCanonicalSchema>,
    TKey,
    TOptional,
    TRequired,
    TFields[TKey]
  >
}>;

export interface SchemaPickOptions<
  TKey extends PropertyKey,
  TOptional = readonly TKey[] | "all" | "auto",
  TRequired = readonly TKey[]
> {
  optional?: TOptional
  required?: TRequired
  strict?: boolean
}

export interface EntitySchemaPicker<TFields extends EntityFieldMap> {
  <
    const TKeys extends readonly (keyof CanonicalSchemaMap<TFields>)[],
    const TOptional extends readonly SelectedKey<TKeys>[] | "all" | "auto" | undefined = undefined,
    const TRequired extends readonly SelectedKey<TKeys>[] | undefined = undefined
  >(
    keys: TKeys,
    options?: SchemaPickOptions<SelectedKey<TKeys>, TOptional, TRequired>,
  ): ZodObjectForPickedFields<TFields, TKeys, TOptional, TRequired>
}

export interface EntitySchemaContext<TFields extends EntityFieldMap> {
  readonly fields: CanonicalSchemaMap<TFields>
  readonly pick: EntitySchemaPicker<TFields>
}

export interface EntityPayloadFacade<TFields extends EntityFieldMap> {
  all(): Field[]
  field<TKey extends keyof TFields>(key: TKey): Field
  pick<const TKeys extends readonly (keyof TFields)[]>(keys: TKeys): Field[]
}

export interface EntityDefinition<
  TName extends string,
  TFields extends EntityFieldMap,
  TIdSchema extends AnyCanonicalSchema
> {
  readonly name: TName
  readonly idSchema: TIdSchema
  readonly fields: TFields
  schema<TSchema extends AnyCanonicalSchema>(factory: (context: EntitySchemaContext<TFields>) => TSchema): TSchema
  inspect(): EntityInspection
}

export interface DefineEntityOptions<
  TName extends string,
  TFields extends EntityFieldMap,
  TIdSchema extends AnyCanonicalSchema,
  TRelationshipIdSchema extends AnyCanonicalSchema
> {
  name: TName
  fields: TFields
  idSchema?: TIdSchema
  relationshipIdSchema?: TRelationshipIdSchema
}

export type InferEntityField<TField extends FieldDefinition<string, AnyCanonicalSchema, PayloadDataField>>
  = z.infer<TField["schema"]>;

// Without `schema`: TypeScript cannot compare its generic types with those of a second installed copy.
export type InferEntityFields<
  TEntity extends Omit<EntityDefinition<string, EntityFieldMap, AnyCanonicalSchema>, "schema">
> = {
  [TKey in keyof TEntity["fields"]]: TEntity["fields"][TKey]["schema"] extends AnyCanonicalSchema
    ? z.infer<TEntity["fields"][TKey]["schema"]>
    : never
};
