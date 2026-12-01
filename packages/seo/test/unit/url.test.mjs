import assert from "node:assert/strict";
import test from "node:test";
import { toRedirectKey } from "../../dist/index.js";
import {
  assertSiteUrl,
  canonicalUrlOf,
  encodePath,
  isSelfCanonical,
  toAbsoluteUrl,
  validateCanonicalInput,
} from "../../dist/internal.js";

test("encodePath encodes each segment once", () => {
  const expected = "/blog/%D8%B3%D9%84%D8%A7%D9%85";
  assert.equal(encodePath("/blog/سلام"), expected);
  assert.equal(encodePath("/blog/%D8%B3%D9%84%D8%A7%D9%85"), expected);
  assert.equal(encodePath("/off/100%25"), "/off/100%25");
  assert.equal(encodePath("/off/100%"), "/off/100%25");
  assert.equal(encodePath("/a%2Fb/c"), "/a%2Fb/c");
  assert.equal(encodePath("/shop?q=کفش#top"), "/shop?q=%DA%A9%D9%81%D8%B4");
  assert.equal(encodePath(""), "/");
  assert.equal(encodePath("/items?q=red+shoes"), "/items?q=red+shoes");
  assert.equal(encodePath("/items?q=red%2Bshoes"), "/items?q=red%2Bshoes");
  assert.equal(encodePath("/off/%D8%B3-100%"), "/off/%D8%B3-100%25");
  assert.equal(encodePath("/off/%FF"), "/off/%FF");
  assert.equal(encodePath("/catalog/a/../item"), "/catalog/item");
  assert.equal(encodePath("/a/./b/../../c"), "/c");
  assert.equal(encodePath("/../x"), "/x");
  assert.equal(encodePath("/old/%2e%2e/item"), "/item");
  assert.equal(encodePath("/a/%2E/b"), "/a/b");
});

test("toRedirectKey decodes segments but keeps separators and percent literal", () => {
  assert.equal(toRedirectKey("/blog/%D8%B3%D9%84%D8%A7%D9%85"), "/blog/سلام");
  assert.equal(toRedirectKey("/blog/سلام"), "/blog/سلام");
  assert.equal(toRedirectKey("/a%2Fb/c"), "/a%2Fb/c");
  assert.equal(toRedirectKey("/off/100%25"), "/off/100%25");
  assert.equal(toRedirectKey("/off/%D8%B3-100%"), "/off/س-100%25");
  assert.equal(toRedirectKey("/old/?x=1#f"), "/old");
});

test("assertSiteUrl accepts https origins and http localhost only", () => {
  assert.equal(assertSiteUrl("https://shop.example/"), "https://shop.example");
  assert.equal(assertSiteUrl("http://localhost:3000"), "http://localhost:3000");
  assert.equal(assertSiteUrl("http://127.0.0.1:3000"), "http://127.0.0.1:3000");
  for (const bad of [
    "http://shop.example",
    "https://shop.example/path",
    "https://u:p@shop.example",
    "ftp://x",
    "nope",
  ]) {
    assert.throws(() => assertSiteUrl(bad), TypeError);
  }
});

test("validateCanonicalInput", () => {
  const site = "https://shop.example";
  for (const ok of [
    undefined,
    null,
    "",
    "/shop/a",
    "https://shop.example/shop/a",
    "https://shop.example/shop/a?p=2",
    "HTTPS://shop.example/item",
  ]) {
    assert.equal(validateCanonicalInput(ok, site), true);
  }
  for (const bad of [
    "https://other.example/a",
    "http://shop.example/a",
    "/a#frag",
    "https://u:p@shop.example/a",
    "shop/a",
    "//evil.example/a",
    "blob:https://shop.example/x",
  ]) {
    assert.equal(typeof validateCanonicalInput(bad, site), "string");
  }
  assert.equal(
    validateCanonicalInput("https://u:p@shop.example/a", site),
    "Canonical URL must not contain credentials",
  );
  assert.equal(typeof validateCanonicalInput("https://", site), "string");
  assert.equal(
    validateCanonicalInput("https://other.example/a", site, "fa"),
    "یک مسیر که با / شروع میشود یا آدرس https روی https://shop.example وارد کنید",
  );
  assert.equal(
    validateCanonicalInput("/a#frag", site, "fa"),
    "آدرس کنونیکال نباید # داشته باشد",
  );
  assert.equal(
    validateCanonicalInput("https://u:p@shop.example/a", site, "fa"),
    "آدرس کنونیکال نباید نام کاربری یا رمز داشته باشد",
  );
});

test("toAbsoluteUrl normalizes paths and full URLs", () => {
  const site = "https://shop.example";
  assert.equal(toAbsoluteUrl(site, "/blog/سلام"), "https://shop.example/blog/%D8%B3%D9%84%D8%A7%D9%85");
  assert.equal(
    toAbsoluteUrl(site, "https://shop.example/blog/%D8%B3%D9%84%D8%A7%D9%85"),
    "https://shop.example/blog/%D8%B3%D9%84%D8%A7%D9%85",
  );
  assert.equal(toAbsoluteUrl(site, "HTTPS://shop.example/item"), "https://shop.example/item");
  assert.equal(toAbsoluteUrl(site, "/off/100%25"), "https://shop.example/off/100%25");
  assert.throws(
    () => toAbsoluteUrl(site, "https://"),
    (err) => err instanceof TypeError && err.message === "Invalid absolute URL",
  );
  for (const nonWeb of ["data:image/png;base64,AAAA", "ftp://files.example/a.jpg", "mailto:a@b.example"]) {
    assert.throws(
      () => toAbsoluteUrl(site, nonWeb),
      (err) => err instanceof TypeError && err.message === "Invalid absolute URL",
    );
  }
});

test("canonicalUrlOf and isSelfCanonical", () => {
  const site = "https://shop.example";
  const doc = { id: "1", path: "/blog/سلام", title: "t", meta: {} };
  assert.equal(canonicalUrlOf(doc, site), "https://shop.example/blog/%D8%B3%D9%84%D8%A7%D9%85");
  assert.equal(isSelfCanonical(doc, site), true);
  assert.equal(
    isSelfCanonical({ ...doc, meta: { canonicalUrl: "/blog/%D8%B3%D9%84%D8%A7%D9%85" } }, site),
    true,
  );
  assert.equal(isSelfCanonical({ ...doc, meta: { canonicalUrl: "/other" } }, site), false);
  assert.equal(
    isSelfCanonical(
      {
        id: "1",
        path: "/catalog/a/../item",
        title: "t",
        meta: { canonicalUrl: "https://shop.example/catalog/item" },
      },
      site,
    ),
    true,
  );
  assert.equal(
    isSelfCanonical(
      {
        id: "1",
        path: "/old/%2e%2e/item",
        title: "t",
        meta: { canonicalUrl: "https://shop.example/item" },
      },
      site,
    ),
    true,
  );
  assert.equal(
    canonicalUrlOf({ ...doc, meta: { canonicalUrl: "https://" } }, site),
    "https://shop.example/blog/%D8%B3%D9%84%D8%A7%D9%85",
  );
  assert.equal(
    canonicalUrlOf({ ...doc, meta: { canonicalUrl: "https://other.example/x" } }, site),
    "https://shop.example/blog/%D8%B3%D9%84%D8%A7%D9%85",
  );
});
