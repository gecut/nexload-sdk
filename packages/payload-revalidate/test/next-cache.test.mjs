/**
 * Runs the exported handler against the real `next/cache.js` and the real default cache of the
 * installed Next.js. The internal modules give what a server gives to a route handler: a work
 * store, and the run of the pending revalidations after the response.
 */
import "next/dist/server/node-environment-baseline.js";

import assert from "node:assert/strict";
import { test } from "node:test";

import cache from "next/cache.js";
import workStorage from "next/dist/server/app-render/work-async-storage.external.js";
import configShared from "next/dist/server/config-shared.js";
import revalidationUtils from "next/dist/server/revalidation-utils.js";
import cacheHandlers from "next/dist/server/use-cache/handlers.js";

import { createTestLogger } from "@nexload-sdk/logger/testing";

import { createRevalidateHandler } from "../dist/next/index.js";

const HOUR_MS = 3_600_000;
const profiles = configShared.defaultConfig.cacheLife;

cacheHandlers.initializeCacheHandlers(1024 * 1024);

const defaultCache = cacheHandlers.getCacheHandler("default");

/** Runs `callback` like a route handler and applies what it revalidated. */
async function inRoute(callback) {
  const store = {
    route: "/api/revalidate",
    page: "/api/revalidate/route",
    incrementalCache: { revalidateTag: async () => {} },
    cacheLifeProfiles: profiles,
  };
  const result = await workStorage.workAsyncStorage.run(store, callback);

  await revalidationUtils.executeRevalidates(store);

  return { result, pending: store.pendingRevalidatedTags ?? [] };
}

/** Each request gets a new handler, like two routes of one app or a handler built inside `POST`. */
function post(body) {
  const { logger } = createTestLogger();

  return inRoute(() =>
    createRevalidateHandler({ allowUnsigned: true, logger })(
      new Request("http://localhost/api/revalidate", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(body),
      }),
    ),
  );
}

/** A clock for the cache, which reads `performance`. */
function mockClock(t) {
  let elapsed = 0;
  const start = performance.now();

  t.mock.method(performance, "now", () => start + elapsed);

  return {
    tick(ms) {
      elapsed += ms;
    },
  };
}

async function cacheEntry(key, tag, profile) {
  await defaultCache.set(
    key,
    Promise.resolve({
      value: new Blob(["old page"]).stream(),
      tags: [tag],
      timestamp: performance.timeOrigin + performance.now(),
      ...profile,
    }),
  );
}

test("the handler gives next/cache.js the mode of each tag, and the paths", async () => {
  const { result, pending } = await post({
    tags: ["binding:list", "binding:a"],
    paths: [{ path: "/shop/[slug]", type: "page" }, { path: "/shop/a" }],
    expire: ["binding:a"],
  });

  assert.equal(result.status, 200);
  assert.deepEqual(
    pending.map(({ tag, profile }) => [tag, profile]),
    [
      ["binding:list", "max"],
      ["binding:a", { expire: 0 }],
      ["_N_T_/shop/[slug]/page", undefined],
      ["_N_T_/shop/a", undefined],
    ],
  );
});

for (const [name, profile, hours] of [
  ["days", profiles.days, 1],
  ["weeks", profiles.weeks, 25],
  ["max", profiles.max, 25],
  ["max", profiles.max, 29 * 24],
  ["never", { ...profiles.max, revalidate: 0xfffffffe }, 400 * 24],
]) {
  test(`an expired entry stays away after a max ${hours} h later: revalidate ${name}`, async (t) => {
    const clock = mockClock(t);
    const expired = `expired:${name}:${hours}`;
    const control = `control:${name}:${hours}`;

    await cacheEntry(expired, expired, profile);
    await cacheEntry(control, control, profile);
    assert.ok(await defaultCache.get(expired));

    clock.tick(1000);
    await post({ tags: [expired], expire: [expired] });
    await inRoute(() => cache.revalidateTag(control, { expire: 0 }));
    clock.tick(1);
    assert.equal(await defaultCache.get(expired), undefined);
    assert.equal(await defaultCache.get(control), undefined);

    clock.tick(hours * HOUR_MS);
    await post({ tags: [expired] });
    await inRoute(() => cache.revalidateTag(control, "max"));
    clock.tick(1);
    assert.equal(await defaultCache.get(expired), undefined);
    // Without the memory the same two calls serve the old entry again, so this test can fail.
    assert.ok(await defaultCache.get(control));
  });
}
