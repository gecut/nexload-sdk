import assert from "node:assert/strict";
import test from "node:test";

import { BlocksFeature, lexicalEditor } from "@payloadcms/richtext-lexical";
import { ValidationError } from "payload";
import { text } from "payload/shared";
import { z } from "zod";

import { field } from "../../dist/index.js";
import { compiled, writeDocument } from "../fixtures/write.mjs";

const tenDigits = /^\d{10}$/u;
const hidden = { admin: { condition: () => false } };
const localization = { locales: ["fa", "en"], defaultLocale: "fa" };

const errorsOf = async (write) => {
  let refused;

  await assert.rejects(writeDocument(write), (error) => {
    refused = error;
    return error instanceof ValidationError && error.status === 400;
  });

  return refused.data.errors.map(({ label, message, path }) => ({ label, message, path }));
};
const pathsOf = async (write) => (await errorsOf(write)).map(({ path }) => path).sort();

test("a write reports all invalid fields together, with labels and the translator", async () => {
  await assert.rejects(writeDocument({
    language: "fa",
    fields: compiled({
      a: field.number({ minimum: 1, payload: { label: { en: "Amount", fa: "مبلغ" } } }),
      b: field.text({ pattern: /^\d+$/u, payload: { label: () => "Code" } }),
      c: field.text({ required: true }),
      g: field.group({ payload: { label: "Group" }, fields: { d: field.text({ maxLength: 1 }) } }),
    }),
    data: { a: 0, b: "x", g: { d: "xy" } },
  }), (error) => {
    assert.deepEqual(
      error.data.errors.map(({ path, label }) => [path, label]).sort(),
      [["a", "مبلغ"], ["b", "Code"], ["c", "C"], ["g.d", "Group > D"]],
    );

    return error.message.startsWith("fa:error:followingFieldsInvalid");
  });
});

test("a field with several issues reports the first three different ones", async () => {
  const schema = z.object({ root: z.object({ a: z.string(), b: z.string(), c: z.string(), d: z.string() }) });
  const [error, ...others] = await errorsOf({
    fields: compiled({ body: field.native({ payload: { type: "json" }, schema }) }),
    data: { body: { root: {} } },
  });
  const issue = "Invalid input: expected string, received undefined";

  assert.deepEqual(others, []);
  assert.equal(error.path, "body");
  assert.equal(error.message, `root.a: ${issue}; root.b: ${issue}; root.c: ${issue}`);

  const repeated = z.string().refine(() => false, "Wrong").refine(() => false, "Wrong");
  const [once] = await errorsOf({
    fields: compiled({ code: field.native({ payload: { type: "text" }, schema: repeated }) }),
    data: { code: "x" },
  });

  assert.equal(once.message, "Wrong");
});

test("a wrong node of a rich text is one error at the field", async () => {
  const editor = {
    CellComponent: "", FieldComponent: "", generateImportMap: () => {}, outputSchema: () => ({}), validate: () => true,
  };
  const errors = await errorsOf({
    fields: compiled({
      body: field.richText({
        payload: { editor },
        schema: z.object({ root: z.object({ children: z.array(z.object({ type: z.string() })) }) }),
      }),
    }),
    data: { body: { root: { children: [{ type: 1 }] } } },
  });

  assert.deepEqual(errors.map(({ path }) => path), ["body"]);
  assert.ok(errors[0].message.startsWith("root.children.0.type: "), errors[0].message);
});

test("a draft follows the draft rule of Payload", async () => {
  const write = {
    fields: compiled({ code: field.text({ pattern: tenDigits }), title: field.text({ trim: true }) }),
    data: { code: "12", title: "  Draft  " },
    draft: true,
  };

  const saved = await writeDocument({ ...write, drafts: true });

  assert.equal(saved.code, "12");
  assert.equal(saved.title, "Draft");
  assert.deepEqual(await pathsOf({ ...write, drafts: { validate: true } }), ["code"]);
  assert.deepEqual(await pathsOf({ ...write, draft: false, drafts: true }), ["code"]);
});

test("a stored draft with a wrong value cannot be published", async () => {
  assert.deepEqual(await pathsOf({
    fields: compiled({ code: field.text({ pattern: tenDigits }) }),
    doc: { _status: "draft", code: "12" },
    data: { _status: "published" },
    drafts: true,
    operation: "update",
  }), ["code"]);
});

