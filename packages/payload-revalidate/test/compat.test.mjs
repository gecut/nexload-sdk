import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

import {
  SIGNATURE_HEADER,
  signRevalidateRequest,
  TIMESTAMP_HEADER,
} from "../dist/index.js";
import { createHandler } from "../dist/next/handler.js";
import { chunkBatch, normalizeTargets } from "../dist/wire.js";
import { createHandler as createOldHandler } from "./fixtures/v1.1.0/handler.mjs";

const SECRET = "fixture-secret";
const recorded = JSON.parse(
  readFileSync(new URL("./fixtures/v1.1.0/requests.json", import.meta.url)),
);

function post({ body, timestamp, signature }) {
  return new Request("http://localhost/api/revalidate", {
    method: "POST",
    headers: {
      "content-type": "application/json",
      [TIMESTAMP_HEADER]: timestamp,
      [SIGNATURE_HEADER]: signature,
    },
    body,
  });
}

function recordCalls() {
  const calls = { tags: [], paths: [] };

  return {
    calls,
    deps: {
      revalidateTag: (...args) => calls.tags.push(args),
      revalidatePath: (path, type) =>
        calls.paths.push(type === undefined ? { path } : { path, type }),
    },
  };
}

for (const { name, targets, requests } of recorded) {
  test(`a request of 1.1.0 gives max for each tag: ${name}`, async (t) => {
    t.mock.timers.enable({ apis: ["Date"], now: 0 });

    for (const request of requests) {
      t.mock.timers.setTime(Number(request.timestamp) * 1000);

      const { calls, deps } = recordCalls();
      const res = await createHandler({ secret: SECRET }, deps)(post(request));
      const { tags, paths } = JSON.parse(request.body);

      assert.equal(res.status, 200);
      assert.deepEqual(await res.json(), { revalidated: { tags, paths } });
      assert.deepEqual(
        calls.tags,
        tags.map((tag) => [tag, "max"]),
      );
      assert.deepEqual(calls.paths, paths);
    }
  });

  test(`a body without expired tags is the body of 1.1.0: ${name}`, () => {
    assert.deepEqual(
      chunkBatch(normalizeTargets(targets).batch).map((chunk) =>
        JSON.stringify(chunk),
      ),
      requests.map((request) => request.body),
    );
  });
}

test("the receiver of 1.1.0 accepts a body with expire and revalidates all of its tags", async () => {
  const [batch] = chunkBatch({
    tags: ["catalog", "product:a"],
    paths: [],
    expire: ["product:a"],
  });
  const body = JSON.stringify(batch);

  assert.equal(
    body,
    '{"tags":["catalog","product:a"],"paths":[],"expire":["product:a"]}',
  );

  const { calls, deps } = recordCalls();
  const res = await createOldHandler({ secret: SECRET }, deps)(
    post({ body, ...signRevalidateRequest({ body, secret: SECRET }) }),
  );

  assert.equal(res.status, 200);
  assert.deepEqual(
    calls.tags.map(([tag]) => tag),
    ["catalog", "product:a"],
  );
});

test("a dynamic pattern without a type, as 1.1.0 can send it, does not cost the other targets", async () => {
  const { calls, deps } = recordCalls();
  const body = JSON.stringify({
    tags: ["product:a"],
    paths: [{ path: "/shop/[slug]" }],
  });
  const res = await createHandler({ secret: SECRET }, deps)(
    post({ body, ...signRevalidateRequest({ body, secret: SECRET }) }),
  );

  assert.equal(res.status, 200);
  assert.deepEqual(calls, {
    tags: [["product:a", "max"]],
    paths: [{ path: "/shop/[slug]" }],
  });
});

test("the receiver of 1.1.0 revalidates a tag that send() only names in expire", async () => {
  const { calls, deps } = recordCalls();
  const { batch } = normalizeTargets({
    tags: ["catalog"],
    expire: ["product:a"],
  });
  const body = JSON.stringify(chunkBatch(batch)[0]);
  const res = await createOldHandler({ secret: SECRET }, deps)(
    post({ body, ...signRevalidateRequest({ body, secret: SECRET }) }),
  );

  assert.equal(res.status, 200);
  assert.deepEqual(calls.tags, [["catalog"], ["product:a"]]);
});
