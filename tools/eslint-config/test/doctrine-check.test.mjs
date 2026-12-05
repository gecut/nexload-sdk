import assert from "node:assert/strict";
import { test } from "node:test";

import {
  checkImport,
  checkPath,
  parseFileName,
  suggestName,
} from "../dist/doctrine/index.js";

const WEB = "apps/web/src/";

const PASS = [
  "modules/products/card.comp.tsx",
  "modules/products/_price.util.ts",
  "modules/products/catalog.service.server.ts",
  "modules/products/_add-to-cart.comp.client.tsx",
  "modules/orders/order.collection.ts",
  "modules/orders/_total.before-change.ts",
  "modules/orders/pricing.service.test.ts",
  "modules/orders/pricing.service.integration.test.ts",
  "modules/orders/_summary-row.comp.test.tsx",
  "modules/addresses/address.collection.ts",
  "shared/lib/slug.util.ts",
  "shared/ui/button.comp.tsx",
  "modules/orders/index.ts",
  "app/(shop)/checkout/page.tsx",
  "routes/checkout.tsx",
  "payload.config.ts",
  "generated/payload-types.ts",
];

for (const path of PASS) {
  test(`checkPath passes ${path}`, () => {
    assert.deepEqual(checkPath(WEB + path), []);
  });
}

const FAIL = [
  ["ST-06", `${WEB}modules/products/product-card.tsx`],
  ["ST-06", `${WEB}modules/products/ProductCard.tsx`],
  ["ST-06", `${WEB}modules/categories/category-tree.comp.tsx`],
  ["ST-06", "C:\\x\\src\\modules\\products\\Card.tsx"],
  ["ST-07", `${WEB}modules/products/card.component.tsx`],
  ["ST-07", `${WEB}modules/auth/login.view.tsx`],
  ["ST-07", `${WEB}modules/auth/card.spec.tsx`],
  ["ST-07", `${WEB}modules/auth/status.const.ts`],
  ["ST-07", `${WEB}modules/auth/checkout.svc.ts`],
  ["ST-01", "src/components/x.comp.tsx"],
  ["ST-01", "src/lib/a.util.ts"],
  ["ST-11", "src/shared/utils/a.util.ts"],
  ["ST-11", "src/modules/orders/utils.ts"],
  ["ST-10", "src/modules/orders/__tests__/a.service.test.ts"],
];

for (const [id, path] of FAIL) {
  test(`checkPath reports ${id} for ${path}`, () => {
    const ids = checkPath(path).map((item) => item.ruleId);

    assert.ok(ids.includes(id), `${id} not in ${JSON.stringify(ids)}`);
  });
}

test("checkPath names the replacement role in ST-07", () => {
  const [item] = checkPath(`${WEB}modules/products/card.component.tsx`);

  assert.match(item.message, /comp/);
});

test("checkPath ignores paths outside src", () => {
  assert.deepEqual(checkPath("scripts/seed.ts"), []);
});

test("parseFileName parses the full pattern", () => {
  assert.deepEqual(parseFileName("_add.comp.client.tsx"), {
    ext: "tsx",
    private: true,
    role: "comp",
    runtime: "client",
    what: "add",
  });
  assert.equal(parseFileName("pricing.service.integration.test.ts")?.test, "integration");
  assert.equal(parseFileName("ProductCard.tsx"), null);
});

const CARTS = `${WEB}modules/carts/drawer.comp.tsx`;
const IMPORTS = [
  [CARTS, "@/modules/orders/_price-row.comp", "ST-05"],
  [CARTS, "~/modules/orders/_price-row.comp", "ST-05"],
  [CARTS, "@/modules/orders/pricing.service", "ST-04"],
  [`${WEB}shared/lib/price.util.ts`, "@/modules/carts", "ST-13"],
  [`${WEB}modules/orders/a.service.ts`, "../../../../cms/src/modules/orders", "ST-13"],
  [`${WEB}modules/orders/a.service.ts`, "@/app/page", "ST-13"],
];

for (const [importer, specifier, id] of IMPORTS) {
  test(`checkImport reports ${id} for ${specifier}`, () => {
    const ids = checkImport(importer, specifier).map((item) => item.ruleId);

    assert.ok(ids.includes(id), `${id} not in ${JSON.stringify(ids)}`);
  });
}

test("checkImport does not report ST-04 when ST-05 applies", () => {
  const ids = checkImport(CARTS, "@/modules/orders/_price-row.comp").map(
    (item) => item.ruleId,
  );

  assert.deepEqual(ids, ["ST-05"]);
});

const IMPORT_PASS = [
  [CARTS, "@/modules/orders"],
  [CARTS, "@/modules/orders/index"],
  [`${WEB}modules/orders/checkout.page.tsx`, "./_price-row.comp"],
  [`${WEB}modules/orders/checkout.page.tsx`, "zod"],
  [`${WEB}modules/orders/checkout.page.tsx`, "@/shared/lib/slug.util"],
];

for (const [importer, specifier] of IMPORT_PASS) {
  test(`checkImport passes ${specifier} from ${importer}`, () => {
    assert.deepEqual(checkImport(importer, specifier), []);
  });
}

test("suggestName renames into the doctrine pattern", () => {
  assert.deepEqual(
    suggestName("src/modules/products/product-card.tsx", "comp"),
    { file: "src/modules/products/card.comp.tsx", symbol: "ProductCard" },
  );
  assert.deepEqual(
    suggestName("src/modules/orders/pricing.ts", "service"),
    { file: "src/modules/orders/pricing.service.ts", symbol: "pricingService" },
  );
  assert.equal(
    suggestName("src/modules/carts/state.ts", "hook").symbol,
    "useCartState",
  );
});
