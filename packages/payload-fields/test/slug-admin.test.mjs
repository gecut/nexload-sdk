import assert from "node:assert/strict";
import test, { mock } from "node:test";

import { messages } from "../dist/i18n/messages.js";
import { fieldReducer, mountAdmin } from "./admin-harness.mjs";

const change = "تغییر لینک";
const generate = "ساخت خودکار از عنوان";
const unlock = { type: "UPDATE", path: "slugLock", value: false };

const mountSlug = ({ title = "کلاه نمدی", fields = { slugLock: { value: true } }, ...state } = {}, props = {}) => mountAdmin("slug-field", "SlugFieldComponent", {
  field: { name: "slug", label: "لینک", required: true, admin: { description: "نشانی این صفحه در سایت" } },
  labels: { change: { fa: change, en: "Change link" }, generate: { fa: generate, en: "Build from the title" } },
  lockName: "slugLock",
  path: "slug",
  source: "title",
  ...props,
}, { value: "کهنه", fields: { title: { value: title }, ...fields }, ...state });

const text = (view) => view.all().find((element) => element.props.className === "slug-field-component__text")?.props.children;
const buttons = (view) => view.all().filter((element) => element.type.name === "Button");
const names = (view) => buttons(view).map((button) => button.props.children);
const press = (view) => buttons(view)[0].props.onClick({ timeStamp: Date.now() });
const open = (view) => {
  press(view);
  mock.timers.tick(500); // Longer than a double click.
};
const typeSlug = (view, value) => view.find("TextInput").props.onChange({ target: { value } });
// Payload merges the answer of an autosave like this. It keeps only the field that changed last.
const answerAutosave = (view, saved) => {
  view.state.fields = fieldReducer(view.state.fields, {
    type: "MERGE_SERVER_STATE",
    acceptValues: { overrideLocalChanges: false },
    prevStateRef: {},
    serverState: Object.fromEntries(Object.entries(saved).map(([path, value]) => [path, { value, initialValue: value }])),
  });
  view.state.value = view.state.fields.slug.value;
  view.all();
};

mock.timers.enable({ apis: ["Date"] });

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
  let focused = 0;
  const view = await mountSlug({ dom: () => ({ focus: () => { focused += 1; } }) });
  view.all();
  assert.equal(focused, 0);
  press(view);
  view.all();
  assert.equal(focused, 1);
  // Only once, or the focus would come back while somebody works in another field.
  view.all();
  assert.equal(focused, 1);
});

test("the button builds the slug from the title at once and takes the lock off", async () => {
  const view = await mountSlug();
  open(view);
  press(view);
  assert.equal(view.state.value, "کلاه-نمدی");
  assert.deepEqual(view.state.dispatched, [unlock]);
  assert.equal(view.find("TextInput").props.value, "کلاه-نمدی");
});

test("typing sets the typed text and takes the lock off", async () => {
  const view = await mountSlug();
  press(view);
  typeSlug(view, "لینک من");
  assert.equal(view.state.value, "لینک من");
  assert.deepEqual(view.state.dispatched, [unlock]);
});

test("an autosave answer that comes after the change does not undo it", async () => {
  const actions = { "کلاه-نمدی": press, "لینک من": (view) => typeSlug(view, "لینک من") };
  for (const [slug, act] of Object.entries(actions)) {
    const view = await mountSlug({ fields: { slug: { value: "کهنه" }, slugLock: { value: true } } });
    open(view);
    act(view);
    // The answers of two saves that were sent before the change.
    for (let answer = 1; answer <= 2; answer++) {
      answerAutosave(view, { slug: "کهنه", slugLock: true });
      assert.equal(view.state.value, slug);
      assert.equal(view.state.fields.slugLock.value, false);
      assert.deepEqual(view.state.dispatched, Array(answer + 1).fill(unlock));
    }
  }
});

test("the lock stays on when Payload fills the form again", async () => {
  // Another version of the document can have the same slug.
  for (const slug of ["کهنه", "کلاه-نمدی"]) {
    const view = await mountSlug();
    view.all();
    assert.deepEqual(view.state.dispatched, []); // Nobody changed the slug.

    open(view);
    press(view);
    view.all();
    view.state.fields = fieldReducer(view.state.fields, {
      type: "REPLACE_STATE",
      state: { slug: { value: slug, initialValue: slug }, slugLock: { value: true, initialValue: true } },
    });
    view.state.value = slug;
    view.all();
    assert.equal(view.state.value, slug);
    assert.equal(view.state.fields.slugLock.value, true);
    assert.deepEqual(view.state.dispatched, [unlock]); // Only the press.
  }
});

test("a late autosave answer changes nothing in a form that became read-only", async () => {
  const view = await mountSlug({ fields: { slug: { value: "کهنه" }, slugLock: { value: true } } });
  open(view);
  press(view);
  view.props.readOnly = true; // Another person took the document over.
  answerAutosave(view, { slug: "کهنه", slugLock: true });
  assert.equal(view.state.fields.slugLock.value, true);
  assert.deepEqual(view.state.dispatched, [unlock]);
});