test("a group that is not an object is refused, in a draft too", async () => {
  const group = field.group({ payload: { label: { fa: "گروه", en: "Group" } }, fields: { note: field.text() } });

  for (const value of ["x", 1, ["x"]]) {
    for (const draft of [false, true]) {
      const [error, ...others] = await errorsOf({
        fields: compiled({ g: group }), data: { g: value }, draft, drafts: true, language: "fa",
      });

      assert.deepEqual(others, []);
      assert.equal(error.path, "g");
      assert.equal(error.label, "گروه");
    }
  }
});

test("a label without the panel language falls back to another language", async () => {
  const labelOf = async (label, language) => {
    const [error] = await errorsOf({ fields: compiled({ g: field.group({ payload: { label }, fields: {} }) }), data: { g: "x" }, language });

    return error.label;
  };

  assert.equal(await labelOf({ en: "Group", de: "Gruppe" }, "fa"), "Group");
  assert.equal(await labelOf({ de: "Gruppe" }, "fa"), "Gruppe");
  assert.equal(await labelOf(({ t }) => t("custom:group"), "fa"), "fa:custom:group");
  assert.equal(await labelOf(false, "fa"), undefined);
});

test("the validate of the host gets the parsed value after the canonical check", async () => {
  const values = [];
  const fields = () => compiled({
    code: field.text({
      trim: true,
      minLength: 2,
      payload: {
        validate: (value) => {
          values.push(value);

          return value === "taken" ? "Already taken" : true;
        },
      },
    }),
  });

  assert.deepEqual((await errorsOf({ fields: fields(), data: { code: " taken " } })).map(({ message }) => message), ["Already taken"]);
  assert.deepEqual(values, ["taken"]);
  await pathsOf({ fields: fields(), data: { code: "x" } });
  assert.deepEqual(values, ["taken"]);
  assert.equal(await fields()[0].validate(" ab ", { event: "submit" }), true);
  assert.deepEqual(values, ["taken", "ab"]);
  await writeDocument({ fields: fields(), data: { code: "" } });
  assert.deepEqual(values, ["taken", "ab", null]);
});

test("a rule in the factory option is reported with the others, a validate around the compiled one alone", async () => {
  const amount = { amount: field.number({ minimum: 1 }) };
  const taken = (value) => value !== "1" || "Already taken";
  const data = (code) => ({ code, amount: 0 });
  const inOption = compiled({ code: field.text({ pattern: /^\d+$/u, payload: { validate: taken } }), ...amount });

  for (const code of ["x", "1"]) assert.deepEqual(await pathsOf({ fields: inOption, data: data(code) }), ["amount", "code"]);

  const [code, other] = compiled({ code: field.text({ pattern: /^\d+$/u }), ...amount });
  const around = async (value, options) => (await code.validate(value, options)) === true || "Only digits";
  const [error, ...others] = await errorsOf({ fields: [{ ...code, validate: around }, other], data: data("x") });

  assert.deepEqual(others, []);
  assert.equal(error.path, "code");
  assert.notEqual(error.message, "Only digits");
});

test("a validate of the host replaces the checks of Payload, a rule in the schema keeps them", async () => {
  const reserved = "Choose another code.";
  const isFree = (value) => value !== "0" || reserved;
  const own = field.text({ required: true, trim: true, payload: { validate: isFree } });
  const empty = [{}, { code: null }, { code: "" }];

  // As with a native field: nobody asks for the value any more, unless the function of the host does.
  for (const data of empty) {
    const { code = null } = await writeDocument({ fields: compiled({ code: own }), data });

    assert.equal(code, data.code ?? null);
  }

  const asksPayload = (value, options) => {
    const answer = isFree(value);

    return answer === true ? text(value, options) : answer;
  };

  for (const definition of [
    field.text({ required: true, trim: true, payload: { validate: asksPayload } }),
    field.text({ required: true, trim: true, schema: (schema) => schema.refine((value) => value !== "0", reserved) }),
  ]) {
    const messageOf = async (data) => (await errorsOf({ fields: compiled({ code: definition }), data })).map(({ message }) => message);

    for (const data of empty) assert.deepEqual(await messageOf(data), ["en:validation:required"]);
    assert.deepEqual(await messageOf({ code: " 0 " }), [reserved]);
    assert.equal((await writeDocument({ fields: compiled({ code: definition }), data: { code: " 1 " } })).code, "1");
  }
});

