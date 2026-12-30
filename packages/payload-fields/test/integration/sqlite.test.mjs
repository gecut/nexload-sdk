import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { setImmediate } from "node:timers/promises";

import { sqliteAdapter } from "@payloadcms/db-sqlite";
import { buildConfig, getPayload, ValidationError } from "payload";

import {
  iranAddressField,
  iranMobileField,
  jalaliDateField,
  jalaliDateRangeField,
  moneyField,
  nationalCodeField,
  payloadFieldsPlugin,
  slugField,
  sortOrderField,
  UNREADABLE_ENTRY,
  withJalaliDates,
} from "../../dist/index.js";
import { importAdmin } from "../admin-harness.mjs";

/**
 * Call this before a boot. The schema push prints a spinner whose first characters are not ASCII. When the test runner
 * reads them in one piece with a test result, it takes them for the next result and fails the file. A plain line
 * between them prevents that. The runner sends a result before the next immediate, so the line comes after it.
 */
async function separateBootOutput() {
  await setImmediate();
  process.stdout.write("Booting the payload-fields fixture\n");
}

test("SQLite integration with payload-fields v4", async () => {
  const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), "payload-fields-sqlite-test-"));
  const dbPath = path.join(tempDir, "test.db");

  let payload;
  try {
    const config = await buildConfig({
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
      db: sqliteAdapter({
        client: {
          url: `file:${dbPath}`,
        },
      }),
      localization: {
        defaultLocale: "fa",
        locales: ["fa", "en"],
      },
      plugins: [payloadFieldsPlugin()],
      secret: "test-secret-must-be-at-least-32-chars-long!",
      typescript: { autoGenerate: false },
    });

    payload = await getPayload({ config });

    // 1. Canonical values stored
    // create with mobile: "+98 912 345 6789", nationalCode: "۰۴۹۹-۳۷۰-۸۹۹", credit: "۱۲۳٬۴۵۶", address.postalCode: "۱۹۹۱۹-۱۳۵۴۱"
    // -> stored "09123456789", "0499370899", 123456, "1991913541"
    const doc1 = await payload.create({
      collection: "customers",
      data: {
        title: "مشتری اول",
        mobile: "+98 912 345 6789",
        nationalCode: "۰۴۹۹-۳۷۰-۸۹۹",
        credit: "۱۲۳٬۴۵۶",
        address: {
          postalCode: "۱۹۹۱۹-۱۳۵۴۱",
        },
      },
      locale: "fa",
    });

    assert.equal(doc1.mobile, "09123456789");
    assert.equal(doc1.nationalCode, "0499370899");
    assert.equal(doc1.credit, 123456);
    assert.equal(doc1.address?.postalCode, "1991913541");

    const fetched1 = await payload.findByID({
      collection: "customers",
      id: doc1.id,
      locale: "fa",
    });
    assert.equal(fetched1.mobile, "09123456789");
    assert.equal(fetched1.nationalCode, "0499370899");
    assert.equal(fetched1.credit, 123456);
    assert.equal(fetched1.address?.postalCode, "1991913541");

    // 2. nationalCode 1111111111 rejected with a ValidationError mentioning nationalCode
    await assert.rejects(
      async () => {
        await payload.create({
          collection: "customers",
          data: {
            title: "مشتری نامعتبر",
            nationalCode: "1111111111",
          },
          locale: "fa",
        });
      },
      (err) => {
        const isValidationErr =
          err instanceof ValidationError ||
          err?.name === "ValidationError" ||
          err?.data?.errors?.length > 0;
        assert.ok(isValidationErr, `Expected ValidationError, got: ${err?.name || err}`);
        assert.ok(
          err?.data?.errors?.some((e) => e.path === "nationalCode"),
          `ValidationError must have an error with path nationalCode, got: ${JSON.stringify(err?.data)}`,
        );
        return true;
      }
    );

    // 3. Localized slug collisions:
    // fa -> 'کتاب' and 'کتاب-2', en -> 'کتاب'
    const slugDocFa1 = await payload.create({
      collection: "customers",
      data: {
        title: "کتاب",
      },
      locale: "fa",
    });
    assert.equal(slugDocFa1.slug, "کتاب");

    const slugDocFa2 = await payload.create({
      collection: "customers",
      data: {
        title: "کتاب",
      },
      locale: "fa",
    });
    assert.equal(slugDocFa2.slug, "کتاب-2");

    const slugDocEn = await payload.create({
      collection: "customers",
      data: {
        title: "کتاب",
      },
      locale: "en",
    });
    assert.equal(slugDocEn.slug, "کتاب");

    // 4. v3-shaped values read back unchanged
    // birthDate: "2025-09-24T08:30:00.000Z", credit: 5000
    const v3Doc = await payload.create({
      collection: "customers",
      data: {
        title: "داده قدیمی",
        birthDate: "2025-09-24T08:30:00.000Z",
        credit: 5000,
      },
      locale: "fa",
    });
    assert.equal(v3Doc.birthDate, "2025-09-24T08:30:00.000Z");
    assert.equal(v3Doc.credit, 5000);

    const fetchedV3 = await payload.findByID({
      collection: "customers",
      id: v3Doc.id,
      locale: "fa",
    });
    assert.equal(fetchedV3.birthDate, "2025-09-24T08:30:00.000Z");
    assert.equal(fetchedV3.credit, 5000);

    // 5. Jalali string via API is converted, not stored as Gregorian 1404
    const jalaliDoc = await payload.create({
      collection: "customers",
      data: { title: "تاریخ جلالی", birthDate: "۱۴۰۴/۰۷/۰۲" },
      locale: "fa",
    });
    assert.equal(jalaliDoc.birthDate, "2025-09-24T08:30:00.000Z");

    // 6. Cleared optional unique text becomes null, not "" (no unique collision)
    const emptyA = await payload.create({ collection: "customers", data: { title: "خالی۱", mobile: "" }, locale: "fa" });
    const emptyB = await payload.create({ collection: "customers", data: { title: "خالی۲", mobile: "  " }, locale: "fa" });
    assert.equal(emptyA.mobile ?? null, null);
    assert.equal(emptyB.mobile ?? null, null);

    // 7. What the Admin fields send for a text they cannot read is refused, and the refusal names the field
    for (const target of [{ collection: "customers" }, { collection: "notes", draft: true }]) {
      for (const name of ["credit", "birthDate"]) {
        await assert.rejects(
          payload.create({ ...target, data: { title: "ناخوانا", [name]: UNREADABLE_ENTRY } }),
          (err) => {
            assert.deepEqual(err.data?.errors?.map((e) => e.path), [name], `${target.collection}: ${err}`);

            return true;
          },
        );
      }
    }
  } finally {
    await payload?.destroy();
    fs.rmSync(tempDir, { force: true, recursive: true });
  }
});

