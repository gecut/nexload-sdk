import assert from "node:assert/strict";
import { createRequire } from "node:module";
import test from "node:test";
import { createTestLogger } from "@nexload-sdk/logger/testing";
import { toSeoDocument, toSeoSite } from "../../dist/index.js";
import { createSitemap } from "../../dist/next/index.js";

// The errors come from the installed Next.js, so a renamed digest shows up here.
const require = createRequire(import.meta.url);
const { notFound, redirect } = require("next/navigation.js");
const {
  DynamicServerError,
} = require("next/dist/client/components/hooks-server-context.js");
const {
  BailoutToCSRError,
} = require("next/dist/shared/lib/lazy-dynamic/bailout-to-csr.js");
const {
  makeDynamicHangingPromise,
} = require("next/dist/server/dynamic-rendering-utils.js");

const site = toSeoSite({}, { url: "https://shop.example" });
const MODES = ["throw", "skip"];

function caught(run) {
  try {
    run();
  } catch (error) {
    return error;
  }

  throw new Error("expected an error");
}

const signals = {
  "a dynamic API": new DynamicServerError("connection()"),
  "notFound()": caught(() => notFound()),
  "redirect()": caught(() => redirect("/x")),
  "a client bailout": new BailoutToCSRError("test"),
  "an ended prerender": await makeDynamicHangingPromise(
    AbortSignal.abort(),
    "/sitemap.xml",
    "connection()",
  ).catch((error) => error),
};

const staticSource = async () => ({
  docs: [toSeoDocument({ id: 1, title: "Home" }, { path: "/" })],
  hasNextPage: false,
});

function failing(error) {
  return async () => {
    throw error;
  };
}

/** The error that the sitemap throws, and the log lines it wrote before. */
async function failureOf(sources, onSourceError) {
  const { logger, entries } = createTestLogger();
  const sitemap = createSitemap({ site, logger, onSourceError, sources });
  const error = await sitemap().then(
    () => assert.fail("expected the sitemap to fail"),
    (reason) => reason,
  );

  return { error, logs: entries };
}

function chain(error, length) {
  let current = error;

  for (let i = 0; i < length; i += 1) {
    current = new Error(`level ${i}`, { cause: current });
  }

  return current;
}

for (const mode of MODES) {
  for (const [name, signal] of Object.entries(signals)) {
    test(`${mode}: the error of ${name} reaches Next.js unchanged`, async () => {
      for (const thrown of [signal, new Error("CMS read failed", { cause: signal })]) {
        const { error, logs } = await failureOf(
          { static: staticSource, broken: failing(new Error("boom")), posts: failing(thrown) },
          mode,
        );

        assert.equal(error, signal);
        assert.equal(logs.length, 0);
      }
    });
  }

  test(`${mode}: the first signal in declaration order wins`, async () => {
    const { error } = await failureOf(
      {
        late: async () => {
          await new Promise((resolve) => setTimeout(resolve, 10));
          throw signals["redirect()"];
        },
        early: failing(signals["notFound()"]),
      },
      mode,
    );

    assert.equal(error, signals["redirect()"]);
  });
}

test("a signal is found up to 10 causes deep", async () => {
  const signal = signals["notFound()"];

  assert.equal((await failureOf({ posts: failing(chain(signal, 10)) })).error, signal);

  const tooDeep = chain(signal, 11);
  const { error } = await failureOf({ posts: failing(tooDeep) });

  assert.equal(error.message, "Sitemap sources failed: posts");
  assert.equal(error.cause, tooDeep);
});

test("an error with another digest, a cyclic cause or no object is a failed source", async () => {
  const cyclic = new Error("cyclic");
  cyclic.cause = cyclic;

  const failures = [
    Object.assign(new Error("boom"), { digest: "abc" }),
    Object.assign(new Error("boom"), { digest: 404 }),
    cyclic,
    "text",
    undefined,
    null,
  ];

  for (const failure of failures) {
    const { error } = await failureOf({ static: staticSource, posts: failing(failure) });

    assert.equal(error.message, "Sitemap sources failed: posts");
    assert.equal(error.cause, failure);
  }
});
