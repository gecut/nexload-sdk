/**
 * Checks the built Admin components in Chromium, in the real form and list filter of Payload. Run it by hand after a build:
 * `pnpm -C packages/payload-fields check:browser`. It needs Playwright and no network.
 */
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import test, { after, before } from "node:test";

import { iranMobileField, jalaliDateField, moneyField, slugField, UNREADABLE_ENTRY, withJalaliDates } from "../../dist/index.js";
import { bundleAdmin } from "./bundle.mjs";

function findPlaywright() {
  for (const from of [import.meta.url, "/opt/node-tools/"]) {
    try {
      return createRequire(from)("playwright");
    } catch (error) {
      if (error.code !== "MODULE_NOT_FOUND") throw error;
    }
  }
  process.stderr.write("check:browser needs Playwright: install `playwright` and its Chromium, or set NODE_PATH to its folder.\n");
  process.exit(1);
}

const { chromium } = findPlaywright();
const ORIGIN = "http://admin.test/";
let assets;
let browser;

before(async () => {
  // A browser that starts beside a bundle that fails would keep this process alive.
  assets = await bundleAdmin();
  browser = await chromium.launch();
});
after(() => browser?.close());

/** What Payload gives to a component in the browser: the plain config of the field and the props of one of its components. */
function clientField({ name, type, admin: { components, ...admin } }, component, value) {
  return { clientProps: components[component].clientProps, field: { name, type, label: name, admin: JSON.parse(JSON.stringify(admin)) }, value };
}

/** Opens a page with the fixture. The page fails its test when it reports an error. */
async function open(t, { dir, lang }, { hostStyle = "", height = 800, query = "", width = 1000, ...fixture }) {
  const context = await browser.newContext({ timezoneId: "America/New_York", viewport: { height, width } });
  const page = await context.newPage();
  const errors = [];

  t.after(async () => {
    await context.close();
    assert.deepEqual(errors, []);
  });
  page.setDefaultTimeout(8000);
  page.on("pageerror", ({ message }) => errors.push(message));
  page.on("console", (message) => {
    // The fonts of Payload are not there.
    if (message.type() === "error" && !message.text().startsWith("Failed to load resource")) errors.push(message.text().slice(0, 500));
  });
  await context.route("**/*", (route) => {
    if (new URL(route.request().url()).pathname !== "/" || !route.request().url().startsWith(ORIGIN)) return route.fulfill({ body: "", status: 404 });

    return route.fulfill({
      body: `<!doctype html><html dir="${dir}" lang="${lang}"><head><style>${hostStyle}</style><style>${assets.style}</style></head><body><div id="root"></div></body></html>`,
      contentType: "text/html; charset=utf-8",
    });
  });
  await page.goto(`${ORIGIN}${query}`);
  await page.evaluate((value) => { window.fixture = value; }, fixture);
  await page.addScriptTag({ content: assets.script });
  await page.locator("#after").waitFor({ timeout: 4000 }).catch((error) => { throw errors.length > 0 ? new Error(errors.join("\n")) : error; });

  return page;
}

/** Presses like a hand: the button stays down for a while. */
async function press(page, locator) {
  await locator.scrollIntoViewIfNeeded();
  const { height, width, x, y } = await locator.boundingBox();

  await page.mouse.move(x + width / 2, y + height / 2);
  await page.mouse.down();
  await page.waitForTimeout(40);
  await page.mouse.up();
}

const formValue = (page, name) => page.evaluate((name) => window.values[name], name);
/** The text and the cursor, right after a key and once more after the form gave its value back. */
async function caret(page, input) {
  const read = () => input.evaluate(({ selectionStart, value }) => [value, selectionStart]);
  const now = await read();

  await page.waitForTimeout(60);
  assert.deepEqual(await read(), now);

  return now;
}
async function settle(page, read, expected) {
  for (let turn = 0; turn < 40; turn += 1) {
    if (JSON.stringify(await read()) === JSON.stringify(expected)) break;
    await page.waitForTimeout(25);
  }
  assert.deepEqual(await read(), expected);
}

