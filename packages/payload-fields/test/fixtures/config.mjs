import { setImmediate } from "node:timers/promises";

import { buildConfig } from "payload";

import {
  iranAddressField,
  iranMobileField,
  jalaliDateField,
  jalaliDateRangeField,
  ltrTextField,
  moneyField,
  nationalCodeField,
  payloadFieldsPlugin,
  searchKeyField,
  slugField,
  sortOrderField,
  withJalaliDates,
} from "../../dist/index.js";

const never = { admin: { condition: () => false } };

/** The parts of a config that a case needs. Each name is a database of its own, because a plugin or a locale list would change the result of another case. */
const fixtures = {
  customers: () => ({
    collections: [
      {
        slug: "customers",
        fields: [
          { name: "title", type: "text" },
          ...slugField({
            source: "title",
            overrides: {
              slug: { localized: true },
              lock: { localized: true },
            },
          }),
          iranMobileField(),
          nationalCodeField(),
          moneyField({ name: "credit", currency: "IRT" }),
          jalaliDateField({ name: "birthDate" }),
          iranAddressField({ recipient: false }),
          sortOrderField(),
        ],
      },
      {
        slug: "notes",
        versions: { drafts: { validate: true } },
        fields: [
          { name: "title", type: "text" },
          moneyField({ name: "credit", currency: "IRT" }),
          jalaliDateField({ name: "birthDate" }),
        ],
      },
    ],
    localization: {
      defaultLocale: "fa",
      locales: ["fa", "en"],
    },
    plugins: [payloadFieldsPlugin()],
  }),
  unreadable: () => {
    const versions = { drafts: { autosave: true } };
    const day = () => jalaliDateField({ name: "day", label: { fa: "روز", en: "Day" } });
    const price = () => moneyField({ name: "price", currency: "IRT" });
    const values = () => [
      day(),
      price(),
      { name: "group", type: "group", fields: [day(), price()] },
      { name: "rows", type: "array", fields: [day(), price()] },
    ];

    // The money refusal must not depend on the plugin, so this config has none.
    return {
      collections: [
        { slug: "articles", versions, fields: [{ name: "title", type: "text" }, ...values()] },
        {
          slug: "labels",
          versions,
          fields: [
            ...values(),
            { type: "tabs", tabs: [{ name: "sale", label: "Summer sale", fields: [{ type: "row", fields: [price()] }] }] },
            { name: "layout", type: "blocks", blocks: [{ slug: "offer", labels: { singular: "Special offer", plural: "Offers" }, fields: [price()] }] },
            { name: "plain", type: "array", label: false, fields: [price()] },
          ],
        },
        { slug: "hidden-days", fields: [jalaliDateField({ name: "day", overrides: never })] },
        { slug: "hidden-prices", fields: [moneyField({ name: "price", currency: "IRT", overrides: never })] },
        { slug: "hidden-groups", fields: [{ name: "group", type: "group", ...never, fields: [day()] }] },
      ],
      globals: [{ slug: "settings", versions, fields: values() }],
    };
  },
  untouched: () => {
    const price = () => moneyField({ name: "price", currency: "IRT" });

    return {
      collections: [
        {
          slug: "articles",
          trash: true,
          versions: { drafts: true },
          fields: [
            { name: "title", type: "text" },
            price(),
            { name: "group", type: "group", fields: [price()] },
            { name: "rows", type: "array", fields: [price()] },
          ],
        },
        {
          slug: "offers",
          versions: { drafts: true },
          fields: [
            { name: "note", type: "text" },
            jalaliDateField({ name: "day", overrides: { localized: true } }),
            jalaliDateField({ name: "end" }),
          ],
        },
        ...[
          ["prices", moneyField({ name: "price", currency: "IRT", overrides: { localized: true } })],
          ["numbers", { name: "price", type: "number", localized: true }],
        ].map(([slug, field]) => ({ slug, versions: { drafts: true }, fields: [{ name: "note", type: "text" }, field] })),
      ],
      globals: [
        ["price-list", moneyField({ name: "price", currency: "IRT", overrides: { localized: true } })],
        ["number-list", { name: "price", type: "number", localized: true }],
      ].map(([slug, field]) => ({ slug, versions: { drafts: true }, fields: [{ name: "note", type: "text" }, field] })),
      localization: { defaultLocale: "fa", locales: ["fa", "en"] },
    };
  },
  slugLock: () => ({
    collections: [
      { slug: "tags", fields: [{ name: "title", type: "text" }, ...slugField()] },
      {
        slug: "articles",
        versions: { drafts: true },
        fields: [
          { name: "title", type: "text", localized: true },
          ...slugField({ overrides: { slug: { localized: true }, lock: { localized: true, disableDuplicate: true } } }),
        ],
      },
    ],
    localization: { defaultLocale: "fa", locales: ["fa", "en"], fallback: true },
  }),
  moneyText: () => {
    const fields = () => [
      { name: "title", type: "text" },
      moneyField({ name: "price", currency: "IRT" }),
      { type: "group", label: "Delivery", fields: [moneyField({ name: "fee", currency: "IRT" })] },
      { name: "layout", type: "blocks", blocks: [{ slug: "offer", fields: [moneyField({ name: "price", currency: "IRT" })] }] },
    ];

    return {
      collections: [{ slug: "orders", versions: { drafts: true }, fields: fields() }],
      globals: [{ slug: "delivery", versions: { drafts: true }, fields: fields() }],
      plugins: [payloadFieldsPlugin()],
    };
  },
  dateText: () => {
    const fields = () => [
      jalaliDateField({ name: "day", max: "1404/07/02" }),
      jalaliDateField({ name: "month", pickerAppearance: "monthOnly" }),
      jalaliDateField({ name: "moment", pickerAppearance: "dayAndTime", timeZone: "America/New_York" }),
      jalaliDateRangeField({ pickerAppearance: "dayAndTime" }),
    ];

    return {
      collections: [{ slug: "events", versions: { drafts: true }, fields: fields() }],
      globals: [{ slug: "season", versions: { drafts: true }, fields: fields() }],
    };
  },
  slugLookup: () => ({
    collections: [{
      slug: "posts",
      trash: true,
      versions: { drafts: true },
      // One case saves through REST, where nobody is signed in.
      access: { update: () => true },
      fields: [{ name: "title", type: "text" }, { name: "stock", type: "number" }, ...slugField()],
    }],
  }),
  slugLocales: () => {
    const title = { name: "title", type: "text", localized: true };
    const localizedSlug = (options) => slugField({ ...options, overrides: { slug: { localized: true }, lock: { localized: true } } });
    // Some cases save through REST, where nobody is signed in.
    const access = { create: () => true, delete: () => true, read: () => true, update: () => true };
    const autosave = { drafts: { autosave: true } };

    return {
      collections: [
        {
          slug: "books",
          access,
          fields: [
            title,
            { name: "sku", type: "text" },
            ...localizedSlug(),
            iranMobileField({ overrides: { localized: true } }),
            searchKeyField({ name: "searchKey", sources: ["title", "sku"] }),
            searchKeyField({ name: "ownKey", sources: ["title", "sku"], localized: true }),
          ],
        },
        { slug: "pages", fields: [{ name: "meta", type: "group", fields: [title] }, ...slugField({ source: "meta.title" })] },
        { slug: "news", access, trash: true, versions: autosave, fields: [title, { name: "stock", type: "number" }, ...localizedSlug()] },
        { slug: "drafts", access, versions: autosave, fields: [{ name: "title", type: "text" }, { name: "stock", type: "number" }, ...slugField()] },
        { slug: "fixed", versions: autosave, fields: [{ name: "stock", type: "number" }, title, ...localizedSlug({ regenerateOnSourceChange: false })] },
        { slug: "boxes", fields: [{ name: "box", type: "group", localized: true, fields: [{ name: "title", type: "text" }, iranMobileField(), searchKeyField({ name: "searchKey", sources: ["title"] })] }] },
        // Hooks that return a copy of the data, as many projects write them. One of them can also set the slug.
        {
          slug: "seeds",
          versions: { drafts: true },
          hooks: {
            beforeValidate: [({ data }) => ({ ...data })],
            beforeChange: [({ data }) => ({ ...data, ...(data.note === "rename" ? { slug: "renamed", note: null } : {}) })],
          },
          fields: [title, { name: "note", type: "text" }, ...localizedSlug()],
        },
        {
          slug: "coded",
          fields: [
            { name: "title", type: "text" },
            { name: "code", type: "text" },
            // A slow hook of another field, which runs beside the ones of the slugs.
            { name: "note", type: "text", hooks: { beforeChange: [({ context, value }) => (value === "wait" ? context.wait() : value)] } },
            ...slugField(),
            ...slugField({ name: "short", source: "code" }),
          ],
        },
        {
          slug: "echoes",
          versions: { drafts: true },
          hooks: {
            beforeValidate: [({ data }) => ({ ...data })],
            afterChange: [async ({ doc, operation, req }) => {
              if (operation === "create") await req.payload.update({ collection: "echoes", id: doc.id, data: { note: "saved" }, req });
            }],
          },
          fields: [{ name: "title", type: "text" }, { name: "note", type: "text" }, ...slugField()],
        },
        {
          slug: "rows",
          fields: [
            { name: "title", type: "text" },
            { name: "part", type: "group", fields: [...slugField({ source: "part.title" })] },
          ],
        },
      ],
      localization: { defaultLocale: "fa", locales: ["fa", "en"], fallback: true },
    };
  },
  copies: () => {
    const fields = () => [iranMobileField({ unique: true }), ltrTextField({ name: "code", unique: true })];

    return {
      collections: [
        { slug: "customers", fields: fields() },
        { slug: "leads", versions: { drafts: true }, fields: fields() },
        { slug: "accounts", fields: [iranMobileField({ unique: true, required: true })] },
      ],
    };
  },
  dateFilter: () => ({
    collections: [
      { slug: "events", fields: withJalaliDates([{ name: "at", type: "date", admin: { date: { pickerAppearance: "dayAndTime" } } }, { name: "day", type: "date" }]) },
      {
        slug: "visits",
        fields: withJalaliDates([
          { name: "day", type: "date" },
          { name: "own", type: "date", admin: { date: { pickerAppearance: "dayAndTime" } } },
        ], { field: ({ name }) => (name === "own" ? { pickerAppearance: "dayOnly" } : undefined) }),
      },
    ],
    plugins: [payloadFieldsPlugin({ jalaliDates: true })],
  }),
  searchKey: () => ({
    collections: [
      {
        slug: "products",
        fields: [
          { name: "title", type: "text" },
          { name: "sku", type: "text" },
          { name: "note", type: "text" },
          searchKeyField({ name: "searchKey", sources: ["title", "sku"] }),
        ],
      },
      {
        slug: "grouped-products",
        fields: [
          { name: "title", type: "text" },
          {
            name: "meta",
            type: "group",
            fields: [
              { name: "title", type: "text" },
              { name: "sku", type: "text" },
              { name: "note", type: "text" },
              searchKeyField({ name: "searchKey", sources: ["title", "sku"] }),
            ],
          },
        ],
      },
      {
        slug: "manuals",
        fields: [{ name: "title", type: "text" }, searchKeyField({ name: "searchKey", sources: ["title"], index: false })],
      },
    ],
  }),
};

/**
 * Call this before a boot. The schema push prints a spinner whose first characters are not ASCII. When the test runner
 * reads them in one piece with a test result, it takes them for the next result and fails the file. A plain line
 * between them prevents that. The runner sends a result before the next immediate, so the line comes after it.
 */
export async function separateBootOutput() {
  await setImmediate();
  process.stdout.write("Booting the payload-fields fixture\n");
}

/** The config of one fixture with the database of the caller. */
export async function fieldsConfig(name, { db }) {
  return buildConfig({
    ...fixtures[name](),
    db,
    secret: "test-secret-must-be-at-least-32-chars-long!",
    typescript: { autoGenerate: false },
  });
}