const never = { admin: { condition: () => false } };
const storedDate = "2025-09-24T08:30:00.000Z";
const refuses = (save, paths, message) => assert.rejects(save, (err) => {
  // Payload names the field in its answer only for an instance of its own class.
  assert.ok(err instanceof ValidationError, String(err));
  assert.equal(err.status, 400);
  assert.deepEqual(err.data.errors.map((error) => error.path), paths);
  if (message) assert.equal(err.data.errors[0].message, message);

  return true;
});

test("an unreadable date or amount is refused before it is stored, also where Payload skips validation", async (t) => {
  const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), "payload-fields-unreadable-test-"));
  const versions = { drafts: { autosave: true } };
  const day = () => jalaliDateField({ name: "day", label: { fa: "روز", en: "Day" } });
  const price = () => moneyField({ name: "price", currency: "IRT" });
  const values = () => [
    day(),
    price(),
    { name: "group", type: "group", fields: [day(), price()] },
    { name: "rows", type: "array", fields: [day(), price()] },
  ];

  await separateBootOutput();

  // The money refusal must not depend on the plugin, so this config has none.
  const payload = await getPayload({
    key: tempDir,
    config: await buildConfig({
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
      db: sqliteAdapter({ client: { url: `file:${path.join(tempDir, "test.db")}` } }),
      secret: "test-secret-must-be-at-least-32-chars-long!",
      typescript: { autoGenerate: false },
    }),
  });

  t.after(async () => {
    await payload.destroy();
    fs.rmSync(tempDir, { force: true, recursive: true });
  });

  const data = {
    title: "پیش‌نویس",
    day: storedDate,
    price: 5000,
    group: { day: storedDate, price: 1 },
    rows: [{ day: storedDate, price: 2 }, { day: storedDate, price: 3 }],
  };
  const { id } = await payload.create({ collection: "articles", data, draft: true });
  const save = (change) => payload.update({ collection: "articles", id, data: change, draft: true, autosave: true });
  const read = () => payload.findByID({ collection: "articles", id, draft: true });

  for (const [name, good] of [["day", "1404/07/03"], ["price", 7000]]) {
    await t.test(`an autosave with an unreadable ${name}`, async () => {
      const before = await read();
      const rows = (change) => [before.rows[0], { ...before.rows[1], ...change }];
      await refuses(save({ title: "نو", [name]: UNREADABLE_ENTRY }), [name]);
      await refuses(save({ group: { ...before.group, [name]: UNREADABLE_ENTRY } }), [`group.${name}`]);
      await refuses(save({ rows: rows({ [name]: UNREADABLE_ENTRY }) }), [`rows.1.${name}`]);
      assert.deepEqual(await read(), before);

      await refuses(payload.create({ collection: "articles", data: { [name]: UNREADABLE_ENTRY }, draft: true }), [name]);
      assert.equal((await payload.find({ collection: "articles", draft: true })).totalDocs, 1);

      const saved = await save({ [name]: good, rows: rows({ [name]: good }) });
      assert.equal(saved[name], name === "day" ? "2025-09-25T08:30:00.000Z" : good);
      assert.equal(saved.rows[1][name], saved[name]);
      await save(data);
    });

    await t.test(`a global with an unreadable ${name}`, async () => {
      const saveGlobal = (change) => payload.updateGlobal({ slug: "settings", data: change, draft: true, autosave: true });
      await refuses(saveGlobal({ [name]: UNREADABLE_ENTRY }), [name]);
      assert.equal((await payload.findGlobal({ slug: "settings", draft: true }))[name] ?? null, null);
      await saveGlobal({ [name]: good });
    });
  }

  await t.test("other dates that cannot be read back", async () => {
    for (const day of ["foo", "2025-13-45", new Date(NaN), true, {}]) await refuses(save({ day }), ["day"]);
    assert.equal((await save({ day: "" })).day, null);
    await save({ day: storedDate });
  });

  // Payload also skips the validation of a field whose condition fails, in every collection.
  await t.test("a hidden field in a collection without drafts", async () => {
    for (const [collection, change, field] of [
      ["hidden-days", { day: UNREADABLE_ENTRY }, "day"],
      ["hidden-prices", { price: UNREADABLE_ENTRY }, "price"],
      ["hidden-groups", { group: { day: UNREADABLE_ENTRY } }, "group.day"],
    ]) {
      await refuses(payload.create({ collection, data: change }), [field]);
      assert.equal((await payload.find({ collection })).totalDocs, 0);
    }
  });

  await t.test("an amount that an older version stored as NaN does not block other fields", async () => {
    const old = await payload.db.create({ collection: "hidden-prices", data: { price: Number.NaN } });
    const kept = await payload.update({ collection: "hidden-prices", id: old.id, data: {} });
    assert.ok(Number.isNaN(kept.price));
    assert.equal((await payload.update({ collection: "hidden-prices", id: old.id, data: { price: 9 } })).price, 9);
  });

  await t.test("the refusal names the field like Payload's own validation", async () => {
    const labels = [];
    for (const place of [
      (price) => ({ price }),
      (price) => ({ group: { price } }),
      (price) => ({ rows: [{ price: 1 }, { price }] }),
      (price) => ({ sale: { price } }),
      (price) => ({ layout: [{ blockType: "offer", price }] }),
      (price) => ({ plain: [{ price }] }),
    ]) {
      const error = (amount, draft) => payload.create({ collection: "labels", data: place(amount), draft }).then(assert.fail, (err) => err.data.errors[0]);
      const own = await error(UNREADABLE_ENTRY, true);
      const { label, path } = await error(-1, false);
      assert.deepEqual([own.label, own.path], [label, path]);
      labels.push(label);
    }
    assert.deepEqual(labels.slice(0, 3), ["Price", "Group > Price", "Rows 2 > Price"]);
    await assert.rejects(save({ day: UNREADABLE_ENTRY }), /: Day$/);
  });
});

