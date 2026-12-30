# Audit Events Reference

The `auditPlugin` emits structured log entries at level `info` using `@nexload-sdk/logger` (or a custom logger implementing `Pick<Logger, "info">`).

## Event Catalog

| Event Name | Operation | Hook | Trigger Condition | Message |
| --- | --- | --- | --- | --- |
| `payload.document.created` | `"create"` | `afterChange` | Document created via API or Admin UI | `"Payload document created"` |
| `payload.document.updated` | `"update"` | `afterChange` | Document updated via API or Admin UI | `"Payload document updated"` |
| `payload.document.deleted` | `"delete"` | `afterDelete` | Document deleted via API or Admin UI | `"Payload document deleted"` |
| `payload.global.updated` | `"update"` | `afterChange` of the global | Global updated via API or Admin UI | `"Payload global updated"` |
| `payload.documents.listed` | `"find"` | `afterOperation` | Read operation enabled; collection find query | `"Payload documents listed"` |
| `payload.document.read` | `"findByID"` | `afterOperation` | Read operation enabled; collection findByID query | `"Payload document read"` |
| `payload.auth.logged_in` | `"login"` | `afterOperation` | Auth operation enabled; user logged in | `"Payload user logged in"` |
| `payload.auth.password_reset` | `"resetPassword"` | `afterOperation` | Auth operation enabled; password successfully reset | `"Payload password reset"` |
| `payload.auth.password_reset_requested` | `"forgotPassword"` | `afterOperation` | Auth operation enabled; forgotPassword triggered | `"Payload password reset requested"` |

---

## Event Schemas and Fields

`userId` and `userCollection` are left out when the request has no user, as in a script. `userCollection` is the slug of the auth collection of the user, because two auth collections can have users with the same ID.

`status` is the `_status` that was saved, `"draft"` or `"published"`. It is left out when the collection or global has no drafts, when `select` leaves the field out of the result, and when the status is kept per locale.

### 1. Document Created (`payload.document.created`)
```ts
{
  event: "payload.document.created",
  collection: string,
  operation: "create",
  id?: string | number,
  userId?: string | number,
  userCollection?: string,
  status?: string
}
```

### 2. Document Updated (`payload.document.updated`)
```ts
{
  event: "payload.document.updated",
  collection: string,
  operation: "update",
  id?: string | number,
  userId?: string | number,
  userCollection?: string,
  status?: string
}
```

### 3. Document Deleted (`payload.document.deleted`)
```ts
{
  event: "payload.document.deleted",
  collection: string,
  operation: "delete",
  id?: string | number, // doc.id ?? args.id
  userId?: string | number,
  userCollection?: string
}
```

### 4. Global Updated (`payload.global.updated`)
Emitted when `"update"` is included in `operations` and `globals` does not leave the global out:
```ts
{
  event: "payload.global.updated",
  global: string,
  operation: "update",
  userId?: string | number,
  userCollection?: string,
  status?: string
}
```

### 5. Documents Listed (`payload.documents.listed`)
Emitted once per list query when `"read"` is included in `operations`:
```ts
{
  event: "payload.documents.listed",
  collection: string,
  operation: "find",
  count: number, // docs.length or 0, never document contents or arrays of IDs
  userId?: string | number,
  userCollection?: string
}
```

### 6. Document Read (`payload.document.read`)
Emitted once per single read query when `"read"` is included in `operations`:
```ts
{
  event: "payload.document.read",
  collection: string,
  operation: "findByID",
  id?: string | number,
  userId?: string | number,
  userCollection?: string
}
```

### 7. User Logged In (`payload.auth.logged_in`)
Emitted when `"auth"` is included in `operations` and collection has `auth: true`:
```ts
{
  event: "payload.auth.logged_in",
  collection: string,
  operation: "login",
  userId?: string | number, // extracted from result.user.id
  userCollection?: string
}
```

### 8. Password Reset Completed (`payload.auth.password_reset`)
Emitted when `"auth"` is included in `operations` and collection has `auth: true`:
```ts
{
  event: "payload.auth.password_reset",
  collection: string,
  operation: "resetPassword",
  userId?: string | number, // extracted from result.user.id
  userCollection?: string
}
```

### 9. Password Reset Requested (`payload.auth.password_reset_requested`)
Emitted when `"auth"` is included in `operations` and collection has `auth: true`:
```ts
{
  event: "payload.auth.password_reset_requested",
  collection: string,
  operation: "forgotPassword"
}
```
Payload saves the reset token with an update of the user, so the same request also writes `payload.document.updated` for that user, before this entry or after it.

---

## Drafts

An autosave gives one `payload.document.updated` each time. With `skipDrafts: true`, an update that saves a draft over a draft gives none. A new document, a publish, a draft over a published document, a restored version, and a move into or out of the trash are still logged. An unpublish after draft saves and the first draft of a global that was never saved are left out too, because Payload gives its hooks the same arguments.

---

## Security Redaction Rules

1. **No User Credentials:** Never logs raw passwords, password hashes, or reset tokens.
2. **No Email in Auth Requests:** `forgotPassword` explicitly strips user email addresses; the log event records only `{ event, collection, operation }`.
3. **No Request or Document Bodies:** Mutation hooks never log full document data or incoming request payloads. `status` is the only value of a document in an entry, besides its ID.
4. **No Timing/Duration:** `auditPlugin` does not record operation execution duration or timestamps beyond Pino's standard logger timestamp.
5. **No Individual List Items:** `find` queries log only aggregate document `count`, preventing mass data leakage in log sinks.
