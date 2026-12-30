import assert from "node:assert/strict";
import test from "node:test";

import { setup } from "./fixture.mjs";

const MESSAGES = "sms-messages";
const CODE = "482913";
const notes = { slug: "notes", access: { read: () => true }, fields: [{ name: "message", type: "relationship", relationTo: MESSAGES }] };

const h = await setup({ configure: (config) => ({ ...config, collections: [...config.collections, notes] }) });

test.after(() => h.destroy());

const queue = (template, token) => h.enqueue({ template, to: "09121234567", tokens: { token } }).then(({ id }) => id);
const otp = await queue("otp", CODE);
const notice = await queue("notice", "A");

/** Every way to name columns in `select` that leaves `sensitive` out, or tries to. */
const SELECTS = {
  "no select": "",
  "tokens only": "select[tokens]=true",
  "a key inside tokens": "select[tokens][token]=true",
  "tokens and the receptor": "select[tokens]=true&select[receptor]=true",
  "all but sensitive": "select[sensitive]=false",
  "tokens, without sensitive": "select[tokens]=true&select[sensitive]=false",
  "all but another field": "select[template]=false",
};

test("no select shows the tokens of a sensitive message over REST", async () => {
  const note = await h.payload.create({ collection: "notes", data: { message: (await h.message(otp)).id } });

  for (const [label, select] of Object.entries(SELECTS)) {
    const paths = [`/${MESSAGES}/${otp}?${select}`, `/${MESSAGES}?${select}`, `/notes/${note.id}?depth=1&${select.replaceAll("select[", `populate[${MESSAGES}][`)}`];

    for (const path of paths) {
      const { status, body } = await h.rest("GET", path, { user: h.admin });

      assert.equal(status, 200, path);
      assert.doesNotMatch(JSON.stringify(body), new RegExp(CODE), `${label}: ${path}`);
    }
  }
});

test("no select shows them in the Local API with access control", async () => {
  for (const select of [undefined, { tokens: true }, { sensitive: false }, { tokens: true, sensitive: false }]) {
    const options = { collection: MESSAGES, ...(select ? { select } : {}), overrideAccess: false, user: h.admin, depth: 0 };

    assert.equal((await h.payload.findByID({ ...options, id: otp })).tokens, undefined, JSON.stringify(select));
    for (const doc of (await h.payload.find({ ...options, where: { id: { equals: otp } } })).docs) assert.equal(doc.tokens, undefined, JSON.stringify(select));
  }

  await assert.rejects(h.payload.findDistinct({ collection: MESSAGES, field: "tokens", overrideAccess: false, user: h.admin }));
});

test("no query through a relationship tells whether a code matches", async () => {
  for (const query of ["where[message.tokens][like]=48", "where[message.tokens.token][equals]=482913", "sort=message.tokens"]) {
    const { status } = await h.rest("GET", `/notes?${query}`, { user: h.admin });

    assert.equal(status, 400, query);
  }
});

test("the tokens of any other message stay readable with select", async () => {
  for (const select of ["", "select[tokens]=true", "select[template]=false"]) {
    const { body } = await h.rest("GET", `/${MESSAGES}/${notice}?${select}`, { user: h.admin });

    assert.deepEqual(body.tokens, { token: "A", token10: "" }, select);
  }
});

test("tokens are hidden when nothing says that the message is not sensitive", async () => {
  const id = await queue("notice", CODE);

  // A row that a tool or an import wrote without the flag.
  await h.setColumns(MESSAGES, id, { sensitive: null });

  for (const select of ["", "select[tokens]=true"]) {
    const { body } = await h.rest("GET", `/${MESSAGES}/${id}?${select}`, { user: h.admin });

    assert.equal(body.tokens, undefined, select);
  }
});

test("a delete does not show the tokens it deletes", async () => {
  const { status, body } = await h.rest("DELETE", `/${MESSAGES}/${otp}?select[tokens]=true`, { user: h.admin });

  assert.equal(status, 200);
  assert.doesNotMatch(JSON.stringify(body), new RegExp(CODE));
});
