import assert from "node:assert/strict";

import { toSearchQuery } from "@nexload-sdk/persian/text";
import { handleEndpoints, ValidationError } from "payload";

import { UNREADABLE_ENTRY } from "../../dist/index.js";
import { importAdmin } from "../admin-harness.mjs";

// Words of random letters, the same on each run, so that Postgres cannot compress them.
export function randomText(length) {
  const letters = "بپتثجچحخدذرزژسشصضطظعغفقکگلمنوهی";
  let state = 1;
  let text = "";

  while (text.length < length) {
    state = (state * 48271) % 2147483647;
    text += text.length % 9 === 8 ? " " : letters[state % letters.length];
  }

  return text;
}

const storedDate = "2025-09-24T08:30:00.000Z";
const refuses = (save, paths, message) => assert.rejects(save, (err) => {
  // Payload names the field in its answer only for an instance of its own class.
  assert.ok(err instanceof ValidationError, String(err));
  assert.equal(err.status, 400);
  assert.deepEqual(err.data.errors.map((error) => error.path), paths);
  if (message) assert.equal(err.data.errors[0].message, message);

  return true;
});

async function customers(t, boot) {
  const payload = await boot(t, "customers");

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
}

async function unreadable(t, boot) {
  // Without the plugin: the refusal must not depend on it.
  const payload = await boot(t, "unreadable");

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
}

async function untouched(t, boot) {
  const payload = await boot(t, "untouched");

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
    const inCollection = (collection) => async (data) => {
      const { id } = await payload.create({ collection, data, draft: true, locale: "fa" });

      return {
        save: (data, locale) => payload.update({ collection, id, data, draft: true, locale }),
        read: () => payload.findByID({ collection, id, draft: true, locale: "all" }),
      };
    };
    const inGlobal = (slug) => async (data) => {
      const save = (data, locale) => payload.updateGlobal({ slug, data, draft: true, locale });
      await save({ price: null, ...data }, "fa");

      return { save, read: () => payload.findGlobal({ slug, draft: true, locale: "all" }) };
    };
    const targets = {
      prices: inCollection("prices"),
      numbers: inCollection("numbers"),
      "price-list": inGlobal("price-list"),
      "number-list": inGlobal("number-list"),
    };

    for (const [name, open] of Object.entries(targets)) {
      await t.test(name, async () => {
        // A document without an amount reads as null for each locale, so Payload refuses it too.
        const empty = await open({});
        await refuses(empty.save({ note: "یادداشت" }, "all"), ["price"]);

        const { save, read } = await open({ price: 5 });
        const refusedByPayload = (data) => refuses(save(data, "all"), ["price"], "This field has an invalid input.");
        await save({ price: 6 }, "en");

        await refusedByPayload({ note: "یادداشت" });
        await refusedByPayload({ price: { fa: 7, en: 8 } });
        // Also as text that can be read.
        await refusedByPayload({ price: { fa: "7000", en: "۸٬۰۰۰" } });
        assert.deepEqual((await read()).price, { fa: 5, en: 6 });
        assert.equal((await read()).note ?? null, null);

        await save({ note: "یادداشت", price: 7 }, "fa");
        await save({ price: 8 }, "en");
        assert.deepEqual((await read()).price, { fa: 7, en: 8 });
        assert.equal((await read()).note, "یادداشت");
      });
    }

    await t.test("an unreadable amount is still refused by the money field", async () => {
      for (const name of ["prices", "price-list"]) {
        const { save, read } = await targets[name]({ price: 5 });
        const before = (await read()).price;

        for (const price of [{ fa: 7, en: UNREADABLE_ENTRY }, { fa: "7000", en: "125,5" }, { fa: NaN }]) {
          await refuses(save({ price }, "all"), ["price"], "Amount must be an integer.");
        }
        assert.deepEqual((await read()).price, before);
      }
    });
  });
}

async function slugLock(t, boot) {
  const payload = await boot(t, "slugLock");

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
}

async function moneyText(t, boot) {
  const payload = await boot(t, "moneyText");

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
}

