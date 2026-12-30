---
"@nexload-sdk/sms": minor
---

Queue a message once for each event, and delete old messages. This 0.x minor contains a breaking change.

| Break | Before | After |
| --- | --- | --- |
| Type `EnqueueSmsResult` | `queued: true`, or `reason: "invalid-receptor"` | a third member, `{ queued: false, reason: "duplicate", id }`. It comes only from calls with a key, but an exhaustive check on `reason` must handle it |

**Idempotency key.** A hook or a job that can run twice gives a key. The second call queues nothing, and its transaction stays usable:

```ts
const result = await enqueueSms(req, { template, to, tokens }, { idempotencyKey: `order:${order.id}:created` });
// { queued: false, reason: "duplicate", id } when a message with this key exists
```

A key has 1 to 200 characters and is taken as long as its message exists, also when that message failed. The content is not compared. A rollback frees the key. Hooks that a host added to `sms-messages` do not run for a message with a key, and neither do Payload's field defaults and validation. The key is a new column with a unique index, `null` in existing rows; see the database list of this release.

**Retention.** Nothing is deleted by default. Set the times and call `purgeSmsMessages` from a job of the host:

```ts
smsPlugin({ /* ... */ retention: { sentMs: 30 * 86_400_000, failedMs: 90 * 86_400_000 } });

let result;
do result = await purgeSmsMessages(req);
while (result.more);
```

It deletes `sent` and `failed` messages by their last change, at most 10,000 for each call. A host that counts messages keeps at least the window of that count.

**Operations.** `smsPlugin` passes `onSettled` and `logFailures` on to `createPayloadEndpoints`, so a host can observe the SMS operations.
