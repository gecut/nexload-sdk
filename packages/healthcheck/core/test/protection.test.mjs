import assert from "node:assert/strict";
import test from "node:test";
import { HEALTH_ERROR_CODES } from "../dist/index.js";
import { createHealthRoute } from "../dist/http.js";

const INVALID_CONFIG = "HEALTHCHECK_INVALID_CONFIG";

function guarded(protect) {
  let runs = 0;
  const route = createHealthRoute({
    run: async () => {
      runs += 1;

      return {
        service: { name: "web" },
        scope: "diagnostics",
        status: "ok",
        durationMs: 1,
        summary: { criticalFailed: 0 },
        checks: [],
        metrics: [],
      };
    },
  }, { scope: "diagnostics", protect });
  const call = (method, headers) => route[method](new Request("https://example.com/api/diagnostics", { method, headers }));

  return {
    runs: () => runs,
    get: (headers) => call("GET", headers),
    head: (headers) => call("HEAD", headers),
    status: async (headers) => (await call("GET", headers)).status,
  };
}

const base64 = (value) => Buffer.from(value).toString("base64");
const refuses = (protect, message) => assert.throws(() => guarded(protect), { name: INVALID_CONFIG, message });

test("bearer token", async () => {
  const route = guarded({ bearerToken: "abc" });

  assert.equal(await route.status({ authorization: "Bearer abc" }), 200);
  assert.equal(await route.status({ authorization: "bearer  abc" }), 200);
  assert.equal(route.runs(), 2);

  for (const authorization of ["Bearer abd", "Bearer abcd", "Bearer ab", "Bearer", "abc", "Bearerabc", "Basic abc"]) {
    assert.equal(await route.status({ authorization }), 401, authorization);
  }

  assert.equal(await route.status(), 401);
  assert.equal(route.runs(), 2);

  // A token from a secret file ends with a line break, which a header never carries.
  assert.equal(await guarded({ bearerToken: "abc\n" }).status({ authorization: "Bearer abc" }), 200);
});

test("missing token", async () => {
  for (const bearerToken of [undefined, "", "  "]) {
    refuses({ bearerToken }, /bearer/i);
    refuses({ bearerToken, onMissingToken: "throw" }, /bearer/i);

    const route = guarded({ bearerToken, onMissingToken: "unavailable" });
    const [get, head] = [await route.get({ authorization: "Bearer " }), await route.head()];

    assert.equal(get.status, 503);
    assert.equal(get.headers.has("www-authenticate"), false);
    assert.deepEqual(await get.json(), {
      code: HEALTH_ERROR_CODES.HEALTHCHECK_TOKEN_MISSING,
      message: "Healthcheck token is not configured.",
    });
    assert.equal(head.status, 503);
    assert.equal(await head.text(), "");

    for (const { headers } of [get, head]) assert.equal(headers.get("cache-control"), "no-store, max-age=0");

    assert.equal(route.runs(), 0);
  }

  assert.equal(HEALTH_ERROR_CODES.HEALTHCHECK_TOKEN_MISSING, "HEALTHCHECK_TOKEN_MISSING");

  const configured = guarded({ bearerToken: "abc", onMissingToken: "unavailable" });
  assert.equal(await configured.status({ authorization: "Bearer abc" }), 200);
  assert.equal(await configured.status(), 401);
});

test("onMissingToken alone is no protection", () => {
  refuses({ onMissingToken: "unavailable" }, /at least one/);
  refuses({}, /at least one/);
});

test("onMissingToken without a bearerToken key is refused next to another policy", async () => {
  const addresses = { allowIps: ["10.0.0.1"], trustProxy: true };

  for (const onMissingToken of ["unavailable", "throw"]) {
    refuses({ onMissingToken, ...addresses }, /onMissingToken needs bearerToken/);
  }

  const unset = guarded({ bearerToken: undefined, onMissingToken: "unavailable", ...addresses });
  assert.equal(await unset.status({ "x-forwarded-for": "10.0.0.1" }), 503);
});

test("basic auth", async () => {
  const route = guarded({ basicAuth: { username: "ops", password: "a:b" } });
  const status = (value) => route.status({ authorization: value });

  assert.equal(await status(`Basic ${base64("ops:a:b")}`), 200);
  assert.equal(await status(`basic ${base64("ops:a:b")}`), 200);
  assert.equal(await status(`Basic ${base64("ops:a")}`), 401);
  assert.equal(await status(`Basic ${base64("dev:a:b")}`), 401);
  assert.equal(await status(`Basic ${base64("ops")}`), 401);
  assert.equal(await status("Basic %%%"), 401);
  assert.equal(await status(`Bearer ${base64("ops:a:b")}`), 401);
  assert.equal(await route.status(), 401);

  const persian = guarded({ basicAuth: { username: "مدیر", password: "رمز" } });
  assert.equal(await persian.status({ authorization: `Basic ${base64("مدیر:رمز")}` }), 200);
  assert.equal(await persian.status({ authorization: `Basic ${Buffer.from([0xff, 0x3a, 0xfe]).toString("base64")}` }), 401);
});