test("the second click of a double click changes nothing", async () => {
  const view = await mountSlug();
  press(view);
  mock.timers.tick(499);
  press(view);
  assert.equal(view.state.value, "کهنه");
  assert.deepEqual(view.state.dispatched, []);
  assert.deepEqual(names(view), [generate]);

  mock.timers.tick(1);
  press(view);
  assert.equal(view.state.value, "کلاه-نمدی");
});

test("a title without a letter or digit switches off only the button that builds the slug", async () => {
  for (const title of ["", "  ", null, "!!!"]) {
    for (const generator of [undefined, "ai"]) {
      const view = await mountSlug({ title }, { generator });
      assert.equal(buttons(view)[0].props.disabled, false); // The slug can still be typed.
      open(view);
      assert.deepEqual(names(view), [generate]);
      assert.equal(buttons(view)[0].props.disabled, true);
      press(view);
      assert.equal(view.state.value, "کهنه");
      assert.deepEqual(view.state.dispatched, []);

      view.state.fields = fieldReducer(view.state.fields, { type: "UPDATE", path: "title", value: "کلاه" });
      assert.equal(buttons(view)[0].props.disabled, false);
    }
  }
  const view = await mountSlug({ fields: { title: undefined, slugLock: { value: true } } });
  open(view);
  assert.equal(buttons(view)[0].props.disabled, true);
});

test("the button reads a source in a group", async () => {
  const view = await mountSlug({ fields: { "seo.title": { value: "کلاه" }, slugLock: { value: true } } }, { source: "seo.title" });
  open(view);
  assert.equal(buttons(view)[0].props.disabled, false);
  press(view);
  assert.equal(view.state.value, "کلاه");
});

