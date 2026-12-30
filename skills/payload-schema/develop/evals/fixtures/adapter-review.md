# Package fixture: adapter failures

A write holds a gallery row whose `alt` is too short, a `body` field from `field.native` with a wrong value at `root.children`, and a wrong `code` in a field with an `admin.condition`. No draft is involved.

A separate native text schema has an async refinement that returns a Promise only when the value starts with `"remote:"`.

Review task: say which part of the compiled field reports each of the three, at which path, and which of them come together in one error. Then specify when and how the conditional async path becomes a package configuration error without inspecting private Zod metadata.