test("a save that does not touch an old or a localized value is not refused", async (t) => {
  const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), "payload-fields-untouched-test-"));
  const price = () => moneyField({ name: "price", currency: "IRT" });

  await separateBootOutput();

  const payload = await getPayload({
    key: tempDir,
    config: await buildConfig({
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
      db: sqliteAdapter({ client: { url: `file:${path.join(tempDir, "test.db")}` } }),
      localization: { defaultLocale: "fa", locales: ["fa", "en"] },
      secret: "test-secret-must-be-at-least-32-chars-long!",
      typescript: { autoGenerate: false },
    }),
  });

  t.after(async () => {
    await payload.destroy();
    fs.rmSync(tempDir, { force: true, recursive: true });
  });

  await t.test("an amount that an older version stored as NaN", async (t) => {
    const collection = "articles";
    // Payload refuses to store it, so it goes in below the hooks.
    const createOld = () => payload.db.create({
      collection,
      data: { _status: "draft", title: "کهنه", price: NaN, group: { price: NaN }, rows: [{ id: `row-${Math.random()}`, price: NaN }] },
    });
    const amounts = (doc) => [doc.price, doc.group.price, doc.rows[0].price];

    await t.test("an update of another field", async () => {
      const { id } = await createOld();
      const saved = await payload.update({ collection, id, data: { title: "نو" }, draft: true });
      assert.equal(saved.title, "نو");
      assert.deepEqual(amounts(saved), [NaN, NaN, NaN]);
      await payload.update({ collection, where: { id: { equals: id } }, data: { title: "نوتر" }, draft: true })
        .then(({ errors }) => assert.deepEqual(errors, []));

      const row = { ...saved.rows[0], price: UNREADABLE_ENTRY };
      await refuses(payload.update({ collection, id, data: { rows: [saved.rows[0], { price: UNREADABLE_ENTRY }] }, draft: true }), ["rows.1.price"]);
      assert.deepEqual((await payload.update({ collection, id, data: { price: 1, group: { price: 2 }, rows: [{ ...row, price: 3 }] }, draft: true })).group, { price: 2 });
    });

    await t.test("a duplicate", async () => {
      const { id } = await createOld();
      assert.deepEqual(amounts(await payload.duplicate({ collection, id, draft: true })), [NaN, NaN, NaN]);
    });

    await t.test("the trash", async () => {
      const { id } = await createOld();
      const deletedAt = new Date().toISOString();
      assert.equal((await payload.update({ collection, id, data: { deletedAt } })).deletedAt, deletedAt);
    });
  });

  await t.test('a localized value with `locale: "all"`', async () => {
    const collection = "offers";
    const { id } = await payload.create({ collection, data: { day: storedDate, end: storedDate }, draft: true, locale: "fa" });
    await payload.update({ collection, id, data: { day: storedDate }, draft: true, locale: "en" });
    const save = (data) => payload.update({ collection, id, data, draft: true, locale: "all" });
    const read = () => payload.findByID({ collection, id, draft: true, locale: "all" });

    const saved = await save({ note: "یادداشت" });
    assert.equal(saved.note, "یادداشت");
    assert.deepEqual(saved.day, { fa: storedDate, en: storedDate });
    assert.deepEqual((await payload.duplicate({ collection, id, draft: true, locale: "all" })).day, saved.day);

    await save({ day: { fa: "1404/07/03", en: "1404/07/04" } });
    assert.deepEqual((await read()).day, { fa: "2025-09-25T08:30:00.000Z", en: "2025-09-26T08:30:00.000Z" });
    await save({ day: { fa: storedDate, en: null } });
    assert.equal((await payload.findByID({ collection, id, draft: true, locale: "en", fallbackLocale: false })).day ?? null, null);

    await refuses(save({ day: { fa: storedDate, en: UNREADABLE_ENTRY } }), ["day"]);
    // Only a localized field takes one value for each locale.
    await refuses(save({ end: { fa: storedDate } }), ["end"]);
  });

  // Known limit of Payload 3.90 and later: it takes the values of all locales for one malformed number, also when the
  // save does not touch the field. If this test fails after an upgrade, look whether Payload has lifted the limit.
  await t.test('Payload refuses locale "all" on a localized number field', async (t) => {
    for (const collection of ["prices", "numbers"]) {
      await t.test(collection, async () => {
        const { id } = await payload.create({ collection, data: { price: 5 }, draft: true, locale: "fa" });
        const save = (data, locale = "all") => payload.update({ collection, id, data, draft: true, locale });
        const read = () => payload.findByID({ collection, id, draft: true, locale: "all" });
        const refusedByPayload = (data) => refuses(save(data), ["price"], "This field has an invalid input.");
        await save({ price: 6 }, "en");

        await refusedByPayload({ note: "یادداشت" });
        await refusedByPayload({ price: { fa: 7, en: 8 } });
        assert.deepEqual((await read()).price, { fa: 5, en: 6 });
        assert.equal((await read()).note ?? null, null);

        await save({ note: "یادداشت", price: 7 }, "fa");
        await save({ price: 8 }, "en");
        assert.deepEqual((await read()).price, { fa: 7, en: 8 });
        assert.equal((await read()).note, "یادداشت");

        // A document without an amount reads as null for each locale, so Payload refuses it too.
        const empty = await payload.create({ collection, data: {}, draft: true });
        await refuses(payload.update({ collection, id: empty.id, data: { note: "یادداشت" }, draft: true, locale: "all" }), ["price"]);
      });
    }

    await t.test("an unreadable amount is still refused by the money field", async () => {
      const { id } = await payload.create({ collection: "prices", data: { price: 5 }, draft: true, locale: "fa" });
      const save = (price) => payload.update({ collection: "prices", id, data: { price }, draft: true, locale: "all" });

      await refuses(save({ fa: 7, en: UNREADABLE_ENTRY }), ["price"], "Amount must be an integer.");
      await refuses(save({ fa: NaN }), ["price"], "Amount must be an integer.");
    });
  });
});