test("a generator on the server returns the slug", async (t) => {
  const requests = [];
  t.mock.method(globalThis, "fetch", async (url, init) => {
    requests.push([url, init.method, JSON.parse(init.body)]);

    return Response.json({ slug: "felt-hat" });
  });
  const view = await mountSlug({}, { generator: "ai" });
  open(view);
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

const settled = () => new Promise(setImmediate);
const failed = { fa: messages.fa["slug.failed"], en: messages.en["slug.failed"] };
/** Opens a slug with a generator, whose request `answer` answers. */
const mountGenerator = async (t, answer, state) => {
  const requests = [];
  t.mock.method(globalThis, "fetch", (url, init) => {
    requests.push(init);

    return answer(init);
  });
  const view = await mountSlug({ fields: { slug: { value: "کهنه" }, slugLock: { value: true } }, ...state }, { generator: "ai" });
  view.all();
  open(view);

  return { view, requests };
};
const message = (view) => view.all().find((element) => element.type === "p" && element.props.role === "alert")?.props.children;

test("a failed generator is named and the button can be used again", async (t) => {
  const unhandled = [];
  const onUnhandled = (reason) => unhandled.push(reason);
  process.on("unhandledRejection", onUnhandled);
  t.after(() => process.off("unhandledRejection", onUnhandled));
  const answers = [
    [() => Promise.reject(new TypeError("Failed to fetch")), failed],
    [async () => Response.json({ error: { message: "پیام" } }, { status: 500 }), { fa: "پیام", en: "پیام" }],
    [async () => Response.json({ error: { message: "" } }, { status: 500 }), failed],
    [async () => Response.json({ errors: [{ message: "Route not found" }] }, { status: 404 }), failed],
    [async () => new Response("<html>502</html>", { status: 502 }), failed],
    [async () => new Response("<html>login</html>"), failed],
    [async () => Response.json(null), failed],
    [async () => Response.json({ slug: "" }), failed],
    [async () => Response.json({ slug: 7 }), failed],
  ];

  for (const [answer, texts] of answers) {
    for (const language of ["fa", "en"]) {
      const { view } = await mountGenerator(t, answer, { language });
      press(view);
      assert.equal(buttons(view)[0].props.disabled, true);
      assert.equal(message(view), undefined);
      await settled();

      assert.equal(message(view), texts[language]);
      assert.ok(!view.find("FieldError").props.showError); // The slug itself has no error.
      assert.equal(buttons(view)[0].props.disabled, false);
      assert.equal(view.state.value, "کهنه");
      assert.deepEqual(view.state.dispatched, []);
      t.mock.restoreAll();
    }
  }
  assert.deepEqual(unhandled, []);
});

test("the message of a failed generator goes away at the next edit and at the next try", async (t) => {
  let answer = () => Promise.reject(new Error("down"));
  const { view } = await mountGenerator(t, () => answer());
  press(view);
  await settled();
  assert.equal(message(view), failed.fa);
  typeSlug(view, "لینک من");
  assert.equal(message(view), undefined);

  press(view);
  await settled();
  assert.equal(message(view), failed.fa);
  answer = async () => Response.json({ slug: "felt-hat" });
  press(view);
  assert.equal(message(view), undefined);
  await settled();
  assert.equal(message(view), undefined);
  assert.equal(view.state.value, "felt-hat");
});

test("the message of a failed generator goes away with the lock and does not come back", async (t) => {
  const { view } = await mountGenerator(t, () => Promise.reject(new Error("down")));
  press(view);
  await settled();
  assert.equal(message(view), failed.fa);
  for (const readOnly of [true, false]) {
    view.props.readOnly = readOnly;
    assert.equal(message(view), undefined, String(readOnly));
  }
});

test("the message of the generator does not hide the error of the slug", async (t) => {
  const { view } = await mountGenerator(t, () => Promise.reject(new Error("down")), { field: { showError: true, errorMessage: "تکراری" } });
  press(view);
  await settled();
  assert.equal(message(view), failed.fa);
  const { showError, message: error, path } = view.find("FieldError").props;
  assert.deepEqual([showError, error, path], [true, "تکراری", "slug"]);
});

test("the request sends the cookies and ends when nobody waits for it", async (t) => {
  const endings = {
    unmount: (view) => view.unmount(),
    lock: (view) => { view.props.readOnly = true; view.all(); }, // Another person took the document over.
    move: (view) => { view.state.contextPath = "rows.1.slug"; view.all(); },
  };

  for (const [name, end] of Object.entries(endings)) {
    for (const outcome of ["answer", "failure"]) {
      let settle;
      const { view, requests } = await mountGenerator(t, () => new Promise((resolve, reject) => {
        settle = () => outcome === "answer" ? resolve(Response.json({ slug: "felt-hat" })) : reject(new DOMException("Aborted", "AbortError"));
      }));
      press(view);
      view.all();
      assert.equal(requests[0].credentials, "include");
      assert.equal(requests[0].signal.aborted, false);
      end(view);
      assert.equal(requests[0].signal.aborted, true, name);
      settle();
      await settled();
      assert.deepEqual([view.state.sent, view.state.dispatched], [[], []], `${name} ${outcome}`);
      // The field of a moved row is still there, and the person asked for a slug.
      assert.equal(message(view), name === "move" ? failed.fa : undefined);
      t.mock.restoreAll();
    }
  }
});

test("the class, width, style and placeholder of the config reach the page", async () => {
  const admin = { className: "host", placeholder: { fa: "مثلا کلاه" }, width: "50%", style: { color: "red" } };
  const view = await mountSlug({ field: { showError: true } }, { field: { name: "slug", admin } });
  const box = () => view.all()[0];
  assert.equal(box().props.className, "field-type slug-field-component host error");
  assert.deepEqual(box().props.style, { color: "red", "--field-width": "50%" });
  // A host may select the row as a direct child, too.
  assert.ok(box().props.children.some((child) => child?.type === "div" && child.props.className === "slug-field-component__control"));
  press(view);
  assert.deepEqual(view.find("TextInput").props.placeholder, admin.placeholder);
  assert.deepEqual((await mountSlug()).all()[0].props.style, { flex: "1 1 auto" });
});

test("a read-only slug is text without a button", async () => {
  const view = await mountSlug({}, { readOnly: true });
  assert.equal(text(view), "کهنه");
  assert.deepEqual(names(view), []);
  assert.equal(view.find("TextInput"), undefined);
});

test("a slug that the config makes read-only is text without a button", async () => {
  for (const readOnly of [undefined, false, true]) {
    const view = await mountSlug({}, { field: { name: "slug", admin: { readOnly: true } }, readOnly });
    assert.equal(text(view), "کهنه");
    assert.deepEqual(names(view), []);
  }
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

test("the short word of the package gets a name with the label of the field", async () => {
  const name = async (state, props) => buttons(await mountSlug(state, props))[0].props["aria-label"];
  assert.equal(await name({}, { labels: undefined }), "ویرایش لینک");
  assert.equal(await name({ language: "en" }, { labels: undefined, field: { name: "slug", label: { fa: "لینک", en: "Link" } } }), "Edit Link");
  assert.equal(await name({}, { labels: undefined, field: { name: "slug" } }), undefined);
  // A text of the consumer already says what the button does.
  assert.equal(await name(), undefined);
  const view = await mountSlug({}, { labels: undefined });
  press(view);
  assert.equal(buttons(view)[0].props["aria-label"], undefined);
});

test("a nested slug takes off its own lock", async () => {
  const view = await mountSlug({}, { path: "seo.slug" });
  open(view);
  press(view);
  assert.deepEqual(view.state.dispatched, [{ ...unlock, path: "seo.slugLock" }]);
  assert.equal(view.find("FieldLabel").props.htmlFor, "field-seo__slug");
});
