import assert from "node:assert/strict";
import test from "node:test";

import { createTestLogger } from "@nexload-sdk/logger/testing";

import { SmsError } from "../../dist/index.js";
import { createPendingReports } from "../../dist/server/pending-reports.js";

const input = (messageId, claimedAt = "2026-01-01T00:00:00.000Z") => ({ messageId, claimedAt, providerId: "1", providerType: "mock", result: { outcome: "sent" } });

/** Kept results in front of `answer(input)`, which stands for CMS. `reported` holds the id of every call. */
function setup(answer) {
  const { entries, logger } = createTestLogger({ level: "debug" });
  const reported = [];
  const cms = {
    reportMessage: async (report) => {
      reported.push(report.messageId);

      return answer(report);
    },
  };
  const pending = createPendingReports({ cms, log: logger, callCms: (operation) => operation(new AbortController().signal) });

  return { pending, reported, events: (name) => entries.filter((entry) => entry.event === name) };
}

const down = () => { throw new Error("CMS is down"); };

test("a report that CMS answers is not kept", async () => {
  const { pending } = setup(() => ({ status: "sent" }));

  assert.deepEqual(await pending.send(input("1")), { status: "sent" });
  assert.equal(pending.get("1"), undefined);
  assert.equal(await pending.flush(), true);
});

test("a failed report rejects and is kept with its last claim", async () => {
  const { pending } = setup(down);

  await assert.rejects(pending.send(input("1")), /CMS is down/);
  await assert.rejects(pending.send(input("1", "2026-01-01T00:05:00.000Z")), /CMS is down/);
  assert.deepEqual(pending.ids(), ["1"]);
  assert.equal(pending.get("1").claimedAt, "2026-01-01T00:05:00.000Z");
});

test("a final result stays while CMS says that the message is claimed again", async () => {
  let answer = { status: "claimed" };
  const { pending, reported } = setup(() => answer);

  for (const outcome of ["sent", "failed"]) {
    const report = { ...input(outcome), result: outcome === "sent" ? { outcome } : { outcome, code: "INVALID_RECEPTOR" } };

    answer = { status: "claimed" };
    assert.deepEqual(await pending.send(report), answer);
    assert.deepEqual(pending.get(outcome), report);
    // CMS answered, so it is up: the result holds up no new work, however often it is reported.
    for (let flush = 1; flush <= 6; flush++) assert.equal(await pending.flush(), true);
    assert.deepEqual(pending.ids(), [outcome]);

    answer = { status: outcome };
    assert.equal(await pending.flush(), true);
    assert.deepEqual(pending.ids(), []);
  }

  assert.equal(reported.length, 16);
});

test("a message that was sent stays known when it is queued again", async () => {
  const { pending } = setup(() => ({ status: "queued" }));

  await pending.send(input("1"));
  assert.deepEqual(pending.ids(), ["1"]);
  // An admin can have queued this one again after it failed.
  await pending.send({ ...input("2"), result: { outcome: "failed", code: "INVALID_RECEPTOR" } });
  assert.deepEqual(pending.ids(), ["1"]);
});

test("a retry that CMS answered is not kept", async () => {
  for (const status of ["queued", "claimed", "failed"]) {
    const { pending } = setup(() => ({ status }));

    await pending.send({ ...input("1"), result: { outcome: "retry", code: "PROVIDER_ERROR" } });
    assert.deepEqual(pending.ids(), [], status);
  }
});

test("the result of a deleted message is gone, not kept", async () => {
  let deleted = false;
  const { pending, events } = setup(() => { throw deleted ? new SmsError("MESSAGE_NOT_FOUND") : new Error("CMS is down"); });

  await assert.rejects(pending.send(input("1")));
  deleted = true;
  assert.equal(await pending.flush(), true);
  assert.deepEqual(pending.ids(), []);
  assert.equal(await pending.send(input("2")), "gone");
  assert.deepEqual(events("sms.message.report_gone").map((entry) => [entry.level, entry.messageId]), [["debug", "1"], ["debug", "2"]]);
});

test("flush stops at a result that failed less than 5 times and starts with the next one", async () => {
  const { pending, reported } = setup(down);

  for (const id of ["1", "2", "3"]) await assert.rejects(pending.send(input(id)));
  reported.length = 0;

  // Three results with one failure each: a flush makes one call, until all have 4.
  for (let flush = 1; flush <= 9; flush++) assert.equal(await pending.flush(), false, `flush ${flush}`);
  assert.deepEqual(reported, ["1", "2", "3", "1", "2", "3", "1", "2", "3"]);
  assert.equal(await pending.flush(), true);
  assert.equal(reported.length, 12);
});

test("flush reports the others past a result that always fails", async () => {
  let up = false;
  const { pending, reported } = setup(({ messageId }) => (up && messageId !== "1" ? { status: "sent" } : down()));

  for (let failure = 1; failure <= 5; failure++) await assert.rejects(pending.send(input("1")));
  await assert.rejects(pending.send(input("2")));
  up = true;
  reported.length = 0;
  assert.equal(await pending.flush(), true);
  assert.deepEqual(reported, ["1", "2"]);
  assert.deepEqual(pending.ids(), ["1"]);
});

test("flush makes at most 3 failed calls and reports what it did not reach as open", async () => {
  const { pending, reported, events } = setup(down);

  for (let id = 1; id <= 4; id++) for (let failure = 1; failure <= 5; failure++) await assert.rejects(pending.send(input(String(id))));
  await assert.rejects(pending.send(input("5")));
  reported.length = 0;
  assert.equal(await pending.flush(), false, "result 5 was not tried");
  assert.deepEqual(reported, ["1", "2", "3"]);
  assert.deepEqual(events("sms.report.repeat_failed").map(({ level, pending: open, messageIds }) => [level, open, messageIds]), [["warn", 5, ["1", "2", "3"]]]);
});

test("the last flush goes past a failed result and still ends after 3 failed calls", async () => {
  const { pending, reported } = setup(down);

  for (let id = 1; id <= 4; id++) await assert.rejects(pending.send(input(String(id))));
  reported.length = 0;
  assert.equal(await pending.flush({ last: true }), false);
  assert.deepEqual(reported, ["1", "2", "3"]);
});

test("the last flush starts with the results that failed least", async () => {
  let up = false;
  const { pending, reported } = setup(({ messageId }) => (up && messageId === "4" ? { status: "sent" } : down()));

  for (let id = 1; id <= 3; id++) for (let failure = 1; failure <= 5; failure++) await assert.rejects(pending.send(input(String(id))));
  await assert.rejects(pending.send(input("4")));
  up = true;
  reported.length = 0;
  await pending.flush({ last: true });
  assert.deepEqual(reported, ["4", "1", "2", "3"]);
  assert.deepEqual(pending.ids(), ["1", "2", "3"]);
});

test("at most 100 results are kept, and the oldest leaves with an error", async () => {
  const { pending, events } = setup(down);

  for (let id = 1; id <= 101; id++) await assert.rejects(pending.send(input(String(id))));
  assert.equal(pending.ids().length, 100);
  assert.equal(pending.get("1"), undefined);
  assert.deepEqual(events("sms.report.dropped").map((entry) => [entry.level, entry.messageId]), [["error", "1"]]);
});
