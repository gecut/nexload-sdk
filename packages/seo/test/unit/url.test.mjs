import assert from "node:assert/strict";
import test from "node:test";
import { toRedirectKey } from "../../dist/index.js";
import {
  assertSiteUrl,
  canonicalUrlOf,
  encodePath,
  isSelfCanonical,
  normalizeRedirectFrom,
  toAbsoluteUrl,
  tryAssetUrl,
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

test("toRedirectKey keeps an encoded character that would end the path", () => {
  assert.equal(toRedirectKey("/blog/c%23"), "/blog/c%23");
  assert.equal(toRedirectKey("/blog/c%3f%3Fd"), "/blog/c%3F%3Fd");
  assert.equal(toRedirectKey("/blog/a%20b%20"), "/blog/a b%20");
  assert.equal(toRedirectKey("/old//"), "/old");
  assert.equal(toRedirectKey("//"), "/");
});

test("a redirect key is the key of itself", () => {
  const parts = ["a", "/", "%2F", "?", "%3F", "#", "%23", " ", "%20", "%", "%25", "%FF", "%C2%A0", "س"];
  const paths = parts.flatMap((a) => parts.flatMap((b) => parts.map((c) => `/x${a}${b}${c}`)));

  for (const path of paths) {
    const key = toRedirectKey(path);

    assert.equal(toRedirectKey(key), key, path);
    assert.equal(normalizeRedirectFrom(key, "https://shop.example"), key, `from ${path}`);
  }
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

test("encodePath keeps the characters that a path may hold", () => {
  assert.equal(encodePath("/shop/a,b:c@d;e=f+g$h&i"), "/shop/a,b:c@d;e=f+g$h&i");
  assert.equal(encodePath("/shop/a%2Cb"), "/shop/a,b");
  assert.equal(encodePath("/shop/a%2cb%3a%40"), "/shop/a,b:@");
  assert.equal(encodePath("/a%2Fb"), "/a%2Fb");
  assert.equal(encodePath("/a%3Fb%23c"), "/a%3Fb%23c");
  assert.equal(encodePath("/a%252Cb"), "/a%252Cb");
  // A segment that is not valid UTF-8 follows the same rule.
  assert.equal(encodePath("/off/%FF,a:b@c%2Cd"), "/off/%FF,a:b@c,d");
  // The query keeps its escapes.
  assert.equal(encodePath("/s?q=a%2Cb%26c"), "/s?q=a%2Cb%26c");
});

test("toAbsoluteUrl keeps a full URL as the URL parser writes it", () => {
  const site = "https://shop.example";
  const image = "https://img.example/sig/rs:fill:300:300/plain/s3://b/a.jpg@webp?x=a%2Cb";

  assert.equal(toAbsoluteUrl(site, image), image);
  assert.equal(
    toAbsoluteUrl(site, "https://img.example/a%2Cb%7Ec.jpg?sig=a/b,c%2f"),
    "https://img.example/a%2Cb%7Ec.jpg?sig=a/b,c%2f",
  );
  assert.equal(
    toAbsoluteUrl(site, "https://img.example/f_auto,q_auto/کفش.jpg#top"),
    "https://img.example/f_auto,q_auto/%DA%A9%D9%81%D8%B4.jpg",
  );
});

test("a protocol-relative image keeps its host, and a path never changes the host", () => {
  assert.equal(tryAssetUrl("https://shop.example", "//cdn.example/a.jpg"), "https://cdn.example/a.jpg");
  assert.equal(tryAssetUrl("http://localhost:3000", "//cdn.example/a.jpg"), "http://cdn.example/a.jpg");
  assert.equal(tryAssetUrl("https://shop.example", "/a.jpg"), "https://shop.example/a.jpg");
  assert.equal(tryAssetUrl("https://shop.example", "https://"), undefined);
  assert.equal(tryAssetUrl("https://shop.example", "//"), undefined);
  assert.equal(new URL(toAbsoluteUrl("https://shop.example", "//x/y")).host, "shop.example");
});

test("a canonical that differs by one trailing slash is the page itself", () => {
  const site = "https://shop.example";
  const page = { id: "1", path: "/a", title: "t", meta: { canonicalUrl: "/a/" } };

  assert.equal(isSelfCanonical(page, site), true);
  assert.equal(canonicalUrlOf(page, site), "https://shop.example/a");

  const slashed = { ...page, path: "/a/", meta: { canonicalUrl: "https://shop.example/a" } };
  assert.equal(isSelfCanonical(slashed, site), true);
  assert.equal(canonicalUrlOf(slashed, site), "https://shop.example/a/");

  const withQuery = { ...page, path: "/a?p=2", meta: { canonicalUrl: "/a/?p=2" } };
  assert.equal(isSelfCanonical(withQuery, site), true);
  assert.equal(canonicalUrlOf(withQuery, site), "https://shop.example/a?p=2");

  const home = { ...page, path: "/", meta: { canonicalUrl: "https://shop.example" } };
  assert.equal(isSelfCanonical(home, site), true);
  assert.equal(canonicalUrlOf(home, site), "https://shop.example/");

  const otherPage = { ...page, meta: { canonicalUrl: "/a/?p=2" } };
  assert.equal(isSelfCanonical(otherPage, site), false);
  assert.equal(canonicalUrlOf(otherPage, site), "https://shop.example/a/?p=2");
  assert.equal(isSelfCanonical({ ...page, meta: { canonicalUrl: "/a//" } }, site), false);
  assert.equal(isSelfCanonical({ ...page, meta: { canonicalUrl: "/" } }, site), false);
});

test("both spellings of a legal character name the same page", () => {
  const site = "https://shop.example";
  const page = { id: "1", path: "/a,b", title: "t" };

  for (const canonicalUrl of ["/a%2Cb", "https://shop.example/a%2Cb", "https://shop.example/a,b/"]) {
    const doc = { ...page, meta: { canonicalUrl } };
    assert.equal(isSelfCanonical(doc, site), true, canonicalUrl);
    assert.equal(canonicalUrlOf(doc, site), "https://shop.example/a,b", canonicalUrl);
  }
});

test("normalizeRedirectFrom gives the key that a lookup asks for", () => {
  const cases = [
    ["/old/", "/old"],
    [" /old ", "/old"],
    ["old", "/old"],
    ["/blog/%D8%B3%D9%84%D8%A7%D9%85", "/blog/سلام"],
    ["/old?a=1#top", "/old"],
    ["/blog/c%23", "/blog/c%23"],
    ["/x%3Fy", "/x%3Fy"],
    ["/blog/a%20", "/blog/a%20"],
    ["/a//", "/a"],
    ["https://shop.example/x%3Fy?a=1", "/x%3Fy"],
    ["https://shop.example/old/?a=1", "/old"],
    ["https://shop.example/blog/%D8%B3%D9%84%D8%A7%D9%85", "/blog/سلام"],
    ["https://shop.example", "/"],
    ["/", "/"],
  ];

  for (const [value, expected] of cases) {
    const key = normalizeRedirectFrom(value, "https://shop.example/");

    assert.equal(key, expected, value);
    assert.equal(normalizeRedirectFrom(key, "https://shop.example"), key, `${value} twice`);
  }
});

test("normalizeRedirectFrom never turns another address into the home page", () => {
  for (const value of ["https://other.example/old", "https://shop.example/?p=12", "/?p=12", "?p=12", "#top"]) {
    assert.equal(normalizeRedirectFrom(value, "https://shop.example"), value);
  }

  assert.equal(normalizeRedirectFrom("   ", "https://shop.example"), "");
});

test("a lone percent sign is escaped in every form of a URL", () => {
  const site = "https://shop.example";

  assert.equal(toAbsoluteUrl(site, "/100%.jpg?q=5%"), "https://shop.example/100%25.jpg?q=5%25");
  assert.equal(toAbsoluteUrl(site, "https://cdn.example/100%.jpg?q=5%"), "https://cdn.example/100%25.jpg?q=5%25");
  assert.equal(tryAssetUrl(site, "//cdn.example/100%.jpg"), "https://cdn.example/100%25.jpg");
  assert.equal(toAbsoluteUrl(site, "https://cdn.example/a%2Cb%25.jpg"), "https://cdn.example/a%2Cb%25.jpg");
});