test("a save without the slug lock uses the stored lock", async (t) => {
  const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), "payload-fields-slug-lock-test-"));

  await separateBootOutput();

  const payload = await getPayload({
    key: tempDir,
    config: await buildConfig({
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
      db: sqliteAdapter({ client: { url: `file:${path.join(tempDir, "test.db")}` } }),
      localization: { defaultLocale: "fa", locales: ["fa", "en"], fallback: true },
      secret: "test-secret-must-be-at-least-32-chars-long!",
      typescript: { autoGenerate: false },
    }),
  });

  t.after(async () => {
    await payload.destroy();
    fs.rmSync(tempDir, { force: true, recursive: true });
  });

  for (const [collection, draft] of [["tags", false], ["articles", true]]) {
    await t.test(collection, async () => {
      const typed = async (title) => {
        const { id } = await payload.create({ collection, data: { title }, draft });
        await payload.update({ collection, id, data: { slug: `typed ${title}`, slugLock: false }, draft });

        return id;
      };
      const save = async (id, data, options) => {
        const { slug, slugLock } = await payload.update({ collection, id, data, draft, ...options });

        return [slug, slugLock];
      };

      const id = await typed("one");
      assert.deepEqual(await save(id, { title: "two" }), ["typed-one", false]);
      assert.deepEqual(await save(id, { slug: "second" }), ["second", false]);
      const { docs } = await payload.update({ collection, where: { id: { equals: id } }, data: { title: "three" }, draft });
      assert.equal(docs[0].slug, "second");
      assert.deepEqual(await save(id, { title: "four", slugLock: true }), ["four", true]);
      assert.deepEqual(await save(id, { slug: "third" }), ["four", true]);
    });
  }

  await t.test("another locale and a copy have a lock of their own", async () => {
    const collection = "articles";
    const { id } = await payload.create({ collection, data: { title: "یک", slug: "دستی", slugLock: false }, draft: true, locale: "fa" });
    assert.equal((await payload.findByID({ collection, id, draft: true, locale: "fa" })).slug, "دستی");
    assert.equal((await payload.update({ collection, id, data: { title: "one" }, draft: true, locale: "en" })).slug, "one");
    assert.equal((await payload.duplicate({ collection, id, data: { title: "دو" }, draft: true, locale: "fa" })).slug, "دو");
  });
});

