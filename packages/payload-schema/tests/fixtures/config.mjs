import { buildConfig } from "payload";
import * as z from "zod";

import { defineEntity, field } from "../../dist/index.js";
import { payloadFields } from "../../dist/payload/index.js";
import { createPostCollection } from "./regression.mjs";

const categoryEntity = defineEntity({
  name: "Category",
  fields: {
    title: field.text({ required: true, trim: true }),
  },
});

const mediaEntity = defineEntity({
  name: "Media",
  fields: { alt: field.text({ trim: true }) },
});

const productEntity = defineEntity({
  name: "Product",
  fields: {
    title: field.text({ required: true, trim: true }),
    slug: field.slug({ required: true }),
    inventory: field.number({ integer: true, safe: true, defaultValue: 0 }),
    category: field.relationship({ relationTo: "categories" }),
    cover: field.upload({ relationTo: "media" }),
    gallery: field.array({
      minRows: 1,
      fields: {
        alt: field.text({ required: true, trim: true, minLength: 2 }),
      },
    }),
  },
});

const lowercase = /^[a-z]+$/u;

const noteFields = {
  title: field.text({ required: true }),
  code: field.text({ pattern: /^\d{10}$/u }),
  at: field.date(),
  rows: field.array({ fields: { label: field.text({ pattern: lowercase }) } }),
  meta: field.group({ fields: { note: field.text({ pattern: lowercase }) } }),
  stamp: field.native({
    payload: { type: "text" },
    schema: z.string().transform((value) => (value.startsWith("h:") ? value : `h:${value}`)),
  }),
};

const orderLines = field.array({ fields: { sku: field.text({ required: true }) } });

/** An array in an array, in a group and in a block. */
export const orderEntity = defineEntity({
  name: "Order",
  fields: {
    rows: field.array({ fields: { label: field.text({ required: true }), lines: orderLines } }),
    meta: field.group({ fields: { lines: orderLines } }),
    layout: field.blocks({ blocks: { hero: { fields: { lines: orderLines } } } }),
  },
});

const compile = (name, fields) => payloadFields(defineEntity({ name, fields })).all();

function createNoteCollections() {
  return [
    {
      slug: "notes",
      trash: true,
      versions: { drafts: { autosave: true } },
      fields: compile("Note", noteFields),
    },
    {
      slug: "strict-notes",
      versions: { drafts: { validate: true } },
      fields: compile("StrictNote", noteFields),
    },
    {
      // Without versions, so an update reads the row itself and not the latest version.
      slug: "records",
      trash: true,
      fields: [
        ...compile("Record", { ...noteFields, code: field.text({ pattern: /^\d{10}$/u, payload: { unique: true } }) }),
        { name: "nickname", type: "text", maxLength: 3 },
      ],
    },
    {
      slug: "events",
      fields: compile("Event", {
        startsAt: field.date({ dynamicDefaultValue: () => new Date(0) }),
        endsAt: field.date({ dynamicDefaultValue: () => "garbage" }),
      }),
    },
    { slug: "orders", fields: payloadFields(orderEntity).all() },
  ];
}

export async function createFixtureConfig({ databaseAdapter, generatedTypesPath, uploadDirectory }) {
  return buildConfig({
    secret: "payload-schema-integration-secret-000000000000",
    db: databaseAdapter,
    collections: [
      { slug: "categories", fields: payloadFields(categoryEntity).all() },
      { slug: "media", upload: { staticDir: uploadDirectory }, fields: payloadFields(mediaEntity).all() },
      { slug: "products", fields: payloadFields(productEntity).all() },
      createPostCollection(),
      ...createNoteCollections(),
    ],
    globals: [{ slug: "banner", versions: { drafts: true }, fields: compile("Banner", noteFields) }],
    typescript: { autoGenerate: false, outputFile: generatedTypesPath },
  });
}
