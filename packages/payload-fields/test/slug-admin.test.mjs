import assert from "node:assert/strict";
import test from "node:test";

import { messages } from "../dist/i18n/messages.js";
import { mountAdmin } from "./admin-harness.mjs";

const change = "تغییر لینک";
const generate = "ساخت خودکار از عنوان";
const unlock = { type: "UPDATE", path: "slugLock", value: false };

const mountSlug = (state = {}, props = {}) => mountAdmin("slug-field", "SlugFieldComponent", {
  field: { name: "slug", label: "لینک", required: true, admin: { description: "نشانی این صفحه در سایت" } },
  labels: { change: { fa: change, en: "Change link" }, generate: { fa: generate, en: "Build from the title" } },
  lockName: "slugLock",
  path: "slug",
  source: "title",
  ...props,
}, { value: "کهنه", data: { title: "کلاه نمدی" }, fields: { slugLock: { value: true } }, ...state });

const text = (view) => view.all().find((element) => element.props.className === "slug-field-component__text")?.props.children;
const buttons = (view) => view.all().filter((element) => element.type.name === "Button");
const names = (view) => buttons(view).map((button) => button.props.children);
const press = (view) => buttons(view)[0].props.onClick();

test("the slug is text until the button opens it", async () => {
  // An unlocked slug starts closed as well.
  for (const value of [true, false]) {
    const view = await mountSlug({ fields: { slugLock: { value } } });
    assert.equal(text(view), "کهنه");
    assert.equal(view.find("TextInput"), undefined);
    assert.deepEqual(names(view), [change]);

    press(view);
    assert.equal(text(view), undefined);
    assert.equal(view.find("TextInput").props.value, "کهنه");
    assert.deepEqual(names(view), [generate]);
    assert.equal(view.state.value, "کهنه");
    assert.deepEqual(view.state.dispatched, []);
  }
  assert.equal(text(await mountSlug({ value: null })), "—");
});

test("the opened input gets the focus", async () => {
  const view = await mountSlug();
  press(view);
  let focused = 0;
  view.find("TextInput").props.inputRef.current = { focus: () => { focused += 1; } };
  view.all();
  assert.equal(focused, 1);
});

test("the button builds the slug from the title at once and takes the lock off", async () => {
  const view = await mountSlug();
  press(view);
  press(view);
  assert.equal(view.state.value, "کلاه-نمدی");
  assert.deepEqual(view.state.dispatched, [unlock]);
  assert.equal(view.find("TextInput").props.value, "کلاه-نمدی");
});

test("typing sets the typed text and takes the lock off", async () => {
  const view = await mountSlug();
  press(view);
  view.find("TextInput").props.onChange({ target: { value: "لینک من" } });
  assert.equal(view.state.value, "لینک من");
  assert.deepEqual(view.state.dispatched, [unlock]);
});

test("the slug changes after the lock, so Payload still counts it as changed by the person", async () => {
  // Payload marks only the last updated field, and the answer of an autosave replaces the unmarked ones.
  const view = await mountSlug();
  const valuesAtUnlock = [];
  view.state.dispatched = { push: () => valuesAtUnlock.push(view.state.value) };
  press(view);
  view.find("TextInput").props.onChange({ target: { value: "لینک" } });
  press(view);
  assert.deepEqual(valuesAtUnlock, ["کهنه", "لینک"]);
});

test("a title without a letter or digit changes nothing", async () => {
  for (const title of ["", "  ", null, undefined, "!!!"]) {
    const view = await mountSlug({ data: { title } });
    press(view);
    press(view);
    assert.equal(view.state.value, "کهنه");
    assert.deepEqual(view.state.dispatched, []);
  }
});

test("a generator on the server returns the slug", async (t) => {
  const requests = [];
  t.mock.method(globalThis, "fetch", async (url, init) => {
    requests.push([url, init.method, JSON.parse(init.body)]);

    return Response.json({ slug: "felt-hat" });
  });
  const view = await mountSlug({}, { generator: "ai" });
  press(view);
  press(view);
  assert.equal(buttons(view)[0].props.disabled, true);
  await new Promise(setImmediate);

  assert.deepEqual(requests, [[
    "/api/payload-fields/generate-slug", "POST", { generator: "ai", sourceValue: "کلاه نمدی", currentSlug: "کهنه" },
  ]]);
  assert.equal(view.state.value, "felt-hat");
  assert.deepEqual(view.state.dispatched, [unlock]);
  assert.equal(buttons(view)[0].props.disabled, false);
});

test("a read-only slug is text without a button", async () => {
  const view = await mountSlug({}, { readOnly: true });
  assert.equal(text(view), "کهنه");
  assert.deepEqual(names(view), []);
  assert.equal(view.find("TextInput"), undefined);
});

test("a form that is saving keeps the input and its button, both switched off", async () => {
  const view = await mountSlug();
  press(view);
  view.state.field.disabled = true;
  assert.equal(view.find("TextInput").props.readOnly, true);
  assert.deepEqual(buttons(view).map((button) => button.props.disabled), [true]);
});

test("the error, the description and the required mark are shown", async () => {
  const view = await mountSlug({ field: { showError: true, errorMessage: "این لینک تکراری است" } });
  for (const state of ["closed", "open"]) {
    assert.equal(view.find("FieldError").props.showError, true, state);
    assert.equal(view.find("FieldError").props.message, "این لینک تکراری است", state);
    assert.equal(view.find("FieldDescription").props.description, "نشانی این صفحه در سایت", state);
    assert.equal(view.find("FieldLabel").props.required, true, state);
    if (state === "closed") press(view);
  }
  assert.equal(view.find("TextInput").props.showError, true);
  // Without this, Payload's input shows the same message a second time.
  assert.equal(view.find("TextInput").props.Error, null);
});

test("without labels the button uses the words of the package", async () => {
  const view = await mountSlug({}, { labels: undefined });
  assert.deepEqual(names(view), [messages.fa["ui.edit"]]);
  press(view);
  assert.deepEqual(names(view), [messages.fa["ui.generateSlug"]]);
});

test("a nested slug takes off its own lock", async () => {
  const view = await mountSlug({}, { path: "seo.slug" });
  press(view);
  press(view);
  assert.deepEqual(view.state.dispatched, [{ ...unlock, path: "seo.slugLock" }]);
  assert.equal(view.find("FieldLabel").props.htmlFor, "field-seo__slug");
});