test("the configuration of Zod gives the words of a canonical message, but not those of a date bound", async () => {
  const before = z.config().customError;
  const minimum = "2026-01-01T00:00:00Z";
  const fields = compiled({
    code: field.text({ pattern: tenDigits }),
    bounded: field.date({ minimum, maximum: "2026-12-31T23:59:59Z" }),
    own: field.date({ schema: (schema) => schema.refine((value) => Date.parse(value) >= Date.parse(minimum), "Too early") }),
  });
  const messagesOf = async (data) => Object.fromEntries(
    (await errorsOf({ fields, data })).map(({ message, path }) => [path, message]),
  );

  z.config({ customError: () => "Translated" });
  try {
    const early = "2025-01-01T00:00:00Z";

    assert.deepEqual(
      await messagesOf({ code: "x", bounded: early, own: early }),
      { code: "Translated", bounded: "Date is before minimum", own: "Too early" },
    );
    assert.deepEqual(
      await messagesOf({ code: "x", bounded: "2027-01-01T00:00:00Z", own: new Date("nope") }),
      { code: "Translated", bounded: "Date is after maximum", own: "Invalid date" },
    );
    assert.equal((await messagesOf({ bounded: "2026-01-01" })).bounded, "Translated");
  } finally {
    z.config({ customError: before });
  }
});

test("the default validate of Payload still runs", async () => {
  const errors = await errorsOf({
    fields: compiled({
      text: field.native({ payload: { type: "text", maxLength: 2 }, schema: z.string() }),
      none: field.select({ values: ["a"], required: true }),
    }),
    data: { text: "abc" },
  });

  assert.deepEqual(
    errors.map(({ message, path }) => [path, message]).sort(),
    [["none", "en:validation:required"], ["text", "en:validation:shorterThanMax"]],
  );
});

test("a virtual field without its own validate passes", async () => {
  const [total] = compiled({ total: field.native({ payload: { type: "text", required: true, virtual: true }, schema: z.string() }) });

  assert.equal(await total.validate(undefined, { ...total, req: {} }), true);
});

test("a getter validate is read at the call, not during compilation", async () => {
  let reads = 0;
  const payload = {};

  Object.defineProperty(payload, "validate", {
    configurable: true,
    enumerable: true,
    get() {
      reads += 1;
      return () => "From the getter";
    },
  });

  const [code] = compiled({ code: field.text({ payload }) });

  assert.equal(reads, 0);
  assert.equal(await code.validate("x", {}), "From the getter");
  assert.equal(reads, 1);

  const [frozen] = compiled({ code: field.text({ payload: Object.freeze(payload) }) });

  assert.equal(await frozen.validate("x", {}), "From the getter");
});

test("a replaced validate does not switch the canonical rule off", async () => {
  const [code, , rows] = compiled({
    code: field.text({ trim: true, pattern: tenDigits, payload: { label: "Code" } }),
    other: field.text(),
    rows: field.array({ minRows: 2, fields: { label: field.text({ maxLength: 1 }) } }),
  });
  const validate = () => true;

  for (const replacement of [validate, undefined]) {
    const fields = [{ ...code, validate: replacement }];

    assert.deepEqual(
      (await errorsOf({ fields, data: { code: "12" } })).map(({ label, path }) => [path, label]),
      [["code", "Code"]],
    );
    assert.equal((await writeDocument({ fields, data: { code: " 0123456789 " } })).code, "0123456789");
    assert.equal((await writeDocument({ fields, data: { code: "" } })).code, null);
    assert.equal((await writeDocument({ fields, data: { code: "12" }, draft: true, drafts: true })).code, "12");
  }
  assert.deepEqual(await pathsOf({ fields: [{ ...rows, validate }], data: { rows: [{ label: "a" }] } }), ["rows"]);
  assert.deepEqual(await pathsOf({ fields: [{ ...rows, validate }], data: { rows: [{ label: "a" }, { label: "bc" }] } }), ["rows.1.label"]);
});

test("a hidden field is still checked, except in a draft", async () => {
  const wrong = { hidden: "12" };
  const fields = () => compiled({ hidden: field.text({ pattern: tenDigits, payload: { label: "Hidden", ...hidden } }) });

  assert.deepEqual(
    (await errorsOf({ fields: fields(), data: wrong })).map(({ label, path }) => [path, label]),
    [["hidden", "Hidden"]],
  );
  assert.equal((await writeDocument({ fields: fields(), data: wrong, draft: true, drafts: true })).hidden, "12");
  assert.deepEqual(await pathsOf({ fields: fields(), data: wrong, draft: true, drafts: { validate: true } }), ["hidden"]);
});