async function dateText(t, boot) {
  const payload = await boot(t, "dateText");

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
        // The marks that a copy from right-to-left text can hold.
        for (const day of ["\u200e1404/07/02", "1404/07/02\u200f", "\u2067۱۴۰۴/۰۷/۰۲\u2069 "]) assert.equal((await save({ day }, draft)).day, "2025-09-24T08:30:00.000Z");
        await refuses(save({ day: "1404-13-01" }, draft), ["day"], "Invalid date.");
      });
    }
    await refuses(save({ day: "2025-09-25" }, false), ["day"], "Date exceeds the maximum.");
    await refuses(save({ startsAt: "2025-09-24T10:01", endsAt: "2025-09-24T10:00" }, false), ["endsAt"]);
  }
}

async function slugLookup(t, boot) {
  const payload = await boot(t, "slugLookup");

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
  // A draft save through REST says so in its query, and its address names the document.
  const draftRequest = (id) => ({ query: { draft: "true" }, routeParams: { collection, id: String(id) } });
  const draftSave = (id) => ({ draft: true, req: draftRequest(id) });

  await t.test("a save that keeps the slug runs no query", async () => {
    const { id } = await create("keep");
    assert.deepEqual(await counted(update(id, { stock: 1 })), ["keep", 0]);
    assert.deepEqual(await counted(update(id, { title: "keep" })), ["keep", 0]);
    assert.deepEqual(await counted(update(id, { title: "changed" })), ["changed", 1]);
    assert.deepEqual(await counted(update(id, { title: "draft" }, draftSave(id))), ["draft", 1]);
    assert.deepEqual(await counted(update(id, { stock: 2 }, draftSave(id))), ["draft", 0]);

    // The autosave of the Admin.
    const [key] = [...globalThis._payload].find(([, cached]) => cached.payload === payload);
    const request = new Request(`http://localhost/api/${collection}/${id}?draft=true&autosave=true`, {
      method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ stock: 3 }),
    });
    const answer = async () => {
      const response = await handleEndpoints({ config: payload.config, payloadInstanceCacheKey: key, request });
      const { doc } = await response.json();
      assert.deepEqual([response.status, doc.stock, doc._status], [200, 3, "draft"]);

      return doc;
    };
    assert.deepEqual(await counted(answer()), ["draft", 0]);
  });

  await t.test("a document that a hook saves in the draft request of another one looks its slug up", async () => {
    const { id } = await create("first nested");
    assert.equal((await update(id, { title: "nested" }, draftSave(id))).slug, "nested");
    const other = await create("nested");
    assert.equal(other.slug, "nested");
    assert.equal((await update(id, { stock: 1 }, { req: draftRequest(other.id) })).slug, "nested-2");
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
      assert.equal((await update(id, { title }, draftSave(id))).slug, wanted);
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
}

/** Sends a request to the REST API, as the Admin does. */
async function sendRequest(payload, method, path, body) {
  const [key] = [...globalThis._payload].find(([, cached]) => cached.payload === payload);
  const request = new Request(`http://localhost/api/${path}`, {
    method, headers: { "Content-Type": "application/json" }, body: JSON.stringify(body),
  });
  const response = await handleEndpoints({ config: payload.config, payloadInstanceCacheKey: key, request });

  return { status: response.status, ...await response.json() };
}

async function slugLocales(t, boot) {
  const payload = await boot(t, "slugLocales");
  const send = (...request) => sendRequest(payload, ...request);
  const readAll = (collection, id) => payload.findByID({ collection, id, locale: "all", draft: true });
  const search = async (text) => (await payload.find({ collection: "books", where: { searchKey: { like: toSearchQuery(text) } } })).docs.map(({ id }) => id);

  await t.test('`locale: "all"` stores every locale like a save of its own', async (t) => {
    const collection = "books";
    const titles = { fa: "کتاب یک", en: "Book One" };

    await t.test("a create through REST", async () => {
      const { status, doc } = await send("POST", `${collection}?locale=all`, {
        title: titles, sku: "۱۲۳", mobile: { fa: "۰۹۱۲۳۴۵۶۷۸۹", en: "+98 912 345 6789" },
      });
      assert.equal(status, 201);
      const stored = await readAll(collection, doc.id);
      assert.deepEqual(stored.slug, { fa: "کتاب-یک", en: "Book-One" });
      assert.deepEqual(stored.mobile, { fa: "09123456789", en: "09123456789" });
      assert.equal(stored.searchKey, "کتاب یک 123 book one");
      assert.deepEqual(stored.ownKey, { fa: "کتاب یک 123", en: "book one 123" });
      for (const text of ["كتاب", "book", "123"]) assert.deepEqual(await search(text), [doc.id], text);
    });

    await t.test("a taken slug gets its number in each locale", async () => {
      const { id } = await payload.create({ collection, data: { title: { fa: "کتاب یک", en: "Other" } }, locale: "all" });
      assert.deepEqual((await readAll(collection, id)).slug, { fa: "کتاب-یک-2", en: "Other" });
    });

    await t.test("an update of all locales, of one of them, and of another field", async () => {
      const { id } = await payload.create({ collection, data: { title: "قلم", sku: "7" }, locale: "fa" });
      const update = async (data) => {
        await payload.update({ collection, id, data, locale: "all" });
        const { slug, searchKey, ownKey } = await readAll(collection, id);

        return { slug, searchKey, ownKey };
      };

      assert.deepEqual(await update({ title: { en: "Pen" } }), {
        slug: { fa: "قلم", en: "Pen" }, searchKey: "قلم 7 pen", ownKey: { fa: "قلم 7", en: "pen 7" },
      });
      const changed = { slug: { fa: "خودکار", en: "Ballpoint" }, searchKey: "خودکار 7 ballpoint", ownKey: { fa: "خودکار 7", en: "ballpoint 7" } };
      assert.deepEqual(await update({ title: { fa: "خودکار", en: "Ballpoint" } }), changed);
      assert.deepEqual(await update({ mobile: { fa: "09123456780" } }), changed);
      assert.deepEqual((await update({ title: { fa: null } })).ownKey, { fa: "7", en: "ballpoint 7" });
    });

    await t.test("an empty save repairs what an older version stored", async () => {
      const data = { title: { fa: "تعمیر", en: "Repair" }, mobile: { fa: "09123456789", en: "+98 912 345 6789" }, slug: { fa: null, en: null }, searchKey: "", ownKey: { fa: null, en: null } };
      const { id } = await payload.db.create({ collection, data });
      await payload.update({ collection, id, data: {}, locale: "all" });
      const { slug, mobile, searchKey, ownKey } = await readAll(collection, id);
      assert.deepEqual({ slug, mobile, searchKey, ownKey }, {
        slug: data.title, mobile: { fa: "09123456789", en: "09123456789" }, searchKey: "تعمیر repair", ownKey: { fa: "تعمیر", en: "repair" },
      });
    });

    await t.test("a typed slug", async () => {
      const typed = { title: titles, slug: { fa: "دستی / ۲", en: "By hand!" }, slugLock: { fa: false, en: false } };
      const { id } = await payload.create({ collection, data: typed, locale: "all" });
      assert.deepEqual((await readAll(collection, id)).slug, { fa: "دستی-2", en: "By-hand" });
      await payload.update({ collection, id, data: { title: { fa: "نو", en: "New" } }, locale: "all" });
      assert.deepEqual((await readAll(collection, id)).slug, { fa: "دستی-2", en: "By-hand" });
    });

    await t.test("an invalid number is still refused", async () => {
      await refuses(payload.create({ collection, data: { mobile: { fa: "09123456789", en: "12" } }, locale: "all" }), ["mobile"]);
    });

    await t.test("one slug for all locales comes from the default one, or else from the first with a title", async () => {
      const create = async (title) => (await payload.create({ collection: "pages", data: { meta: { title } }, locale: "all" }));
      const { id, slug } = await create({ en: "Page", fa: "صفحه" });
      assert.equal(slug, "صفحه");
      assert.equal((await create({ en: "Page", fa: "صفحه" })).slug, "صفحه-2");
      assert.equal((await create({ en: "Page" })).slug, "Page");
      assert.equal((await payload.update({ collection: "pages", id, data: { meta: { title: { en: "Changed" } } }, locale: "all" })).slug, "صفحه");
      assert.equal((await payload.update({ collection: "pages", id, data: { meta: { title: { fa: "برگه" } } }, locale: "all" })).slug, "برگه");
    });

    await t.test("a draft", async () => {
      const { id } = await payload.create({ collection: "news", data: { title: { fa: "پیش", en: "Draft" } }, locale: "all", draft: true });
      await payload.create({ collection: "news", data: { title: { fa: "دیگر", en: "Late" }, _status: "published" }, locale: "all" });
      await send("PATCH", `news/${id}?locale=all&draft=true&autosave=true`, { title: { fa: "دیرتر", en: "Later" } });
      await payload.create({ collection: "news", data: { title: { fa: "پیشین", en: "Later" }, _status: "published" }, locale: "all" });
      const { status } = await send("PATCH", `news/${id}?locale=all`, { _status: "published" });
      assert.equal(status, 200);
      assert.deepEqual((await readAll("news", id)).slug, { fa: "دیرتر", en: "Later-2" });
    });
  });

  await t.test("a localized group is written one locale at a time", async () => {
    const collection = "boxes";
    const [fa, en] = [{ title: "كتاب", mobile: "+98 912 345 6789" }, { title: "Book", mobile: "+98 912 345 6780" }];
    const read = async (id) => {
      const { box } = await readAll(collection, id);

      return [box.fa.mobile, box.fa.searchKey, box.en.mobile, box.en.searchKey];
    };
    const { id } = await payload.create({ collection, data: { box: fa }, locale: "fa" });
    await payload.update({ collection, id, data: { box: en }, locale: "en" });
    assert.deepEqual(await read(id), ["09123456789", "کتاب", "09123456780", "book"]);
    // The README names this limit: Payload runs no hook for each locale in such a group.
    const all = await payload.create({ collection, data: { box: { fa, en } }, locale: "all" });
    assert.deepEqual(await read(all.id), [fa.mobile, null, en.mobile, null]);
  });

  // An autosave gives a draft its slug in the versions only, so the rows do not hold it yet.
  const draftOf = async (collection, titles) => {
    const { doc: { id } } = await send("POST", `${collection}?draft=true&autosave=true&locale=fa`, {});
    for (const [locale, title] of Object.entries(titles)) {
      const { status } = await send("PATCH", `${collection}/${id}?draft=true&autosave=true&locale=${locale}`, { title });
      assert.equal(status, 200);
    }

    return id;
  };
  // The request of the button that publishes the selected documents of a list.
  const publishAll = (collection, ids, locale = "fa") => {
    const query = ids.map((id, index) => `where[id][in][${index}]=${id}`).join("&");

    return send("PATCH", `${collection}?${query}&draft=true&locale=${locale}`, { _status: "published" });
  };

  await t.test("drafts with one title are published together", async () => {
    const ids = [];
    for (const title of ["خبر", "خبر", "چیز دیگر", "خبر"]) ids.push(await draftOf("drafts", { fa: title }));
    const { status, errors, docs } = await publishAll("drafts", ids);
    assert.deepEqual([status, errors], [200, []]);
    assert.deepEqual(docs.map(({ slug }) => slug).sort(), ["خبر", "خبر-2", "خبر-3", "چیز-دیگر"].sort());
    assert.equal((await payload.count({ collection: "drafts", where: { _status: { equals: "published" } } })).totalDocs, 4);
  });

  await t.test("drafts with one title in another locale are published together", async () => {
    const ids = [];
    for (const [fa, en] of [["الف", "Same"], ["ب", "Same"], ["پ", "Own"]]) ids.push(await draftOf("news", { fa, en }));
    const { status, errors } = await publishAll("news", ids);
    assert.deepEqual([status, errors], [200, []]);
    const slugs = await Promise.all(ids.map(async (id) => (await readAll("news", id)).slug));
    assert.deepEqual(slugs.map(({ fa }) => fa), ["الف", "ب", "پ"]);
    assert.deepEqual(slugs.map(({ en }) => en).sort(), ["Own", "Same", "Same-2"]);
  });

  await t.test("a slug is free again in the transaction that gave it up", async () => {
    const collection = "drafts";
    const transactionID = await payload.db.beginTransaction() ?? undefined;
    const req = { transactionID, headers: new Headers() };
    const save = (id, data) => (id
      ? payload.update({ collection, id, data, req })
      : payload.create({ collection, data: { _status: "published", ...data }, req }));
    const { id, slug } = await save(null, { title: "swap" });
    assert.equal(slug, "swap");
    assert.equal((await save(id, { title: "moved" })).slug, "moved");
    const second = await save(null, { title: "swap" });
    assert.equal(second.slug, "swap");
    await payload.delete({ collection, id: second.id, req });
    // At the same moment, and in two requests of the one transaction.
    const both = await Promise.all([save(null, { title: "swap" }), payload.create({ collection, data: { title: "swap" }, req: { transactionID, headers: req.headers } })]);
    assert.deepEqual(both.map((doc) => doc.slug).sort(), ["swap", "swap-2"]);
    if (transactionID) await payload.db.commitTransaction(transactionID);
  });

  await t.test("a new document keeps its slug in the transaction that created it", async (t) => {
    const collection = "seeds";
    // One request and one transaction for all saves of a case, as in a seed, an import or a job.
    const inTransaction = async (run) => {
      const transactionID = await payload.db.beginTransaction() ?? undefined;
      const req = { transactionID, headers: new Headers() };
      const slugOf = async (id) => (await payload.findByID({ collection, id, locale: "all", draft: true, req })).slug;
      const create = (title, data) => payload.create({ collection, data: { title, ...data }, draft: true, locale: "fa", req });

      try {
        await run({ req, slugOf, create, update: (id, data, locale = "fa") => payload.update({ collection, id, data, locale, req }) });
      } finally {
        if (transactionID) await payload.db.rollbackTransaction(transactionID);
      }
    };

    await t.test("when a hook of the collection returns a copy of the data", () => inTransaction(async ({ req, create, update }) => {
      const { id, slug } = await create("hello");
      assert.equal(slug, "hello");
      assert.equal((await update(id, { _status: "published" })).slug, "hello");
      // Another document gets the next number, and the slug when it is free again.
      assert.equal((await create("hello")).slug, "hello-2");
      assert.equal((await update(id, { title: "moved" })).slug, "moved");
      const second = await create("hello");
      assert.equal(second.slug, "hello");
      await payload.delete({ collection, id: second.id, req });
      assert.equal((await create("hello")).slug, "hello");
      assert.deepEqual((await Promise.all([create("twin"), create("twin")])).map((doc) => doc.slug).sort(), ["twin", "twin-2"]);
    }));

    await t.test("when a hook of the collection saves it again", async () => {
      const { id, slug } = await payload.create({ collection: "echoes", data: { title: "hello" }, draft: true });
      const stored = await payload.findByID({ collection: "echoes", id, draft: true });
      assert.deepEqual([slug, stored.slug, stored.note], ["hello", "hello", "saved"]);
    });

    await t.test("when a hook of the collection sets another slug", () => inTransaction(async ({ create, update }) => {
      const { id, slug } = await create("chosen", { note: "rename" });
      assert.equal(slug, "renamed");
      assert.equal((await update(id, { _status: "published" })).slug, "renamed");
      assert.equal((await create("chosen")).slug, "chosen");
    }));

    await t.test("when the collection has two slugs", async (t) => {
      const createIn = (req) => (data) => payload.create({ collection: "coded", data, req });
      const both = (docs) => docs.map(({ slug, short }) => [slug, short]);

      await t.test("and another field is slow", () => inTransaction(async ({ req }) => {
        let finish;
        let first;
        const isWaiting = new Promise((resolve) => {
          req.context = {
            wait: async () => {
              // The hooks of the slugs are done after this.
              await new Promise((done) => { setImmediate(done); });
              resolve();
              await new Promise((done) => { finish = done; });
            },
          };
          first = createIn(req)({ title: "same", code: "c", note: "wait" });
          first.catch(resolve);
        });

        await isWaiting;
        const second = await Promise.allSettled([createIn(req)({ title: "same", code: "c" })]);
        finish?.();
        const results = [...await Promise.allSettled([first]), ...second];
        assert.deepEqual(results.map(({ reason }) => reason?.message), [undefined, undefined]);
        assert.deepEqual(both(results.map(({ value }) => value)), [["same", "c"], ["same-2", "c-2"]]);
      }));

      await t.test("and many are saved together", () => inTransaction(async ({ req }) => {
        const results = await Promise.allSettled(["k1", "k2", "k3", "k3", "k3", "k6"].map((code) => createIn(req)({ title: "many", code })));
        assert.deepEqual(results.flatMap(({ reason }) => reason?.message ?? []), []);
        const docs = results.map(({ value }) => value);
        assert.deepEqual(docs.map(({ slug }) => slug).sort(), ["many", "many-2", "many-3", "many-4", "many-5", "many-6"]);
        assert.deepEqual(docs.map(({ short }) => short).sort(), ["k1", "k2", "k3", "k3-2", "k3-3", "k6"]);
      }));
    });

    await t.test("in every locale of a copy", () => inTransaction(async ({ req, slugOf, update }) => {
      const source = await payload.create({ collection, data: { title: { fa: "رمان", en: "Novel" } }, draft: true, locale: "all", req });
      const copy = await payload.duplicate({ collection, id: source.id, locale: "fa", req });
      const slugs = { fa: "رمان-2", en: "Novel-2" };
      assert.deepEqual(await slugOf(copy.id), slugs);
      await update(copy.id, { _status: "published" });
      assert.deepEqual(await slugOf(copy.id), slugs);
      await update(copy.id, { _status: "published" }, "en");
      assert.deepEqual(await slugOf(copy.id), slugs);
      // The copy gives both slugs up.
      await payload.update({ collection, id: copy.id, data: { title: { fa: "قصه", en: "Tale" } }, locale: "all", req });
      assert.deepEqual(await slugOf((await payload.duplicate({ collection, id: source.id, locale: "fa", req })).id), slugs);
    }));

    await t.test("also when the copy has no title in the locale of the request", () => inTransaction(async ({ req, slugOf, update }) => {
      const source = await payload.create({ collection, data: { title: { en: "Alone" } }, draft: true, locale: "all", req });
      const { id } = await payload.duplicate({ collection, id: source.id, locale: "fa", req });
      await update(id, { _status: "published" });
      assert.equal((await slugOf(id)).en, "Alone-2");
    }));
  });

  await t.test("a publication in one locale finds a free slug for the others", async (t) => {
    const collection = "news";
    const publish = async (id, query = "") => {
      const { status, errors } = await send("PATCH", `${collection}/${id}?locale=fa${query}`, { _status: "published" });
      assert.deepEqual([status, errors], [200, undefined]);

      return (await readAll(collection, id)).slug;
    };

    const first = await draftOf(collection, { fa: "خبر یک", en: "News" });
    const second = await draftOf(collection, { fa: "خبر دو", en: "News" });
    assert.deepEqual(await publish(first), { fa: "خبر-یک", en: "News" });
    assert.deepEqual(await publish(second), { fa: "خبر-دو", en: "News-2" });
    // The rows hold their slugs now.
    assert.deepEqual(await publish(first), { fa: "خبر-یک", en: "News" });
    assert.deepEqual((await payload.find({ collection, where: { slug: { equals: "News-2" } }, locale: "en" })).docs.map(({ id }) => id), [second]);

    await t.test("an autosave leaves them as they are", async () => {
      const id = await draftOf(collection, { fa: "خبر سه", en: "News three" });
      await payload.create({ collection, data: { title: "News three", _status: "published" }, locale: "en" });
      const { status } = await send("PATCH", `${collection}/${id}?draft=true&autosave=true&locale=fa`, { stock: 1 });
      assert.equal(status, 200);
      assert.deepEqual((await readAll(collection, id)).slug, { fa: "خبر-سه", en: "News-three" });

      // The trash writes the row as well.
      const trashed = await send("PATCH", `${collection}/${id}?locale=fa`, { deletedAt: new Date().toISOString() });
      assert.equal(trashed.status, 200);
      const { slug } = await payload.findByID({ collection, id, locale: "all", trash: true, draft: true });
      assert.deepEqual(slug, { fa: "خبر-سه", en: "News-three-2" });
      assert.equal((await payload.create({ collection, data: { title: "News three", _status: "published" }, locale: "en" })).slug, "News-three-3");
    });
  });

  await t.test("a restored version finds a free slug for the locales that another document has now", async () => {
    const collection = "news";
    const { id } = await payload.create({ collection, data: { title: { fa: "بازگشت", en: "Return" }, _status: "published" }, locale: "all" });
    await payload.update({ collection, id, data: { title: { fa: "بازگشت دو", en: "Return two" }, _status: "published" }, locale: "all" });
    await payload.create({ collection, data: { title: "Return", _status: "published" }, locale: "en" });
    const { docs: versions } = await payload.findVersions({ collection, where: { parent: { equals: id } }, sort: "createdAt", locale: "en" });
    assert.equal(versions[0].version.slug, "Return");
    await payload.restoreVersion({ collection, id: versions[0].id, locale: "fa" });
    assert.deepEqual((await readAll(collection, id)).slug, { fa: "بازگشت", en: "Return-2" });
  });

  for (const collection of ["books", "news"]) {
    await t.test(`copies of a document with two locales in ${collection}`, async () => {
      const { id } = await payload.create({ collection, data: { title: { fa: "رمان", en: "Novel" }, _status: "published" }, locale: "all" });
      for (const number of [2, 3]) {
        const { status, doc } = await send("POST", `${collection}/${id}/duplicate?locale=fa`, {});
        assert.equal(status, 200);
        assert.deepEqual((await readAll(collection, doc.id)).slug, { fa: `رمان-${number}`, en: `Novel-${number}` });
      }
      const copy = await payload.duplicate({ collection, id, locale: "all" });
      assert.deepEqual((await readAll(collection, copy.id)).slug, { fa: "رمان-4", en: "Novel-4" });
      assert.deepEqual((await readAll(collection, id)).slug, { fa: "رمان", en: "Novel" });
    });
  }

  await t.test("copies of a document without a title, and of a slug in a group", async () => {
    const { id } = await payload.create({ collection: "drafts", data: { slug: "by hand", slugLock: false } });
    assert.equal((await payload.duplicate({ collection: "drafts", id })).slug, "by-hand-2");
    const row = await payload.create({ collection: "rows", data: { part: { slug: "part" } } });
    assert.match((await payload.duplicate({ collection: "rows", id: row.id })).part.slug, /^part-[0-9a-f]{8}$/);
  });

  await t.test("a document without a slug gets one, also when the slug does not follow its source", async () => {
    const collection = "fixed";
    const { id } = await payload.create({ collection, data: {}, draft: true, locale: "fa" });
    const save = async (data, locale = "fa", draft = true) => {
      await payload.update({ collection, id, data, draft, locale });
      const { slug } = await readAll(collection, id);

      return [slug.fa ?? null, slug.en ?? null];
    };

    assert.deepEqual(await save({ title: "!!!" }), [null, null]);
    assert.deepEqual(await save({ title: "کتاب" }), ["کتاب", null]);
    assert.deepEqual(await save({ title: "دفتر" }), ["کتاب", null]);
    // The title of another locale is not the source, also when Payload reads it as a fallback.
    assert.deepEqual(await save({ stock: 1 }, "en"), ["کتاب", null]);
    assert.deepEqual(await save({ _status: "published" }, "fa", false), ["کتاب", null]);
    assert.deepEqual(await save({ title: "Book" }, "en"), ["کتاب", "Book"]);
    assert.deepEqual(await save({ title: "Notebook", _status: "published" }, "en", false), ["کتاب", "Book"]);
  });
}

async function copies(t, boot) {
  const payload = await boot(t, "copies");
  const data = { mobile: "09123456789", code: "AB-1" };

  for (const [collection, draft] of [["customers", false], ["leads", true]]) {
    const { id } = await payload.create({ collection, data });
    for (const code of ["AB-1 - Copy", "AB-2"]) {
      const copy = await payload.duplicate({ collection, id, draft, ...(code === "AB-2" ? { data: { code } } : {}) });
      assert.deepEqual([copy.mobile ?? null, copy.code], [null, code]);
    }
    assert.equal((await payload.duplicate({ collection, id, data: { mobile: "0912 345 6780", code: "AB-3" } })).mobile, "09123456780");
    assert.equal((await payload.findByID({ collection, id })).mobile, data.mobile);
  }

  const { id } = await payload.create({ collection: "accounts", data: { mobile: data.mobile } });
  await refuses(payload.duplicate({ collection: "accounts", id }), ["mobile"], "This field is required.");
  assert.equal((await payload.duplicate({ collection: "accounts", id, data: { mobile: "09123456780" } })).mobile, "09123456780");
}

async function dateFilter(t, boot) {
  const payload = await boot(t, "dateFilter");
  const { toFilterValue } = await importAdmin("jalali-date-filter", {
    "@payloadcms/ui": `data:text/javascript,${encodeURIComponent("export const useListQuery = () => {}, useTranslation = () => {};")}`,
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
}

async function searchKey(t, boot) {
  const payload = await boot(t, "searchKey");

  await t.test("the key is built from its sources, never from the client, and finds its document", async () => {
    const created = await payload.create({
      collection: "products",
      data: {
        title: "میز ‌ تحریر",
        sku: "۱۲۳",
        searchKey: "hacked-value",
      },
    });

    assert.equal(created.searchKey, "میز تحریر 123");

    const updated = await payload.update({
      collection: "products",
      id: created.id,
      data: {
        note: "updated note",
        searchKey: "another-hack",
      },
    });

    assert.equal(updated.searchKey, "میز تحریر 123");

    const found = await payload.find({
      collection: "products",
      where: {
        searchKey: {
          like: toSearchQuery("تحرير ۱۲۳"),
        },
      },
    });

    assert.equal(found.docs.length, 1);
    assert.equal(found.docs[0].id, created.id);
  });

  await t.test("a key in a group", async () => {
    const groupedCreated = await payload.create({
      collection: "grouped-products",
      data: {
        title: "root-ignored",
        meta: {
          title: "كتاب",
          sku: "۱۲",
          searchKey: "hacked-value",
        },
      },
    });

    assert.equal(groupedCreated.meta.searchKey, "کتاب 12");

    const groupedUpdated = await payload.update({
      collection: "grouped-products",
      id: groupedCreated.id,
      data: {
        meta: {
          note: "updated note",
        },
      },
    });

    assert.equal(groupedUpdated.meta.searchKey, "کتاب 12");

    const groupedCleared = await payload.update({
      collection: "grouped-products",
      id: groupedCreated.id,
      data: {
        meta: {
          title: null,
        },
      },
    });

    assert.equal(groupedCleared.meta.searchKey, "12");

    const groupedFound = await payload.find({
      collection: "grouped-products",
      where: {
        "meta.searchKey": {
          like: toSearchQuery("۱۲"),
        },
      },
    });

    assert.equal(groupedFound.docs.length, 1);
    assert.equal(groupedFound.docs[0].id, groupedCreated.id);
  });

  // Only Postgres reads the escape sign of `toSearchQuery`: its own suite covers that.
  await t.test("a wildcard without the escape finds every match", async () => {
    const ids = [];
    for (const title of ["50% off", "50 off", "60 off"]) ids.push((await payload.create({ collection: "products", data: { title } })).id);

    const { docs } = await payload.find({ collection: "products", sort: "id", where: { searchKey: { like: toSearchQuery("50%", { escape: false }) } } });
    assert.deepEqual(docs.map(({ id }) => id), ids.slice(0, 2));
  });

  await t.test("a long key without an index", async () => {
    const title = randomText(4000);
    const manual = await payload.create({ collection: "manuals", data: { title } });
    await payload.create({ collection: "manuals", data: { title: "کتاب" } });
    assert.equal(manual.searchKey, title);

    const { docs } = await payload.find({ collection: "manuals", where: { searchKey: { like: toSearchQuery(title.slice(-17)) } } });
    assert.deepEqual(docs.map(({ id }) => id), [manual.id]);
  });
}

/** The names of the cases. The name of a function is also the name of its config. */
const cases = {
  "all fields of a form store the canonical value": customers,
  "an unreadable date or amount is refused before it is stored, also where Payload skips validation": unreadable,
  "a save that does not touch an old or a localized value is not refused": untouched,
  "a save without the slug lock uses the stored lock": slugLock,
  "money text from a client is stored exactly or refused, in every kind of save": moneyText,
  "date text from a client is stored in the time zone of its field, in every kind of save": dateText,
  "a slug is looked up once and is never empty or taken": slugLookup,
  "a localized slug, a copy and a bulk update store a free slug for every locale": slugLocales,
  "a copy leaves out a unique number": copies,
  "the values of the list filter find the documents of a day": dateFilter,
  "a search key is built from its sources and finds its document": searchKey,
};

/**
 * Every case of the package that needs a database. SQLite and Postgres run the same list.
 * `boot(t, name)` starts Payload with the fixture of that name and ends it after `t`.
 */
export async function fieldsCases(t, boot) {
  for (const [name, run] of Object.entries(cases)) await t.test(name, (t) => run(t, boot));
}