test("basic auth needs both parts and no bearer token", () => {
  refuses({ basicAuth: { username: " ", password: "x" } }, /non-empty/);
  refuses({ basicAuth: { username: "ops", password: "" } }, /non-empty/);
  refuses({ bearerToken: "abc", basicAuth: { username: "ops", password: "x" } }, /cannot share/);
});

test("a refusal names its scheme", async () => {
  const cases = [
    [{ bearerToken: "abc" }, 'Bearer realm="health"'],
    [{ basicAuth: { username: "ops", password: "x" } }, 'Basic realm="health", charset="UTF-8"'],
    [{ allowIps: ["10.0.0.1"], trustProxy: true }, null],
  ];

  for (const [protect, challenge] of cases) {
    const route = guarded(protect);
    const response = await route.get();

    assert.equal(response.status, 401);
    assert.equal(response.headers.get("www-authenticate"), challenge);
    assert.equal(response.headers.get("cache-control"), "no-store, max-age=0");
    assert.deepEqual(await response.json(), { code: "HEALTHCHECK_ROUTE_UNAUTHORIZED", message: "Unauthorized." });
    assert.equal((await route.head()).headers.get("www-authenticate"), challenge);
  }
});

test("addresses", async () => {
  const status = (protect, address, header = "x-forwarded-for") => guarded({ trustProxy: true, ...protect })
    .status(address === undefined ? undefined : { [header]: address });

  assert.equal(await status({ allowIps: ["10.0.0.1"] }, "10.0.0.1"), 200);
  assert.equal(await status({ allowIps: ["10.0.0.1"] }, "10.0.0.2"), 401);
  assert.equal(await status({ allowIps: ["10.0.0.1"] }), 401);

  assert.equal(await status({ allowCidrs: ["10.0.0.1/32"] }, "10.0.0.1"), 200);
  assert.equal(await status({ allowCidrs: ["10.0.0.1/32"] }, "10.0.0.2"), 401);
  assert.equal(await status({ allowCidrs: ["200.1.2.9/24"] }, "200.1.2.255"), 200);
  assert.equal(await status({ allowCidrs: ["200.1.2.9/24"] }, "200.1.3.0"), 401);
  assert.equal(await status({ allowCidrs: ["0.0.0.0/0"] }, "255.255.255.255"), 200);
  assert.equal(await status({ allowCidrs: ["0.0.0.0/0"] }, "unknown"), 401);
  assert.equal(await status({ allowCidrs: ["0.0.0.0/0"] }), 401);

  const both = { allowIps: ["10.0.0.1", "11.0.0.1"], allowCidrs: ["10.0.0.0/8"] };
  assert.equal(await status(both, "10.0.0.1"), 200);
  assert.equal(await status(both, "11.0.0.1"), 401);
  assert.equal(await status(both, "10.0.0.2"), 401);

  assert.equal(await status({ allowIps: ["10.0.0.1"], proxyHeader: "x-real-ip" }, "10.0.0.1", "x-real-ip"), 200);
  assert.equal(await status({ allowIps: ["10.0.0.1"], proxyHeader: "x-real-ip" }, "10.0.0.1"), 401);

  const withToken = guarded({ bearerToken: "abc", allowIps: ["10.0.0.1"], trustProxy: true });
  assert.equal(await withToken.status({ authorization: "Bearer abc", "x-forwarded-for": "10.0.0.1" }), 200);
  assert.equal(await withToken.status({ authorization: "Bearer abc" }), 401);
  assert.equal(await withToken.status({ "x-forwarded-for": "10.0.0.1" }), 401);
});

test("the address is counted from the right", async () => {
  const forwarded = (value) => ({ "x-forwarded-for": value });
  const protect = { allowIps: ["10.0.0.7"], trustProxy: true };

  assert.equal(await guarded(protect).status(forwarded("203.0.113.9, 10.0.0.7")), 200);
  assert.equal(await guarded(protect).status(forwarded("10.0.0.7, 203.0.113.9")), 401);

  const twoHops = guarded({ ...protect, trustedProxyHops: 2 });
  assert.equal(await twoHops.status(forwarded("10.0.0.7, 198.51.100.1")), 200);
  assert.equal(await twoHops.status(forwarded("10.0.0.7")), 401);

  for (const trustedProxyHops of [0, 1.5, -1]) refuses({ ...protect, trustedProxyHops }, /trustedProxyHops/);
});

test("a malformed address or range is refused", () => {
  const ranges = [
    "10.0.0.0/",
    "10.0.0.0",
    "10.0.0.0/33",
    "10.0.0.0/8/9",
    "10..0.1/8",
    "0x0a.0.0.0/8",
    "010.0.0.0/8",
    "10.0.0.0/8 ",
    "10.0.0.256/8",
    "10.0.0/8",
    "10.0.0.0/1e1",
    "",
  ];

  for (const range of ranges) refuses({ allowCidrs: ["10.0.0.0/8", range], trustProxy: true }, /CIDR/);
  for (const address of ["", "10.0.0", "10.0.0.256", "010.0.0.1", "10.0.0.1 ", "::1"]) {
    refuses({ allowIps: [address], trustProxy: true }, /IPv4/);
  }

  refuses({ allowIps: ["10.0.0.1"] }, /trustProxy/);
});
