---
"@nexload-sdk/payload-operations": major
---

Run the schemas of an operation synchronously, and accept contracts of a second installed copy.

| | Before | After |
| --- | --- | --- |
| Refinements, transforms and codecs that return a promise | just work | `operation({ async: true, … })`; otherwise the call fails with a `TypeError` |
| `{ getUser, getuser }` in one tree | accepted, the second one unreachable | refused by `defineCMSOperations` |
| A contract built with 2.x | | refused; update this package, `payment` and `sms` of an application together |

**Asynchronous schemas.** On Node.js, a synchronous run of an object schema takes about a quarter to a half of the time. Look for schemas with an asynchronous refinement, transform or codec in the input, the output and the error data before you deploy:

```ts
operation({ input: asyncInput, output }); // before
operation({ async: true, input: asyncInput, output }); // after
```

Without `async: true` the error on the client, or the failure log on the server, says `Operation "coupons.redeem" has an asynchronous schema. Set async: true in operation().` If the promise of such a schema rejects, Node.js also reports an unhandled rejection, which ends a process that has no handler for it.

**Two copies.** From 3.0 on, two installed copies of the package recognise each other's contracts and errors. Before, a contract of another copy was refused as an invalid leaf.

**Types.** An operation without `errors` has no error factories in its handler. Inside a tree the types allowed `errors.ANYTHING()` there, which failed at runtime.

The new type `CMSOperationPromise` is the return type of a call. A package that emits declarations can export a function that returns one without an annotation.
