import assert from "node:assert/strict";
import test from "node:test";

import { savedFilterHref } from "../../dist/payload/client/helpers.js";

import { renderSavedFilters } from "./admin-harness.mjs";

test("the saved filters appear after the mount, with a link for each and one for all", (t) => {
  const now = Date.parse("2026-01-02T10:00:00Z");
  const filters = [{ label: "Failed", kind: "status", status: "failed" }, { label: "Today", kind: "today" }];

  t.mock.timers.enable({ apis: ["Date"], now });

  const { first, second } = renderSavedFilters(filters);

  // The server does not know the time of the browser, so it renders no link.
  assert.equal(first, null);

  const links = second.props.children.flat().filter((child) => child?.type === "a");

  assert.deepEqual(links.map(({ props }) => [props.children, props.href]), [
    ["Failed", savedFilterHref(filters[0], now)],
    ["Today", savedFilterHref(filters[1], now)],
    ["All", "?"],
  ]);
});