test("the fields inside a hidden container are still checked", async () => {
  const child = () => ({ d: field.text({ maxLength: 1 }), needed: field.text({ required: true }) });
  const containers = {
    g: [field.group({ payload: hidden, fields: child() }), (d) => ({ d }), "g.d"],
    r: [field.array({ payload: hidden, fields: child() }), (d) => [{ d: "x" }, { d }], "r.1.d"],
    b: [field.blocks({ payload: hidden, blocks: { hero: { fields: child() } } }), (d) => [{ blockType: "hero", d }], "b.0.d"],
  };

  for (const [name, [definition, valueOf, path]] of Object.entries(containers)) {
    const fields = () => compiled({ [name]: definition });

    assert.deepEqual(await pathsOf({ fields: fields(), data: { [name]: valueOf("xy") } }), [path]);
    // As with native fields, a hidden required field may stay empty.
    await writeDocument({ fields: fields(), data: { [name]: valueOf("x") } });
    await writeDocument({ fields: fields(), data: { [name]: valueOf("xy") }, draft: true, drafts: true });
  }
});

test("a field inside a hidden container of the host is still checked", async () => {
  const child = () => compiled({ d: field.text({ maxLength: 1 }) });
  const rule = { condition: (data, siblingData, { blockData }) => data.kind === "shown" && siblingData.off !== true && blockData?.off !== true };
  const cases = [
    [[{ type: "row", admin: rule, fields: child() }], { d: "xy" }, "d"],
    [[{ type: "collapsible", label: "C", admin: rule, fields: [{ type: "row", fields: child() }] }], { d: "xy" }, "d"],
    [[{ type: "tabs", tabs: [{ label: "A", fields: [] }, { name: "t", admin: rule, fields: child() }] }], { t: { d: "xy" } }, "t.d"],
    [[{ type: "group", name: "g", admin: rule, fields: [{ type: "row", fields: child() }] }], { g: { d: "xy" } }, "g.d"],
    [[{ type: "array", name: "r", fields: [{ type: "row", admin: rule, fields: child() }] }], { r: [{ d: "x" }, { d: "xy", off: true }], kind: "shown" }, "r.1.d"],
    [
      [{ type: "blocks", name: "b", blocks: [{ slug: "x", fields: [] }, { slug: "y", fields: [{ type: "row", admin: rule, fields: child() }] }] }],
      { b: [{ blockType: "y", d: "xy", off: true }], kind: "shown" },
      "b.0.d",
    ],
  ];

  for (const [fields, data, path] of cases) assert.deepEqual(await pathsOf({ fields, data }), [path]);

  assert.deepEqual(await pathsOf({
    blocks: [{ slug: "shared", fields: [{ type: "row", admin: rule, fields: child() }] }],
    fields: [{ type: "blocks", name: "b", blockReferences: ["shared"], blocks: [] }],
    data: { b: [{ blockType: "shared", d: "xy" }] },
  }), ["b.0.d"]);
});

test("a field inside a block of a rich text is checked, also when the rich text or a row is hidden", async () => {
  const write = ({ body = {}, d = "xy", row = {}, ...rest } = {}) => ({
    fields: [{
      name: "body",
      type: "richText",
      ...body,
      editor: lexicalEditor({
        features: [BlocksFeature({
          blocks: [{ slug: "note", fields: [{ type: "row", ...row, fields: compiled({ d: field.text({ maxLength: 1 }) }) }] }],
        })],
      }),
    }],
    data: {
      body: {
        root: {
          type: "root",
          children: [{ type: "block", version: 2, fields: { blockType: "note", id: "1", d } }],
          direction: null,
          format: "",
          indent: 0,
          version: 1,
        },
      },
    },
    ...rest,
  });

  for (const place of [{ row: hidden }, { body: hidden }, {}]) {
    assert.ok((await pathsOf(write(place))).includes("body.d"));
    assert.equal((await writeDocument(write({ ...place, d: "x" }))).body.root.children[0].fields.d, "x");
    assert.equal(
      (await writeDocument(write({ ...place, draft: true, drafts: true }))).body.root.children[0].fields.d,
      "xy",
    );
  }
});

