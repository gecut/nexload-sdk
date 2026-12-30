import assert from "node:assert/strict";

import { isDefinedError } from "../../dist/errors/index.js";
import { allowedOrigin } from "./fixture.mjs";

/** The JSON text of `value`, filled with spaces to exactly `bytes` bytes. */
function jsonOfSize (value, bytes) {
  const text = JSON.stringify(value).padEnd(bytes);

  assert.equal(Buffer.byteLength(text), bytes);

  return text;
}

/** Runs the cases that hold on every database, on a fixture of `createOperationsFixture`. */
export async function runCases (t, fixture) {
  const { baseURL, client, token, wire } = fixture;
  const authorized = { headers: { Authorization: `JWT ${token}` } };
  const orderCount = async () => (await fixture.payload.count({ collection: "orders" })).totalDocs;

  /** Sends `body` as it is to a path below `/api`, with the token of the buyer unless `headers` say otherwise. */
  const post = (path, body, headers = authorized.headers) => fixture.fetch(`${baseURL}${path}`, {
    body,
    headers: { "Content-Type": "application/json", ...headers },
    method: "POST",
  });

  await t.test("a success holds the declared output and nothing else", async () => {
    const result = await client.orders.create(
      { item: "laptop", orderId: "ord-success-1", quantity: 2 },
      authorized
    );
    assert.deepEqual(result, { orderId: "ord-success-1" });

    const response = wire.at(-1);
    assert.equal(response.status, 200);
    const body = JSON.parse(response.text);
    assert.deepEqual(
      Object.keys(body),
      ["orderId"],
      "success returns exactly { orderId } with no other keys on the wire"
    );
    assert.equal(body.orderId, "ord-success-1");

    const { docs } = await fixture.payload.find({ collection: "orders", where: { orderId: { equals: "ord-success-1" } } });
    assert.deepEqual(docs.map(({ item, quantity }) => ({ item, quantity })), [{ item: "laptop", quantity: 2 }]);
  });

  await t.test("a call without a user is refused with 401", async () => {
    const before = await orderCount();

    await assert.rejects(
      async () => client.orders.create({
        item: "laptop",
        orderId: "ord-unauth-2",
        quantity: 1,
      }),
      (error) => {
        assert.equal(error.status, 401);
        assert.equal(error.code, "UNAUTHORIZED");
        assert.equal(error.defined, false);
        return true;
      }
    );
    assert.equal(await orderCount(), before);
  });

  await t.test("invalid input is refused with 422", async () => {
    await assert.rejects(
      async () => client.orders.create({ orderId: 99999 }, authorized),
      (error) => {
        assert.equal(error.status, 422);
        assert.equal(error.code, "INPUT_VALIDATION_FAILED");
        assert.equal(error.defined, false);
        return true;
      }
    );
  });

  await t.test("a declared error arrives with its decoded data", async () => {
    await assert.rejects(
      async () => client.orders.create(
        { item: "laptop", orderId: "ord-stock-3", quantity: 50 },
        authorized
      ),
      (error) => {
        assert.equal(isDefinedError(error, "OUT_OF_STOCK"), true);
        assert.equal(error.code, "OUT_OF_STOCK");
        assert.equal(error.status, 400);
        assert.equal(error.defined, true);
        assert.deepEqual(error.data, { available: 3 });
        return true;
      }
    );
  });

  await t.test("two sets on one base path are both reachable, each with its own limit", async () => {
    const create = await post("/operations/orders/create", jsonOfSize({ orderId: "ord-size-1" }, 200));
    assert.equal(create.status, 200);
    assert.deepEqual(await create.json(), { orderId: "ord-size-1" });

    const largeNote = await post("/operations/orders/note", jsonOfSize({ text: "hi" }, 200));
    assert.equal(largeNote.status, 413);
    assert.equal((await largeNote.json()).code, "PAYLOAD_TOO_LARGE");

    const note = await post("/operations/orders/note", jsonOfSize({ text: "hi" }, 20));
    assert.equal(note.status, 200);
    assert.deepEqual(await note.json(), { length: 2 });
  });

  await t.test("an unknown operation gets Payload's own 404", async () => {
    const response = await post("/operations/orders/unknown", "{}");

    assert.equal(response.status, 404);
    assert.match((await response.json()).message, /^Route not found/u);
  });

  await t.test("letter case and a trailing slash still reach the operation", async () => {
    for (const path of ["/operations/ORDERS/Create", "/operations/orders/create/"]) {
      const body = JSON.stringify({ orderId: `ord-${path}` });
      const response = await post(path, body);
      assert.equal(response.status, 200, path);
      assert.deepEqual(await response.json(), { orderId: `ord-${path}` }, path);

      const refused = await post(path, body, {});
      assert.equal(refused.status, 401, path);
      assert.equal((await refused.json()).code, "UNAUTHORIZED", path);
    }
  });

  await t.test("a base path that starts with a collection slug is not reachable", async () => {
    const path = "/orders/archive";
    assert.ok(fixture.payload.config.endpoints.some((endpoint) => endpoint.method === "post" && endpoint.path === "/orders/:operation(archive)"));

    const response = await post(path, "{}");
    assert.equal(response.status, 404);
    assert.match((await response.json()).message, /^Route not found/u);
  });

  await t.test("CORS headers are on 200, 204, 401, 422 and the preflight", async () => {
    const origin = { Origin: allowedOrigin };
    const buyer = { ...authorized.headers, ...origin };
    const valid = JSON.stringify({ orderId: "ord-cors-1" });

    const responses = [
      [200, await post("/operations/orders/create", valid, buyer)],
      [204, await post("/operations/orders/ping", undefined, buyer)],
      [401, await post("/operations/orders/create", valid, origin)],
      [422, await post("/operations/orders/create", "{}", buyer)],
      // Payload answers 200 for a path without an own preflight, so 204 shows that this one is ours.
      [204, await fixture.fetch(`${baseURL}/operations/orders/create`, {
        headers: { ...origin, "Access-Control-Request-Method": "POST" },
        method: "OPTIONS",
      })],
    ];

    for (const [status, response] of responses) {
      assert.equal(response.status, status);
      assert.equal(response.headers.get("access-control-allow-origin"), allowedOrigin, String(status));
    }

    const foreign = await post("/operations/orders/create", valid, { ...buyer, Origin: "https://other.example.com" });
    assert.equal(foreign.status, 200);
    assert.equal(foreign.headers.get("access-control-allow-origin"), null);
  });
}
