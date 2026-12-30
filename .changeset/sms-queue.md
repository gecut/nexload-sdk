---
"@nexload-sdk/sms": minor
---

End expired and lost messages first, send a sensitive message at most once for each claim, and claim a batch in one statement. This 0.x minor contains breaking changes and needs a migration.

| Break | Before | After |
| --- | --- | --- |
| Sensitive message whose lease ran out without a report | sent again, up to `maxTries + 5` times | `failed` with `CLAIM_LIMIT`, tokens cleared. It may have been delivered: nobody knows |
| Order of the queue | `createdAt` | `nextAttemptAt`, so held and retried messages do not stand before new ones |
| Expired message | ended when it was its turn, and only with an active provider | ended first, also without an active provider; it takes no place in the batch |
| `nextAttemptAt` of a `sent` or `failed` message | the last time | `null` |
| Lock of an open message in the panel | a row in `payload_locked_documents` | none; nobody edits a message (`lockDocuments: false`) |
| A step that fails inside the transaction of an operation | could look like success after a rollback | the operation rejects |

New on the wire, both additive: a claimed message can carry `expiresInMs`, and `sms.reportMessage` accepts the outcome `released` for a message that was not sent.

**Database.** This is the whole list for this release:

| Change | Existing rows |
| --- | --- |
| New column `sms_messages.idempotency_key`, text, nullable, with the unique index `sms_messages_idempotency_key_idx` | `null`, no key |
| `payload_locked_documents_rels.sms_messages_id` goes away, with its index and foreign key | the locks of open messages are lost, which changes nothing |

Hosts with migrations generate one (`payload migrate:create`). Run these once afterwards. Nothing breaks without them:

```sql
-- the claim query then leaves out the messages that the old version finished
UPDATE sms_messages SET next_attempt_at = NULL WHERE status IN ('sent', 'failed');
-- a process that the old version lost between two writes can have left the tokens of a sensitive message
UPDATE sms_messages SET tokens = NULL WHERE sensitive = true AND mode = 'queued' AND status IN ('sent', 'failed');
```

Messages in the queue go on. A sensitive message that is `claimed` during the upgrade and is never reported ends as `CLAIM_LIMIT`.

**Order.** Add the new column before the new CMS code starts. Drop the lock column when no old CMS process runs any more, because the old code reads it. CMS and API work in either order:

- New CMS, old API: a sensitive message that the old API claimed and left unsent at its shutdown ends as `CLAIM_LIMIT`. Update the API soon after.
- New API, old CMS: the old CMS refuses `released`. The worker logs one warning for each such pass, and the messages wait for their lease, as before.

Fixed:

- Tokens of a sensitive message are cleared before the status changes, so an interrupted write cannot leave them in a finished message.
- One message that cannot be ended, for example because a hook of the host throws, no longer stops the others.
