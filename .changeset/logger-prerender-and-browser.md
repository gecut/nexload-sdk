---
"@nexload-sdk/logger": major
---

A log line does not end a Next.js prerender, and a production browser bundle logs like production.

| | Before | After |
| --- | --- | --- |
| A log call or `resolveTraceId` in a page with `cacheComponents` | ends the prerender, and can fail `next build` | the page is prerendered |
| Production browser bundle without a `level` | `debug`, errors with a stack | `info`, errors without a stack |
| Browser, frozen fields with an `err` | throws | writes the line, and does not change your object |
| Browser, `err: undefined` | an error record of type `undefined` | no `err` |
| Browser or worker, `getPayloadLoggerConfig()` | lines that are not valid JSON | valid JSON lines |

What to do:

- To keep `debug` in a production browser, call `configureLogger({ service, level: "debug" })` there. The bundler must replace `process.env.NODE_ENV`, as Next.js and Vite do. Without a bundler the browser build works as in development.
- Look for a page that catches a failed read, logs it and shows a fallback. Before, the log line could stop its prerender. Now the page can be stored with the fallback until it is rendered again. If that must not happen, let the read throw, or render the section at request time.
- Delete `connection()`, a `"use cache"` or a client component that is there only for a log line.
- Measure a duration in a Server Component with `performance.now()`. `Date.now()` in your own code still ends the prerender.
- Next.js 16.5 does not run `instrumentation.ts` in `next build`. Set `SERVICE_NAME` in the build environment if the lines of the build need a service.
- Call `configureLogger` at startup, not inside a render or a request. The logger reads the clock in the async context of that call.