test("money text from a client is stored exactly or refused, in every kind of save", async (t) => {
  const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), "payload-fields-money-text-test-"));
  const fields = () => [
    { name: "title", type: "text" },
    moneyField({ name: "price", currency: "IRT" }),
    { type: "group", label: "Delivery", fields: [moneyField({ name: "fee", currency: "IRT" })] },
    { name: "layout", type: "blocks", blocks: [{ slug: "offer", fields: [moneyField({ name: "price", currency: "IRT" })] }] },
  ];

  await separateBootOutput();

  const payload = await getPayload({
    key: tempDir,
    config: await buildConfig({
      collections: [{ slug: "orders", versions: { drafts: true }, fields: fields() }],
      globals: [{ slug: "delivery", versions: { drafts: true }, fields: fields() }],
      db: sqliteAdapter({ client: { url: `file:${path.join(tempDir, "test.db")}` } }),
      plugins: [payloadFieldsPlugin()],
      secret: "test-secret-must-be-at-least-32-chars-long!",
      typescript: { autoGenerate: false },
    }),
  });

  t.after(async () => {
    await payload.destroy();
    fs.rmSync(tempDir, { force: true, recursive: true });
  });

  const collection = "orders";
  const stored = { title: "old", price: 5000, fee: 700 };
  const amounts = ({ price, fee }) => ({ price, fee });
  const { id } = await payload.create({ collection, data: stored });
  await payload.updateGlobal({ slug: "delivery", data: stored });
  const readDocument = () => payload.findByID({ collection, id, draft: true });
  const total = async () => (await payload.count({ collection })).totalDocs;

  const saves = {
    create: { save: (data, draft) => payload.create({ collection, data, draft }) },
    "update by id": { save: (data, draft) => payload.update({ collection, id, data, draft }), read: readDocument },
    "update by where": {
      save: async (data, draft) => {
        const { docs, errors } = await payload.update({ collection, where: { id: { equals: id } }, data, draft });

        // The answer of a bulk update carries only the message, which names the field.
        if (errors.length > 0) throw Object.assign(new Error(errors[0].message), { bulk: true });

        return docs[0];
      },
      read: readDocument,
    },
    updateGlobal: {
      save: (data, draft) => payload.updateGlobal({ slug: "delivery", data, draft }),
      read: () => payload.findGlobal({ slug: "delivery", draft: true }),
    },
  };

  for (const [kind, { save, read }] of Object.entries(saves)) {
    for (const draft of [false, true]) {
      await t.test(`${kind}${draft ? " of a draft" : ""}`, async () => {
        if (read) await save(stored, draft);
        const refused = async (data, name) => {
          const documents = await total();
          await assert.rejects(save(data, draft), (err) => {
            if (err.bulk) {
              assert.match(err.message, new RegExp(` ${name}$`, "i"));
            } else {
              assert.ok(err instanceof ValidationError, String(err));
              assert.deepEqual(err.data.errors.map((error) => [error.path, error.message]), [[name, "Amount must be an integer."]]);
            }

            return true;
          }, JSON.stringify(data));
          assert.equal(await total(), documents);
          if (read) assert.deepEqual(amounts(await read()), amounts(stored));
        };

        for (const name of ["price", "fee"]) {
          for (const text of ["125هزار", "125,000 تومان", "125_000", "125,5", "1234,567", "1,2,3", "125000.00000000000001"]) await refused({ title: "new", [name]: text }, name);
          // Without validation a draft keeps the fraction, but never a part of the text.
          if (draft) assert.equal((await save({ [name]: "1,250.50" }, draft))[name], 1250.5);
          else await refused({ title: "new", [name]: "1,250.50" }, name);

          for (const [text, amount] of [["125،000", 125000], ["۱۲۵٬۰۰۰", 125000], ["125,000", 125000], ["", null], ["  ", null]]) {
            const saved = await save({ [name]: text }, draft);
            assert.equal(saved[name] ?? null, amount, text);
            if (read) assert.equal((await read())[name] ?? null, amount, text);
          }
          if (read) await save(stored, draft);
        }
      });
    }
  }

  await t.test("a block row that a client sends without its type", async () => {
    const { id, layout } = await payload.create({ collection, data: { layout: [{ blockType: "offer", price: 5000 }] } });
    const save = (price) => payload.update({ collection, id, data: { layout: [{ id: layout[0].id, price }] } });

    await refuses(save("125,5"), ["layout.0.price"], "Amount must be an integer.");
    assert.equal((await save("125,000")).layout[0].price, 125000);
  });
});

