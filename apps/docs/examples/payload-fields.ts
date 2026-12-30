import {
  iranAddressField,
  iranMobileField,
  jalaliDateField,
  jalaliDateRangeField,
  moneyField,
  payloadFieldsPlugin,
  slugField,
  withJalaliDates,
} from "@nexload-sdk/payload-fields";
import { searchKeyField } from "@nexload-sdk/payload-fields/search";
import { schemaFields } from "@nexload-sdk/payload-fields/schema";

export const fields = [
  { name: "title", type: "text" as const },
  ...slugField({ source: "title" }),
  jalaliDateField({ name: "publishedAt", min: "1404/01/01" }),
  jalaliDateRangeField({ start: "startsAt", end: "endsAt" }),
  moneyField({ name: "price", currency: "IRT", minMinorUnits: 0 }),
  iranMobileField({ name: "contactMobile" }),
  iranAddressField({ recipient: true }),
  searchKeyField({ name: "searchKey", sources: ["title"], index: false }),
];

/** Dates that the project already has. */
export const eventFields = withJalaliDates([{ name: "opensAt", type: "date" }], {
  field: () => ({ pickerAppearance: "dayAndTime" }),
});

/** Reads money text and gives every date of the config the Jalali components. */
export const fieldsPlugin = payloadFieldsPlugin({
  jalaliDates: { display: { digits: "persian" }, field: ({ name }) => (name === "importedAt" ? false : undefined) },
});

export const mobileSchema = schemaFields.iranMobile();