const alerts = "p[role=alert]";
const enabledDays = ".rdp-day:not(.rdp-outside) button:not([disabled])";

for (const { dir, lang } of [{ dir: "rtl", lang: "fa" }, { dir: "ltr", lang: "en" }]) {
  const digits = lang === "fa" ? "persian" : "latin";
  const shown = (text) => (lang === "fa" ? text.replace(/\d/g, (digit) => "۰۱۲۳۴۵۶۷۸۹"[digit]).replaceAll(",", "٬") : text);
  const mode = { dir, lang };
  const dateFixture = (options = {}, value) => ({ fields: [clientField(jalaliDateField({ name: "day", display: { digits }, ...options }), "Field", value)] });
  const amountFixture = { fields: [clientField(moneyField({ name: "price", currency: "IRT", display: { digits } }), "Field", 125000)] };

  test(`${lang}, ${dir}`, async (t) => {
    await t.test("a date keeps its text and the cursor while somebody types over the year", async (t) => {
      const page = await open(t, mode, dateFixture({}, "2026-01-01T08:30:00.000Z"));
      const input = page.locator("#field-day");

      assert.deepEqual(await input.evaluate((element) => [element.value, getComputedStyle(element).direction]), [shown("1404/10/11"), dir]);
      await input.focus();
      await input.evaluate((element) => element.setSelectionRange(0, 4));
      for (const [index, key] of [..."1403"].entries()) {
        await page.keyboard.press(key);
        assert.deepEqual(await caret(page, input), [`${"1403".slice(0, index + 1)}${shown("/10/11")}`, index + 1]);
      }
      // One digit in the middle of the text.
      await input.evaluate((element) => element.setSelectionRange(7, 7));
      await page.keyboard.press("Backspace");
      assert.deepEqual(await caret(page, input), [`1403${shown("/1/11")}`, 6]);
      await page.keyboard.press("0");
      assert.deepEqual(await caret(page, input), [`1403${shown("/1")}0${shown("/11")}`, 7]);
      await page.keyboard.press("Tab");
      await settle(page, () => input.inputValue(), shown("1403/10/11"));
      assert.equal(await formValue(page, "day"), "2024-12-31T08:30:00.000Z");
      assert.equal(await page.locator(alerts).count(), 0);
    });

    await t.test("a half-typed date leaves the next press its target", async (t) => {
      const day = (page) => page.locator(enabledDays).nth(14);
      const half = async (t) => {
        const page = await open(t, mode, dateFixture({}, "2025-09-24T08:30:00.000Z"));

        await press(page, page.locator("#field-day"));
        await page.locator(".rdp-root").waitFor();
        await page.locator("#field-day").selectText();
        await page.keyboard.type("1404/07");
        assert.equal(await page.locator(alerts).count(), 0);

        return page;
      };

      await t.test("a day of the open calendar", async (t) => {
        const page = await half(t);

        await press(page, day(page));
        await settle(page, () => page.locator("#field-day").inputValue(), shown("1404/07/15"));
        assert.equal(await formValue(page, "day"), "2025-10-07T08:30:00.000Z");
        assert.deepEqual([await page.locator(".rdp-root").count(), await page.locator(alerts).count()], [0, 0]);
      });

      await t.test("the clear button", async (t) => {
        const page = await half(t);

        await page.keyboard.press("Escape");
        await press(page, page.locator(".jalali-date-field__clear"));
        await settle(page, () => formValue(page, "day"), null);
        assert.deepEqual([await page.locator("#field-day").inputValue(), await page.locator(alerts).count()], ["", 0]);
      });

      await t.test("a button after the field, and then the message shows", async (t) => {
        const page = await half(t);

        await page.keyboard.press("Escape");
        await press(page, page.locator("#after"));
        await page.locator(alerts).waitFor();
        assert.equal(await page.evaluate(() => window.presses), 1);
        assert.equal(await page.locator("#field-day").getAttribute("aria-describedby"), await page.locator(alerts).getAttribute("id"));
      });
    });

    await t.test("an amount keeps the cursor while somebody types in the middle", async (t) => {
      const page = await open(t, mode, amountFixture);
      const input = page.locator("#field-price");

      await input.focus();
      await input.evaluate((element) => element.setSelectionRange(1, 1));
      for (const [key, text, position, amount] of [
        ["3", `${shown("1")}3${shown("25,000")}`, 2, 1325000],
        ["4", `${shown("1")}34${shown("25,000")}`, 3, 13425000],
        ["Backspace", `${shown("1")}3${shown("25,000")}`, 2, 1325000],
      ]) {
        await page.keyboard.press(key);
        assert.deepEqual(await caret(page, input), [text, position]);
        assert.equal(await formValue(page, "price"), amount);
      }
      await page.keyboard.press("Tab");
      await settle(page, () => input.inputValue(), shown("1,325,000"));
    });

    await t.test("an amount with a wrong group is named after the blur, and the pressed button gets its click", async (t) => {
      const page = await open(t, mode, amountFixture);

      await page.locator("#field-price").selectText();
      await page.keyboard.type("125,5");
      assert.equal(await page.locator(alerts).count(), 0);
      await press(page, page.locator("#after"));
      await page.locator(alerts).waitFor();
      assert.equal(await page.evaluate(() => window.presses), 1);
      assert.equal(await page.locator("#field-price").inputValue(), "125,5");
      assert.equal(await formValue(page, "price"), UNREADABLE_ENTRY);
    });

    await t.test("the minus of an amount stands in front of its digits", async (t) => {
      const amount = (name, digits, readOnly) => clientField(moneyField({ name, currency: "IRT", allowNegative: true, display: { digits }, overrides: { admin: { readOnly } } }), "Field", -5000);
      const page = await open(t, mode, { fields: [amount("latin", "latin", true), amount("persian", "persian", true), amount("typed", "latin", false)] });
      // The edges of the minus and of the first digit after it. Digits run from left to right in both scripts.
      const inFront = (id) => page.locator(id).evaluate((element) => {
        const text = element.firstChild;
        const left = (index) => {
          const range = document.createRange();

          range.setStart(text, index);
          range.setEnd(text, index + 1);

          return range.getBoundingClientRect().left;
        };
        const minus = text.data.search(/[-\u2212]/);

        return left(minus) < left(minus + 1);
      });

      assert.deepEqual([await inFront("#field-latin"), await inFront("#field-persian")], [true, true]);
      // An input shows its text by the same rules.
      const typed = page.locator("#field-typed");

      assert.equal(await typed.inputValue(), await page.locator("#field-latin").textContent());
      await typed.press("End");
      await page.keyboard.type("1");
      assert.equal(await formValue(page, "typed"), -50001);
    });

    await t.test("a failed generator is named below the button, also in a small window", async (t) => {
      // The width at which Payload hides its own messages.
      const page = await open(t, mode, { fields: [clientField(slugField({ generator: "ai" })[0], "Field", "winter-hat")], values: { slugLock: true, title: "Felt hat" }, width: 900 });
      const button = page.locator(".slug-field-component .btn");

      await press(page, button);
      await page.waitForTimeout(600); // Longer than a double click.
      await press(page, button);
      await page.locator(`.slug-field-component > ${alerts}`).waitFor();
      assert.ok(await button.isEnabled());
      assert.equal(await formValue(page, "slug"), "winter-hat");
    });

    await t.test("a linked cell opens the document on a page and chooses the row in a drawer", async (t) => {
      const page = await open(t, mode, {
        fields: [
          clientField(moneyField({ name: "price", currency: "IRT", display: { digits } }), "Cell", 125000),
          clientField(jalaliDateField({ name: "day", display: { digits } }), "Cell", "2025-09-24T08:30:00.000Z"),
          clientField(iranMobileField(), "Cell", "09123456789"),
        ],
        page: "cells",
      });
      const texts = await page.locator("#page > a").allTextContents();

      assert.equal(texts.length, 3);
      assert.equal(texts[0], `${shown("125,000")} تومان`);
      assert.deepEqual(await page.locator("#page > a").evaluateAll((links) => links.map((link) => link.getAttribute("href"))), Array(3).fill("/admin/collections/orders/7"));
      assert.deepEqual(await page.locator("#drawer > button").allTextContents(), texts);
      for (const cell of await page.locator("#drawer > button").all()) await press(page, cell);
      assert.deepEqual(await page.evaluate(() => window.chosen), Array(3).fill(["orders", 7]));
      assert.equal(page.url(), ORIGIN);
    });

    await t.test("the calendar ends at min and max and stays inside a narrow window", async (t) => {
      const page = await open(t, mode, { ...dateFixture({ max: "1404/10/20", min: "1404/10/04" }, "2026-01-01T08:30:00.000Z"), width: 390 });

      await press(page, page.locator("#field-day"));
      const box = await page.locator(".jalali-date-field__calendar").boundingBox();

      assert.ok(box.x >= 0 && box.x + box.width <= 390, JSON.stringify(box));
      assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth));
      assert.equal(await page.locator(enabledDays).count(), 17);
      assert.deepEqual(await page.locator(".rdp-button_previous, .rdp-button_next").evaluateAll((all) => all.map((button) => button.getAttribute("aria-disabled"))), ["true", "true"]);

      for (const day of [3, 21]) {
        const outside = page.locator(".rdp-day:not(.rdp-outside) button").nth(day - 1);

        assert.ok(await outside.isDisabled());
        await outside.click({ force: true });
      }
      assert.equal(await formValue(page, "day"), "2026-01-01T08:30:00.000Z");
      await press(page, page.locator(enabledDays).last());
      await settle(page, () => page.locator("#field-day").inputValue(), shown("1404/10/20"));
      assert.equal(await formValue(page, "day"), "2026-01-10T08:30:00.000Z");
    });

    await t.test("the elements that the style and the tests of a host select are there", async (t) => {
      const amount = (name, value, admin = {}) => clientField(moneyField({ name, currency: "IRT", overrides: { admin } }), "Field", value);
      const page = await open(t, mode, {
        fields: [
          amount("price", 1000, { className: "wide", width: "50%" }), amount("wrong", UNREADABLE_ENTRY), amount("locked", 1000, { readOnly: true }),
          clientField(jalaliDateField({ name: "day" }), "Field", "2026-01-01T08:30:00.000Z"), clientField(jalaliDateField({ name: "wrongDay" }), "Field", UNREADABLE_ENTRY),
          clientField(slugField()[0], "Field", "winter-hat"),
        ],
      });
      const selectors = [
        ".money-field > input#field-price", ".money-field > input + span", '.money-field > p#field-wrong-unreadable[role="alert"]', ".money-field.wide",
        ".money-field > #field-locked.money-field__text + span.money-field__currency",
        "#field-day.jalali-date-field__input", '.jalali-date-field > p#field-wrongDay-invalid[role="alert"]', ".jalali-date-field__clear",
        ".slug-field-component > div > #field-slug.slug-field-component__text", ".slug-field-component .btn",
      ];

      assert.deepEqual(await page.evaluate((all) => all.filter((selector) => !document.querySelector(selector)), selectors), []);
      assert.equal(await page.locator(".money-field.wide").evaluate((field) => getComputedStyle(field).getPropertyValue("--field-width")), "50%");
      const readOnly = () => page.locator(".jalali-date-field__input:read-only, .money-field > input:read-only").evaluateAll((inputs) => inputs.map(({ id }) => id));

      // While the form saves, the inputs stay and are read-only.
      assert.deepEqual(await readOnly(), []);
      await page.evaluate(() => window.setProcessing(true));
      await settle(page, readOnly, ["field-price", "field-wrong", "field-day", "field-wrongDay"]);
      assert.ok(await page.locator(".jalali-date-field__clear").first().isDisabled());
      await page.evaluate(() => window.setProcessing(false));
      await settle(page, readOnly, []);
    });

    await t.test("a style of the host wins over the calendar", async (t) => {
      // The style of the host comes first and is less specific than the one of today, so only the cascade layer lets it win.
      const page = await open(t, mode, { ...dateFixture(), hostStyle: ".rdp-day { color: rgb(1, 2, 3) }" });

      await press(page, page.locator("#field-day"));
      assert.equal(await page.locator(".rdp-today:not(.rdp-outside)").evaluate((day) => getComputedStyle(day).color), "rgb(1, 2, 3)");
    });

    await t.test("the list filter reads an amount in the shown currency, also after a change of the operator", async (t) => {
      const price = moneyField({ name: "price", currency: "IRR", displayCurrency: "IRT", display: { digits } });
      const page = await open(t, mode, { fields: [clientField(price, "Filter")], page: "filter" });
      const inQuery = async (expected) => {
        // Payload writes the value of its own state 300 ms after the operator has changed.
        await page.waitForTimeout(450);
        assert.deepEqual(await page.evaluate(() => window.where.or[0].and[0].price), expected);
      };

      await page.locator(".where-builder__add-first-filter").click();
      const input = page.locator(".money-filter input");
      await input.click();
      await page.keyboard.type("1250");
      await inQuery({ equals: "12500" });

      await page.locator(".condition__operator .rs__control").click();
      await page.locator(".rs__option").filter({ hasText: lang === "fa" ? "بزرگتر از" : "is greater than" }).first().click();
      await inQuery({ greater_than: "12500" });
      assert.equal(await input.inputValue(), shown("1,250"));
      assert.equal(await input.getAttribute("placeholder"), "تومان");
    });

    await t.test("the list filter keeps the right day in the query", async (t) => {
      const fields = withJalaliDates([
        { name: "createdAt", type: "date", admin: { date: { pickerAppearance: "dayAndTime" } } },
        { name: "day", type: "date", admin: {} },
      ], { display: { digits } }).map((field) => clientField(field, "Filter"));
      const fixture = { fields, page: "filter" };
      const dayStart = "2025-09-23T20:30:00.000Z";
      const dayEnd = "2025-09-24T20:29:59.999Z";
      const condition = (page, or, and = 0) => page.locator(".where-builder__or-filters > li").nth(or).locator(".where-builder__and-filters > li").nth(and);
      const input = (page, ...place) => condition(page, ...place).locator(".condition__value input");
      const choose = async (page, select, value) => {
        await select.locator(".rs__control").click();
        await page.locator(".rs__option").nth(value).click();
      };
      // The place of an operator in the list that Payload shows for a date.
      const operators = ["equals", "not_equals", "in", "not_in", "exists", "greater_than", "less_than", "less_than_equal", "greater_than_equal"];
      const setOperator = (page, operator, ...place) => choose(page, condition(page, ...place).locator(".condition__operator"), operators.indexOf(operator));
      const inQuery = async (page, expected) => {
        // Payload writes the value of its own state 300 ms after the operator has changed.
        await page.waitForTimeout(450);
        assert.deepEqual(await page.evaluate(() => (window.where.or ?? []).map(({ and }) => and)), expected);
      };
      const typeDay = async (page, text, ...place) => {
        await input(page, ...place).click();
        await page.keyboard.type(text);
        await page.keyboard.press("Escape");
      };
      const start = async (t, options) => {
        const page = await open(t, mode, { ...fixture, ...options });

        await page.locator(".where-builder__add-first-filter").click();
        await input(page, 0).waitFor();

        return page;
      };

      await t.test("after a change of the operator, a second condition and the removal of the first", async (t) => {
        const page = await start(t);

        await setOperator(page, "greater_than_equal", 0);
        await typeDay(page, "1404/07/02", 0);
        await inQuery(page, [[{ createdAt: { greater_than_equal: dayStart } }]]);

        await setOperator(page, "less_than_equal", 0);
        await inQuery(page, [[{ createdAt: { less_than_equal: dayEnd } }]]);
        assert.equal(await input(page, 0).inputValue(), "1404/07/02");

        await condition(page, 0).locator(".condition__actions-add").click();
        await input(page, 0, 1).waitFor();
        await choose(page, condition(page, 0, 1).locator(".condition__field"), 1);
        await typeDay(page, "1404-7-2", 0, 1);
        await page.locator("#after").click();
        await inQuery(page, [[{ createdAt: { less_than_equal: dayEnd } }, { day: { equals: "2025-09-24" } }]]);
        assert.deepEqual([await input(page, 0).inputValue(), await input(page, 0, 1).inputValue()], [shown("1404/07/02"), shown("1404/07/02")]);

        // Payload mounted this condition again with its value.
        await setOperator(page, "greater_than_equal", 0);
        await inQuery(page, [[{ createdAt: { greater_than_equal: dayStart } }, { day: { equals: "2025-09-24" } }]]);

        await condition(page, 0).locator(".condition__actions-remove").click();
        await inQuery(page, [[{ day: { equals: "2025-09-24" } }]]);
        assert.equal(await input(page, 0).inputValue(), shown("1404/07/02"));
      });

      await t.test("a day of the calendar, for one date and for a list, in a narrow window", async (t) => {
        const page = await start(t, { width: 390 });

        await choose(page, condition(page, 0).locator(".condition__field"), 1);
        await typeDay(page, "1404/07/02", 0);
        await setOperator(page, "in", 0);
        await input(page, 0).click();
        const box = await page.locator(".jalali-date-field__calendar").boundingBox();
        assert.ok(box.x >= 0 && box.x + box.width <= 390, JSON.stringify(box));

        await press(page, page.locator(enabledDays).nth(2));
        const instants = (day) => ["08:30", "12:00", "11:30", "11:15"].map((time) => `${day}T${time}:00.000Z`);
        await inQuery(page, [[{ day: { in: [...instants("2025-09-24"), ...instants("2025-09-25")].join() } }]]);
        assert.equal(await input(page, 0).inputValue(), `${shown("1404/07/02")}${lang === "fa" ? "،" : ","} ${shown("1404/07/03")}`);
      });

      await t.test("a second group and a link", async (t) => {
        const page = await open(t, mode, { ...fixture, query: `?where[createdAt][greater_than_equal]=${dayStart}` });

        await input(page, 0).waitFor();
        assert.equal(await input(page, 0).inputValue(), shown("1404/07/02"));
        await setOperator(page, "less_than_equal", 0);
        await inQuery(page, [[{ createdAt: { less_than_equal: dayEnd } }]]);

        await page.locator(".where-builder__add-or").click();
        await input(page, 1).waitFor();
        await setOperator(page, "less_than", 1);
        await typeDay(page, "1404/07/02 10:00", 1);
        await inQuery(page, [[{ createdAt: { less_than_equal: dayEnd } }], [{ createdAt: { less_than: "2025-09-24T06:30:00.000Z" } }]]);
        await condition(page, 0).locator(".condition__actions-remove").click();
        await inQuery(page, [[{ createdAt: { less_than: "2025-09-24T06:30:00.000Z" } }]]);
        assert.equal(await input(page, 0).inputValue(), shown("1404/07/02 10:00"));
      });
    });
  });
}