test("date text from a client is stored in the time zone of its field, in every kind of save", async (t) => {
  const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), "payload-fields-date-text-test-"));
  const fields = () => [
    jalaliDateField({ name: "day", max: "1404/07/02" }),
    jalaliDateField({ name: "month", pickerAppearance: "monthOnly" }),
    jalaliDateField({ name: "moment", pickerAppearance: "dayAndTime", timeZone: "America/New_York" }),
    jalaliDateRangeField({ pickerAppearance: "dayAndTime" }),
  ];

  await separateBootOutput();

  const payload = await getPayload({
    key: tempDir,
    config: await buildConfig({
      collections: [{ slug: "events", versions: { drafts: true }, fields: fields() }],
      globals: [{ slug: "season", versions: { drafts: true }, fields: fields() }],
      db: sqliteAdapter({ client: { url: `file:${path.join(tempDir, "test.db")}` } }),
      secret: "test-secret-must-be-at-least-32-chars-long!",
      typescript: { autoGenerate: false },
    }),
  });

  t.after(async () => {
    await payload.destroy();
    fs.rmSync(tempDir, { force: true, recursive: true });
  });

  const collection = "events";
  const { id } = await payload.create({ collection, data: {} });
  const saves = {
    create: (data, draft) => payload.create({ collection, data, draft }),
    update: (data, draft) => payload.update({ collection, id, data, draft }),
    updateGlobal: (data, draft) => payload.updateGlobal({ slug: "season", data, draft }),
  };

  for (const [kind, save] of Object.entries(saves)) {
    for (const draft of [false, true]) {
      await t.test(`${kind}${draft ? " of a draft" : ""}`, async () => {
        const { day, month, moment, startsAt, endsAt } = await save({
          day: "2025-09-24T23:30",
          month: "1404-07-18",
          moment: "2025-09-24T10:00",
          startsAt: "2025-09-24T10:00",
          endsAt: "2025-09-24T06:30:00.000Z",
        }, draft);

        assert.deepEqual({ day, month, moment, startsAt, endsAt }, {
          day: "2025-09-24T08:30:00.000Z",
          month: "2025-09-23T08:30:00.000Z",
          moment: "2025-09-24T14:00:00.000Z",
          startsAt: "2025-09-24T06:30:00.000Z",
          endsAt: "2025-09-24T06:30:00.000Z",
        });
        assert.equal((await save({ day: "1404-07-02" }, draft)).day, "2025-09-24T08:30:00.000Z");
        await refuses(save({ day: "1404-13-01" }, draft), ["day"], "Invalid date.");
      });
    }
    await refuses(save({ day: "2025-09-25" }, false), ["day"], "Date exceeds the maximum.");
    await refuses(save({ startsAt: "2025-09-24T10:01", endsAt: "2025-09-24T10:00" }, false), ["endsAt"]);
  }
});

