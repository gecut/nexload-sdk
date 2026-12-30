import * as z from "zod";

// `dist` and `src` declare the same types in two places, as two installed copies of the package do.
import * as other from "../../dist/index.js";
import { payloadFields as otherPayloadFields } from "../../dist/payload/index.js";
import { defineEntity, field, type InferEntityFields, isPayloadSchemaError } from "../../src/index.js";
import { payloadFields } from "../../src/payload/index.js";

type Exact<TLeft, TRight>
  = (<T>() => T extends TLeft ? 1 : 2) extends (<T>() => T extends TRight ? 1 : 2) ? true : false;

const otherFields = {
  title: other.field.text({ required: true }),
  owner: other.field.relationship({ relationTo: "users", required: true }),
  seo: other.field.group({
    required: true, fields: { author: other.field.relationship({ relationTo: "users", required: true }) },
  }),
};
const otherEntity = other.defineEntity({ name: "Other", relationshipIdSchema: z.uuid(), fields: otherFields });

payloadFields(otherEntity).pick(["title", "owner"]);
// @ts-expect-error The keys of an entity of another copy stay closed.
payloadFields(otherEntity).field("missing");

const mixed = defineEntity({
  name: "Mixed", relationshipIdSchema: z.number(), fields: { ...otherFields, own: field.text() },
});
otherPayloadFields(mixed).all();

const ownerId: Exact<z.infer<typeof mixed.fields.owner.schema>, number> = true;
const nested: Exact<z.infer<typeof mixed.fields.seo.schema>, { author: number }> = true;
void [ownerId, nested];

const otherValues: Exact<InferEntityFields<typeof otherEntity>["seo"], { author: string }> = true;
void otherValues;

// @ts-expect-error An object with only a name and fields is not an entity.
payloadFields({ name: "Plain", fields: otherFields });

const error: unknown = undefined;

if (isPayloadSchemaError(error, "UNKNOWN_FIELD") && other.isPayloadSchemaError(error, "UNKNOWN_FIELD")) {
  const { availableFields }: { availableFields: string[] } = error.data;
  void availableFields;
}