test("a hook that changes the input of a condition does not switch the check off", async () => {
  // Payload asks the condition while `kind` is still "no", and the guard runs when it is "shown".
  const kind = { name: "kind", type: "text", hooks: { beforeChange: [() => "shown"] } };
  const rule = { admin: { condition: (data) => data.kind === "shown" } };
  const slow = { hooks: { beforeChange: [async ({ value }) => value] } };
  const child = () => field.text({ maxLength: 1 });
  const cases = [
    [compiled({ g: field.group({ payload: rule, fields: { d: child() } }) }), { g: { d: "xy" } }, "g.d"],
    [[{ type: "group", name: "g", ...slow, ...rule, fields: compiled({ d: child() }) }], { g: { d: "xy" } }, "g.d"],
    [compiled({ d: field.text({ maxLength: 1, payload: { ...rule, ...slow } }) }), { d: "xy" }, "d"],
  ];

  for (const [fields, data, path] of cases) {
    assert.deepEqual(await pathsOf({ fields: [kind, ...fields], data: { kind: "no", ...data } }), [path]);
  }
});

test("errors inside containers without a condition are collected with the others", async () => {
  const child = () => field.text({ maxLength: 1 });

  assert.deepEqual(await pathsOf({
    blocks: [{ slug: "shared", fields: [{ type: "row", fields: compiled({ d: child() }) }] }],
    fields: [
      { type: "row", fields: compiled({ a: child() }) },
      { type: "collapsible", label: "C", fields: [{ type: "tabs", tabs: [{ label: "A", fields: compiled({ b: child() }) }, { name: "t", fields: compiled({ d: child() }) }] }] },
      { type: "blocks", name: "s", blockReferences: ["shared"], blocks: [] },
      ...compiled({
        g: field.group({ fields: { d: child() } }),
        r: field.array({ fields: { d: child() } }),
        x: field.blocks({ blocks: { hero: { fields: { d: child() } }, other: { fields: { d: child() } } } }),
      }),
    ],
    data: {
      a: "xy",
      b: "xy",
      t: { d: "xy" },
      s: [{ blockType: "shared", d: "xy" }],
      g: { d: "xy" },
      r: [{ d: "x" }, { d: "xy" }],
      x: [{ blockType: "hero", d: "x" }, { blockType: "other", d: "xy" }],
    },
  }), ["a", "b", "g.d", "r.1.d", "s.0.d", "t.d", "x.1.d"]);
});

test("a wrong value under a condition that shows the field is refused", async () => {
  const shown = { admin: { condition: () => true } };
  const child = () => field.text({ maxLength: 1 });

  for (const [fields, data, path] of [
    [[{ type: "row", ...shown, fields: compiled({ a: child() }) }], { a: "xy" }, "a"],
    [compiled({ b: field.text({ maxLength: 1, payload: shown }) }), { b: "xy" }, "b"],
    [compiled({ g: field.group({ payload: shown, fields: { d: child() } }) }), { g: { d: "xy" } }, "g.d"],
  ]) assert.deepEqual(await pathsOf({ fields, data }), [path]);
});

test("a document with a stored value that breaks a rule goes to the trash", async () => {
  const [code] = compiled({ code: field.text({ pattern: tenDigits, payload: hidden }) });
  const [open] = compiled({ open: field.text({ pattern: tenDigits }) });
  const write = {
    fields: [code, { ...open, validate: () => true }],
    doc: { code: "12", open: "12" },
    operation: "update",
    trash: true,
  };
  const deletedAt = "2026-01-01T00:00:00.000Z";

  assert.equal((await writeDocument({ ...write, data: { deletedAt } })).code, "12");
  assert.deepEqual(await pathsOf({ ...write, data: { deletedAt, code: "13" } }), ["code"]);
  assert.deepEqual(await pathsOf({ ...write, doc: { code: "12" }, data: {} }), ["code"]);

  const trashed = { ...write, doc: { code: "12", deletedAt, _status: "draft" }, drafts: true };

  assert.equal((await writeDocument({ ...trashed, data: { deletedAt: null } })).code, "12");
  assert.deepEqual(await pathsOf({ ...trashed, data: { deletedAt: null, _status: "published" } }), ["code"]);
});

test("unpublishing all locales does not check a stored value that the write does not send", async () => {
  const [code] = compiled({ code: field.text({ pattern: tenDigits, payload: hidden }) });
  const [open] = compiled({ open: field.text({ pattern: tenDigits }) });
  const write = {
    fields: [code, { ...open, validate: () => true }],
    doc: { _status: "published", code: "12", open: "12" },
    drafts: { validate: true },
    operation: "update",
    unpublishAllLocales: true,
  };

  assert.equal((await writeDocument({ ...write, data: { _status: "draft" } })).code, "12");
  assert.deepEqual(await pathsOf({ ...write, data: { _status: "draft", code: "13" } }), ["code"]);
  assert.deepEqual(await pathsOf({ ...write, doc: { _status: "draft", code: "12" }, data: { _status: "published" } }), ["code"]);
});

