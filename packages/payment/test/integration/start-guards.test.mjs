import assert from "node:assert/strict";
import test from "node:test";

import { oldClient } from "./old-contract.mjs";
import { money, operationCode, paid, setup } from "./verify-helpers.mjs";

// What a start and the readers of an attempt check when its method, card or invoice changed since.
const h = await setup({ pluginOptions: { blockWhileVerifying: true } });

test.after(() => h.destroy());

const MINUTE = 60_000;
const auth = { headers: { Authorization: `Bearer ${h.serviceToken}` } };
const setMethod = (id, data) => h.payload.update({ collection: "payment-methods", id, data });
const refused = operationCode("METHOD_UNAVAILABLE");
let seq = 0;
/** Starts another attempt on the invoice of `attempt`. */
const startAgain = (attempt, input = {}) => h.replay({ ...attempt, idempotencyKey: `again-${(seq += 1)}`, ...input });

test("replaying a created attempt needs its method enabled", async () => {
  const attempt = await h.created();

  await setMethod(attempt.methodId, { isEnabled: false });
  await assert.rejects(h.replay(attempt), refused);
  assert.equal((await h.getAttempt(attempt.attemptId)).status, "created");

  await setMethod(attempt.methodId, { isEnabled: true });
  assert.equal((await h.replay(attempt)).attemptId, attempt.attemptId);

  // A type that the plugin no longer registers has nobody who could reconcile the payment.
  await h.setColumns("payment-attempts", attempt.attemptId, { methodSnapshot_type: "mock-gone" });
  await assert.rejects(h.replay(attempt), refused);
});

test("a customer at the provider keeps the redirect of a method that was disabled", async () => {
  const attempt = await h.redirected();

  await setMethod(attempt.methodId, { isEnabled: false });

  const replayed = await h.replay(attempt);

  assert.equal(replayed.status, "redirected");
  assert.equal(replayed.redirect.url, `https://mock.test/pay/${attempt.authority}`);
});

test("replaying a card-to-card attempt needs its card enabled", async () => {
  const card = (last, isEnabled = true) => ({ number: `603799000000000${last}`, holderName: `H${last}`, bankName: "Melli", isEnabled });
  const cards = (...list) => setMethod(attempt.methodId, { cards: list });
  const attempt = await h.created({ type: "card-to-card", methodData: { cards: [card(1), card(2)] } });
  const replayRefused = () =>
    assert.rejects(h.replay(attempt), (error) => {
      assert.equal(JSON.stringify(error, Object.getOwnPropertyNames(error)).includes(card(1).number), false);

      return refused(error);
    });
  const replayGivesCard = async () => assert.equal((await h.replay(attempt)).card.number, card(1).number);

  await replayGivesCard();
  await cards(card(1), card(2, false));
  await replayGivesCard();
  await cards(card(1, false), card(2));
  await replayRefused();
  await cards(card(2));
  await replayRefused();
  await cards(card(2), card(1));
  await replayGivesCard();
  await setMethod(attempt.methodId, { isEnabled: false });
  await replayRefused();
  assert.equal((await h.getAttempt(attempt.attemptId)).status, "created");
});

test("blockWhileVerifying refuses a second payment inside the window", async () => {
  const inProgress = operationCode("VERIFICATION_IN_PROGRESS");
  const first = await h.redirected();
  const second = await startAgain(first);

  // The first customer may have pressed Back, so an attempt that is only `redirected` blocks nothing.
  assert.equal(second.status, "created");

  await h.begin(first.attemptId);
  await assert.rejects(startAgain(first), inProgress);

  // The attempt that was started before gets no redirect either.
  await assert.rejects(h.attach(second.attemptId), operationCode("INVALID_TRANSITION"));
  await assert.rejects(h.replay({ ...first, idempotencyKey: `again-${seq - 1}` }), inProgress);
  assert.equal((await h.getAttempt(second.attemptId)).status, "created");

  // Another invoice is not affected.
  assert.equal((await h.created()).attemptId !== undefined, true);

  // The window of the mock provider is 10 minutes, and the margin 5.
  await h.age(first.attemptId, 14 * MINUTE);
  await assert.rejects(startAgain(first), inProgress);
  await h.age(first.attemptId, 2 * MINUTE);
  assert.equal((await startAgain(first)).status, "created");

  // The payment that was verified still settles, and the closed invoice is what a new start hears about.
  await h.begin(first.attemptId);
  assert.equal((await h.record(first.attemptId, paid())).invoiceStatus, "paid");
  await assert.rejects(startAgain(first), operationCode("INVOICE_NOT_OPEN"));
});