test("a slug is looked up once and is never empty or taken", async (t) => {
  const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), "payload-fields-slug-lookup-test-"));

  await separateBootOutput();

  const payload = await getPayload({
    key: tempDir,
    config: await buildConfig({
      collections: [{
        slug: "posts",
        trash: true,
        versions: { drafts: true },
        fields: [{ name: "title", type: "text" }, { name: "stock", type: "number" }, ...slugField()],
      }],
      db: sqliteAdapter({ client: { url: `file:${path.join(tempDir, "test.db")}` } }),
      secret: "test-secret-must-be-at-least-32-chars-long!",
      typescript: { autoGenerate: false },
    }),
  });

  t.after(async () => {
    await payload.destroy();
    fs.rmSync(tempDir, { force: true, recursive: true });
  });

  const collection = "posts";
  let lookups = 0;
  const { find } = payload.db;
  payload.db.find = function (args) {
    if (JSON.stringify(args.where ?? {}).includes('"slug"')) lookups += 1;

    return find.call(this, args);
  };
  const counted = async (save) => {
    lookups = 0;
    const { slug } = await save;

    return [slug, lookups];
  };
  const create = (title, data) => payload.create({ collection, data: { title, _status: "published", ...data } });
  const update = (id, data, options) => payload.update({ collection, id, data, ...options });
  // A draft save through REST says so in its query.
  const draftSave = () => ({ draft: true, req: { query: { draft: "true" } } });

  await t.test("a save that keeps the slug runs no query", async () => {
    const { id } = await create("keep");
    assert.deepEqual(await counted(update(id, { stock: 1 })), ["keep", 0]);
    assert.deepEqual(await counted(update(id, { title: "keep" })), ["keep", 0]);
    assert.deepEqual(await counted(update(id, { title: "changed" })), ["changed", 1]);
    assert.deepEqual(await counted(update(id, { title: "draft" }, draftSave())), ["draft", 1]);
    assert.deepEqual(await counted(update(id, { stock: 2 }, draftSave())), ["draft", 0]);
  });

  await t.test("a document in the trash keeps its slug", async () => {
    const { id } = await create("trashed");
    await update(id, { deletedAt: new Date().toISOString() });
    assert.equal((await create("trashed")).slug, "trashed-2");
    const restored = await update(id, { deletedAt: null, _status: "published" }, { trash: true });
    assert.deepEqual([restored.slug, restored.deletedAt], ["trashed", null]);
  });

  await t.test("the document after 50 equal titles is stored", async () => {
    const slugs = [];
    for (let index = 0; index < 50; index += 1) slugs.push((await create("equal")).slug);
    assert.deepEqual([slugs[0], slugs[1], slugs[49]], ["equal", "equal-2", "equal-50"]);
    const [slug, queries] = await counted(create("equal"));
    assert.match(slug, /^equal-[0-9a-f]{8}$/);
    assert.equal(queries, 1);
  });

  await t.test("titles without a letter or a digit are stored without a slug", async () => {
    for (const title of ["!!!", "؟؟"]) assert.equal((await create(title)).slug, null);
  });

  for (const [kind, save] of [
    ["published", (id) => update(id, { _status: "published" })],
    ["taken back", (id) => update(id, { _status: "draft" })],
  ]) {
    await t.test(`a draft whose slug another document took is ${kind}`, async () => {
      const title = `later ${kind}`;
      const wanted = title.replaceAll(" ", "-");
      const { id } = await create(`first ${kind}`);
      assert.equal((await update(id, { title }, draftSave())).slug, wanted);
      assert.equal((await create(title)).slug, wanted);
      assert.equal((await save(id)).slug, `${wanted}-2`);
    });
  }

  await t.test("two creates at once never store the same slug", async () => {
    const results = await Promise.allSettled([create("race"), create("race")]);
    const stored = results.filter(({ status }) => status === "fulfilled").map(({ value }) => value.slug);
    assert.ok(stored.length > 0);
    assert.equal(new Set(stored).size, stored.length);
    for (const { reason } of results.filter(({ status }) => status === "rejected")) {
      assert.ok(reason instanceof ValidationError, String(reason));
      assert.deepEqual(reason.data.errors.map((error) => error.path), ["slug"]);
      const retried = await create("race");
      assert.ok(!stored.includes(retried.slug));
    }
  });
});