test("the admin form gets no false error while someone types", async () => {
  const t = (key) => key;
  const ask = (definition, value, event = "onChange") => {
    const [compiledField] = compiled({ value: definition });

    return compiledField.validate(value, { ...compiledField, event, req: { payload: { config: {} }, t } });
  };
  const blocks = { hero: { fields: {} } };

  assert.equal(await ask(field.array({ minRows: 1, fields: {} }), 2), true);
  assert.equal(await ask(field.array({ minRows: 3, required: true, fields: {} }), 2), "validation:requiresAtLeast");
  assert.equal(await ask(field.blocks({ minRows: 1, blocks }), 2), true);
  assert.equal(await ask(field.text({ pattern: tenDigits }), ""), true);
  assert.equal(await ask(field.text({ pattern: tenDigits, required: true }), ""), "validation:required");
  assert.equal(await ask(field.native({ payload: { type: "text" }, schema: z.string().min(2) }), ""), true);
  assert.equal(await ask(field.text({ trim: true, pattern: /^\d+$/u }), " 12 "), true);
  assert.equal(typeof await ask(field.text({ pattern: tenDigits }), "12"), "string");
  assert.equal(typeof await ask(field.array({ minRows: 1, fields: {} }), 2, "submit"), "string");
});

test("locale all normalizes and checks each locale", async () => {
  const [title] = compiled({
    title: field.native({ payload: { type: "text", localized: true }, schema: z.string().trim().min(2) }),
  });
  const write = { fields: [title], localization, locale: "all" };

  assert.deepEqual((await writeDocument({ ...write, data: { title: { fa: " ab ", en: "cd" } } })).title, { fa: "ab", en: "cd" });
  assert.deepEqual((await writeDocument({ ...write, data: { title: { fa: " ab " } } })).title, { fa: "ab" });
  assert.deepEqual(await pathsOf({ ...write, data: { title: { fa: "a", en: "cd" } } }), ["title"]);

  // A key that is no locale, for example of a removed one, does not stop the others. Payload does not store it.
  assert.deepEqual((await writeDocument({ ...write, data: { title: { fa: " ab ", zz: "q" } } })).title, { fa: "ab" });

  // The guard answers for a replaced validate and for a hidden field.
  for (const changed of [{ ...title, validate: () => true }, { ...title, ...hidden }]) {
    assert.deepEqual(
      (await writeDocument({ ...write, fields: [changed], data: { title: { fa: " ab ", en: "cd" } } })).title,
      { fa: "ab", en: "cd" },
    );
    assert.deepEqual(
      (await errorsOf({ ...write, fields: [changed], data: { title: { fa: "a", en: "cd" } } })).map(({ label, path }) => [path, label]),
      [["title", "Title (fa)"]],
    );
    assert.deepEqual(await pathsOf({ ...write, fields: [changed], data: { title: { fa: "a", zz: "q" } } }), ["title"]);
    assert.deepEqual((await writeDocument({ ...write, fields: [changed], data: { title: { fa: " ab ", zz: "q" } } })).title, { fa: "ab" });
  }
});

test("locale all leaves the value of a field that is not localized whole", async () => {
  assert.deepEqual(await pathsOf({
    fields: compiled({ code: field.text() }), localization, locale: "all", data: { code: { fa: "ab" } },
  }), ["code"]);
});

test("a field without a canonical schema stays as it is", () => {
  const validate = () => true;
  const [plain, own] = compiled({
    plain: field.native({ payload: { type: "json" } }),
    own: field.native({ payload: { type: "json", validate } }),
  });

  assert.deepEqual(plain, { name: "plain", type: "json" });
  assert.equal(own.validate, validate);
  assert.equal("hooks" in own, false);
});

test("the guard is the last beforeChange hook and consumer hooks keep their place", () => {
  const beforeChange = ({ value }) => value;
  const afterRead = ({ value }) => value;
  const [title] = compiled({ title: field.text({ payload: { hooks: { afterRead: [afterRead], beforeChange: [beforeChange] } } }) });

  assert.equal(title.hooks.beforeChange.length, 2);
  assert.equal(title.hooks.beforeChange[0], beforeChange);
  assert.deepEqual(title.hooks.afterRead, [afterRead]);
});
