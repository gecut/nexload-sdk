---
"@nexload-sdk/sms": minor
---

Keep the working SMS provider when another one cannot take its place. This 0.x minor contains breaking changes.

| Break | Before | After |
| --- | --- | --- |
| Activate a provider without credentials, or change the type of the active one without new ones | accepted, and the working provider was switched off | refused, 422 `INVALID_CREDENTIALS`; give `credentialsInput` in the same write |
| Copy of a provider | active like its source, without credentials | the panel offers no copy; a host that allows it gets an inactive one |
| One update call that reaches several providers and would activate one | accepted, and could leave no provider active | refused, 409 `INVALID_TRANSITION`; activate one provider by id |
| Refused write of `sms-providers` | `SmsError`; the panel showed 500 "Something went wrong." | Payload `APIError` 422 or 409 with a readable text; the `SmsError` is `error.cause` |
| `isSmsError(error)`, `instanceof SmsError` | checked the name and the code | check a brand and the code. An error of an older installed copy has no brand, so update all copies together |
| `instanceof` a subclass of `SmsError` | true for every `SmsError` | true only for errors of that subclass |

```ts
// before
try { await payload.update({ collection: "sms-providers", id, data: { isActive: true } }); }
catch (error) { if (isSmsError(error)) return error.code; throw error; }

// after
try { await payload.update({ collection: "sms-providers", id, data: { isActive: true } }); }
catch (error) { if (error instanceof Error && isSmsError(error.cause)) return error.cause.code; throw error; }
```

Fixed: an activation whose request had a `select` without `isActive` left the old provider active too. The others are now switched off in any case.

Existing rows: a provider that is active today without credentials stays active and can be edited. It is refused only when it is activated again or gets another type. Look for one with `isActive: true` and `hasCredentials: false`, because no message goes out through it.