test("the values of the list filter find the documents of a day", async (t) => {
  const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), "payload-fields-filter-test-"));
  const { toFilterValue } = await importAdmin("jalali-date-filter", {
    "@payloadcms/ui": `data:text/javascript,${encodeURIComponent("export const useListQuery = () => {}, useTranslation = () => {};")}`,
  });

  await separateBootOutput();

  const payload = await getPayload({
    key: tempDir,
    config: await buildConfig({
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
      db: sqliteAdapter({ client: { url: `file:${path.join(tempDir, "test.db")}` } }),
      plugins: [payloadFieldsPlugin({ jalaliDates: true })],
      secret: "test-secret-must-be-at-least-32-chars-long!",
      typescript: { autoGenerate: false },
    }),
  });

  t.after(async () => {
    await payload.destroy();
    fs.rmSync(tempDir, { force: true, recursive: true });
  });

  const collection = "events";
  // 1404/07/02 in Tehran, with the last and the first minute of the days beside it.
  const moments = ["1404/07/01 23:59", "1404/07/02 00:00", "1404/07/02 12:00", "1404/07/02 23:59", "1404/07/03 00:00"];
  for (const at of moments) await payload.create({ collection, data: { at, day: at.slice(0, 10) } });
  await assert.rejects(payload.create({ collection, data: { at: "garbage" } }), ValidationError);

  const find = async (name, appearance, conditions) => {
    const and = conditions.map(([operator, text]) => {
      const value = toFilterValue(text, operator, { appearance, timeZone: "Asia/Tehran" });
      assert.ok(value, `${operator} ${text}`);

      return { [name]: { [operator]: value } };
    });
    const { docs } = await payload.find({ collection, where: { or: [{ and }] }, sort: "id" });

    return docs.map(({ id }) => moments[id - 1]);
  };
  const day = "1404/07/02";

  await t.test("a range of instants", async () => {
    assert.deepEqual(await find("at", "dayAndTime", [["greater_than_equal", day], ["less_than_equal", day]]), moments.slice(1, 4));
    assert.deepEqual(await find("at", "dayAndTime", [["greater_than", day]]), moments.slice(4));
    assert.deepEqual(await find("at", "dayAndTime", [["less_than", day]]), moments.slice(0, 1));
    assert.deepEqual(await find("at", "dayAndTime", [["equals", `${day} 12:00`]]), moments.slice(2, 3));
  });

  await t.test("a whole day", async () => {
    assert.deepEqual(await find("day", "dayOnly", [["equals", day]]), moments.slice(1, 4));
    assert.deepEqual(await find("day", "dayOnly", [["not_equals", day]]), [moments[0], moments[4]]);
    assert.deepEqual(await find("day", "dayOnly", [["greater_than_equal", day], ["less_than_equal", day]]), moments.slice(1, 4));
    assert.deepEqual(await find("day", "dayOnly", [["in", "1404/07/01، 1404/07/03"]]), [moments[0], moments[4]]);
  });

  await t.test("a whole day that the date input of Payload stored", async () => {
    // Payload stores a day near noon in UTC, whatever the time zone of the browser is. 08:30 is the noon that this package stores.
    const written = ["2025-09-23T12:00", "2025-09-24T08:30", "2025-09-24T11:15", "2025-09-24T11:30", "2025-09-24T12:00", "2025-09-25T11:30"].map((text) => `${text}:00.000Z`);
    for (const value of written) await payload.create({ collection: "visits", data: { day: value, own: value } });

    for (const name of ["day", "own"]) {
      for (const [operator, expected] of [
        ["equals", written.slice(1, 5)], ["in", written.slice(1, 5)],
        ["not_equals", [written[0], written[5]]], ["not_in", [written[0], written[5]]],
      ]) {
        const { docs } = await payload.find({
          collection: "visits", sort: "id", where: { [name]: { [operator]: toFilterValue(day, operator, { appearance: "dayOnly", timeZone: "Asia/Tehran" }) } },
        });
        assert.deepEqual(docs.map((doc) => doc[name]), expected, `${name} ${operator}`);
      }
    }
  });

  await t.test("the timestamps", async () => {
    const today = toFilterValue("2025-09-24", "greater_than_equal", { appearance: "dayAndTime", timeZone: "Asia/Tehran" });
    assert.equal((await payload.count({ collection, where: { createdAt: { greater_than_equal: today } } })).totalDocs, moments.length);
    // A client that sends the time of a document from elsewhere may write it in Jalali too.
    const { id, createdAt } = await payload.create({ collection, data: { createdAt: `${day} 12:00` } });
    assert.equal(createdAt, "2025-09-24T08:30:00.000Z");
    assert.equal((await payload.update({ collection, id, data: { day } })).createdAt, createdAt);
  });
});
