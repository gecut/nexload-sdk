import type { z } from "zod";

import { defineEntity } from "@nexload-sdk/payload-schema";

import { schemaFields } from "../../src/schema/index.js";

const customer = defineEntity({
  name: "Customer",
  fields: {
    mobile: schemaFields.iranMobile(),
    note: schemaFields.ltrText({ nullable: true }),
    price: schemaFields.money({ currency: "IRT" }),
    birthDate: schemaFields.jalaliDate({ nullable: true }),
    ...schemaFields.slug({ source: "mobile" }),
  },
});
const schema = customer.schema(({ pick }) => pick(["mobile", "note", "price", "birthDate", "slug", "slugLock"]));

type Input = z.input<typeof schema>;

const input: Input = { mobile: "09123456789", note: null, price: 1000, birthDate: "2026-12-30T00:00:00.000Z", slug: "a", slugLock: true };
const output: z.output<typeof schema> = input;

// @ts-expect-error a mobile number is text
const mobile: Input["mobile"] = 9_123_456_789;
// @ts-expect-error a required field takes no null
const requiredMobile: Input["mobile"] = null;
// @ts-expect-error a price is a number
const price: Input["price"] = "1000";
// @ts-expect-error a date is an ISO text
const birthDate: Input["birthDate"] = new Date();
// @ts-expect-error the lock is a boolean
const slugLock: Input["slugLock"] = "true";

void [output, mobile, requiredMobile, price, birthDate, slugLock];
