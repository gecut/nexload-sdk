import assert from "node:assert/strict";
import test from "node:test";
import { buildRedirectForm } from "../../dist/index.js";

test("POST redirect form escapes and auto-submits", () => {
  const html = buildRedirectForm({
    method: "POST",
    url: "https://bpm.shaparak.ir/pgwchannel/startpay.mellat",
    fields: { RefId: 'A"<b>' },
  });
  assert.match(html, /method="post"/);
  assert.match(html, /action="https:\/\/bpm\.shaparak\.ir\/pgwchannel\/startpay\.mellat"/);
  assert.match(html, /value="A&quot;&lt;b&gt;"/);
  assert.match(html, /\.submit\(\)/);
  assert.match(html, /id="nexload-payment-redirect"/);
  assert.equal(buildRedirectForm({ method: "GET", url: "https://x" }), "");
});

test("escapes ampersand and single quote in action, names and values", () => {
  const html = buildRedirectForm({ method: "POST", url: "https://x/?a=1&b='2'", fields: { "n&m": "it's & ok" } });
  assert.match(html, /action="https:\/\/x\/\?a=1&amp;b=&#39;2&#39;"/);
  assert.match(html, /name="n&amp;m"/);
  assert.match(html, /value="it&#39;s &amp; ok"/);
});
