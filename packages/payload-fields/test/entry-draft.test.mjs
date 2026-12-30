import assert from "node:assert/strict";
import test from "node:test";

import { mountHook } from "./admin-harness.mjs";

const mountDraft = (value) => mountHook("admin/_use-entry-draft.ts", "useEntryDraft").then((hook) => {
  let draft = hook.render(value);

  return {
    // Handlers of one render may run more than once before the next render.
    get current() { return draft; },
    arrive: (next) => { draft = hook.render(next); return draft.text; },
  };
});

test("there is no draft before somebody types", async () => {
  const view = await mountDraft(5);
  assert.equal(view.current.text, null);
  view.current.settle("5");
  assert.equal(view.arrive(5), null, "a blur alone keeps the text of the form");
});

test("the text stays while the form hands older values back", async () => {
  const view = await mountDraft(null);
  view.current.change("1", 1);
  assert.equal(view.arrive(null), "1");
  view.current.change("12", 12);
  for (const value of [null, 1, 12, 12]) assert.equal(view.arrive(value), "12", String(value));
});

test("two entries before the next render are both known", async () => {
  const view = await mountDraft(null);
  const { change } = view.current;
  change("1", 1);
  change("12", 12);
  for (const value of [null, 1, 12]) assert.equal(view.arrive(value), "12", String(value));
});

test("a form that skips a value keeps the draft", async () => {
  const view = await mountDraft(null);
  view.current.change("1", 1);
  view.current.change("12", 12);
  assert.equal(view.arrive(12), "12");
  assert.equal(view.arrive(1), null, "1 is no answer to this draft any more");
});

test("an entry that comes back to the first value keeps the draft until another value comes", async () => {
  const view = await mountDraft("A");
  view.current.change("b", "B");
  view.current.change("a", "A");
  for (const value of ["A", "B", "A", "A"]) assert.equal(view.arrive(value), "a", value);
  assert.equal(view.arrive("C"), null);
  assert.equal(view.arrive("A"), null, "a dropped draft does not come back");
});

test("texts with the same value need no answer of the form", async () => {
  const view = await mountDraft(NaN);
  view.current.change("x", NaN);
  assert.equal(view.arrive(NaN), "x");
  view.current.change("1", 1);
  view.current.change("1.", 1);
  assert.equal(view.arrive(1), "1.");
  assert.equal(view.arrive(NaN), null, "a reset of the form drops the draft");
});

test("a settled text is a draft with the same value", async () => {
  const view = await mountDraft(null);
  view.current.change("1000", 1000);
  view.current.settle("1,000");
  for (const value of [null, 1000]) assert.equal(view.arrive(value), "1,000");
  assert.equal(view.arrive(7), null);
});