test("blockWhileVerifying lets a repeated callback of the same attempt through", async () => {
  const attempt = await h.verifying();

  assert.equal((await h.begin(attempt.attemptId)).state, "verify");
  assert.equal((await h.replay(attempt)).status, "verifying");
  assert.equal((await h.record(attempt.attemptId, paid())).attemptStatus, "paid");
});

test("blockWhileVerifying and an API of the version before: no second payment, and the first one goes on", async () => {
  const first = await h.verifying();
  const old = oldClient(h.payload, h.serviceToken).payment;
  const input = { ownerId: String(h.owner.id), invoiceId: first.invoiceId, methodId: first.methodId, idempotencyKey: "old-api", expectedPayable: money(1_000_000) };

  // The old contract has no such code, so its API hears of an error that it does not know.
  await assert.rejects(old.startAttempt(input), (error) => (error?.code ?? error?.cause?.code) !== "INVOICE_NOT_OPEN");
  assert.equal(await h.count("payment-attempts", { invoice: { equals: first.invoiceId } }), 1);
  assert.equal((await old.recordVerification({ attemptId: first.attemptId, result: paid() })).invoiceStatus, "paid");
});

test("a sandbox attempt that has not reached the provider is not started once its method is live", async () => {
  const attempt = await h.created();

  await setMethod(attempt.methodId, { mode: "live" });
  await assert.rejects(h.replay(attempt), refused);

  // Back in sandbox, the same key goes on.
  await setMethod(attempt.methodId, { mode: "sandbox" });
  assert.equal((await h.replay(attempt)).mode, "sandbox");
});

test("a mode change does not reach payments already started", async () => {
  const items = [{ id: "sku-1", title: "Item", quantity: 1, unitPrice: money(1_000_000) }];

  // `null` is an attempt from before the column: it has only the mode of its method.
  for (const [stored, expected] of [["live", "live"], [null, "sandbox"]]) {
    const attempt = await h.created({ type: "mock-bnpl", items, methodData: { mode: "live" } });
    const { attemptId } = attempt;

    assert.equal((await h.getAttempt(attemptId)).methodSnapshot.mode, "live");
    await setMethod(attempt.methodId, { mode: "sandbox" });
    await h.setColumns("payment-attempts", attemptId, { methodSnapshot_mode: stored });

    assert.equal((await h.replay(attempt)).mode, expected);
    await h.attach(attemptId);
    assert.equal((await h.replay(attempt)).mode, expected);
    assert.equal((await h.begin(attemptId)).mode, expected);

    await h.age(attemptId, 10 * MINUTE);

    const { attempts } = await h.client.payment.listStuckAttempts({ limit: 100 }, auth);

    assert.equal(attempts.find((listed) => listed.attemptId === attemptId).mode, expected);

    // A wrong amount queues a cancel at the provider.
    await h.record(attemptId, paid(money(999_000)));
    // Without the method, the task still knows where its payment is.
    if (stored) await h.payload.delete({ collection: "payment-methods", id: attempt.methodId });

    const { tasks } = await h.client.payment.claimTasks({ limit: 50, leaseMs: MINUTE }, auth);

    assert.equal(tasks.find((task) => task.attemptId === attemptId).mode, expected);
  }
});

test("a task of a deleted method keeps the mode of its attempt", async () => {
  const items = [{ id: "sku-1", title: "Item", quantity: 1, unitPrice: money(1_000_000) }];
  const attempt = await h.verifying({ type: "mock-bnpl", items });

  await h.record(attempt.attemptId, paid(money(999_000)));
  await h.payload.delete({ collection: "payment-methods", id: attempt.methodId });

  const { tasks } = await h.client.payment.claimTasks({ limit: 50, leaseMs: MINUTE }, auth);
  const task = tasks.find((candidate) => candidate.attemptId === attempt.attemptId);

  assert.equal(task.mode, "sandbox");
  assert.equal(task.sealedCredentials, null);
});
