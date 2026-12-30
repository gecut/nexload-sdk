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

  assert.match(item.message, /\(component -> comp\)/);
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
  // index is the only door of a module, also where a module has a server and a client side.
  [CARTS, "@/modules/orders/server", "ST-04"],
  [CARTS, "@/modules/orders/client", "ST-04"],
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
    { file: "src/modules/orders/pricing.service.ts", symbol: "<verb>Pricing" },
  );
  assert.equal(
    suggestName("src/modules/carts/state.ts", "hook").symbol,
    "useCartState",
  );
});

const CWD = "/home/u/src/shop";

test("cwd relativizes absolute paths before the src search", () => {
  assert.deepEqual(checkPath(`${CWD}/scripts/seed.ts`, CWD), []);
  assert.deepEqual(checkPath(`${CWD}/apps/web/next.config.ts`, CWD), []);
  const ids = checkPath(
    `${CWD}/apps/web/src/modules/products/ProductCard.tsx`,
    CWD,
  ).map((item) => item.ruleId);

  assert.ok(ids.includes("ST-06"));
  assert.deepEqual(
    checkImport(
      `${CWD}/apps/web/src/modules/carts/d.comp.tsx`,
      "@/modules/orders/pricing.service",
      CWD,
    ).map((item) => item.ruleId),
    ["ST-04"],
  );
});

test("checkImport accepts an index file with an extension", () => {
  for (const spec of ["index.js", "index.ts", "index.tsx", "index.mjs"]) {
    assert.deepEqual(checkImport(CARTS, `@/modules/orders/${spec}`), []);
  }
});

test("src-root config and declaration files are exempt from ST-01", () => {
  assert.deepEqual(checkPath("src/env.d.ts"), []);
  assert.deepEqual(checkPath("src/vitest.config.ts"), []);
});

test("package admin and client roots pass ST-01 and keep name checks", () => {
  assert.deepEqual(checkPath("src/admin/slug-field.comp.tsx"), []);
  assert.deepEqual(checkPath("src/client/cart.provider.tsx"), []);
  assert.deepEqual(checkPath("src/admin/index.ts"), []);
  assert.deepEqual(
    checkPath("src/admin/slug-field.tsx").map((v) => v.ruleId),
    ["ST-06"],
  );
});

test("private banned stems and files directly in shared report ST-11", () => {
  assert.ok(
    checkPath("src/modules/orders/_utils.ts").some((v) => v.ruleId === "ST-11"),
  );
  assert.ok(
    checkPath("src/shared/foo.util.ts").some((v) => v.ruleId === "ST-11"),
  );
});

test("the nearest src wins in a nested path", () => {
  assert.deepEqual(
    checkPath("apps/web/src/tools/src/modules/orders/a.service.ts"),
    [],
  );
  assert.ok(
    checkPath("apps/web/src/tools/src/components/a.comp.tsx").some(
      (v) => v.ruleId === "ST-01",
    ),
  );
});

test("checkImport handles a Windows importer path", () => {
  assert.deepEqual(
    checkImport(
      "C:\\x\\apps\\web\\src\\modules\\carts\\d.comp.tsx",
      "@/modules/orders/pricing.service",
    ).map((v) => v.ruleId),
    ["ST-04"],
  );
});

test("suggestName handles hooks, shared dirs and markers", () => {
  assert.deepEqual(suggestName("src/modules/carts/useCartState.ts", "hook"), {
    file: "src/modules/carts/state.hook.ts",
    symbol: "useCartState",
  });
  assert.deepEqual(suggestName("src/modules/carts/use-cart.ts", "hook"), {
    file: "src/modules/carts/cart.hook.ts",
    symbol: "useCart",
  });
  assert.deepEqual(suggestName("src/shared/ui/button.tsx", "comp"), {
    file: "src/shared/ui/button.comp.tsx",
    symbol: "Button",
  });
  assert.equal(
    suggestName("src/modules/products/product-card.test.tsx", "comp").file,
    "src/modules/products/card.comp.test.tsx",
  );
  assert.equal(
    suggestName("src/modules/products/_add.client.tsx", "comp").file,
    "src/modules/products/_add.comp.client.tsx",
  );
  assert.equal(
    suggestName("src/modules/orders/pricing.integration.test.ts", "service").file,
    "src/modules/orders/pricing.service.integration.test.ts",
  );
});

// [role, folder, source basename, expected file basename, expected symbol]
// Roles absent here have symbols the table gives as a verb or domain phrase
// that cannot be derived from the file name: util (formatSlug), service
// (calcOrderTotal), constants (shopPageSize), errors (PaymentDeclinedError),
// global (StoreSettings), before-change (computeOrderTotal), and the
// placeholder before-validate / after-* rows.
const SYMBOL_TABLE = [
  ["page", "orders", "checkout.tsx", "checkout.page.tsx", "CheckoutPage"],
  ["layout", "accounts", "account.tsx", "account.layout.tsx", "AccountLayout"],
  ["skeleton", "orders", "checkout.tsx", "checkout.skeleton.tsx", "CheckoutSkeleton"],
  ["comp", "products", "card.tsx", "card.comp.tsx", "ProductCard"],
  ["hook", "carts", "state.ts", "state.hook.ts", "useCartState"],
  ["provider", "carts", "cart.tsx", "cart.provider.tsx", "CartProvider"],
  ["schema", "orders", "checkout.ts", "checkout.schema.ts", "checkoutSchema"],
  ["adapter", "payments", "zibal.ts", "zibal.adapter.ts", "createZibalAdapter"],
  ["router", "payments", "payment.ts", "payment.router.ts", "paymentRouter"],
  ["mapper", "products", "product.ts", "product.mapper.ts", "toProductDto"],
  ["dto", "customers", "create.ts", "create.dto.ts", "CreateCustomerDto"],
  ["contract", "catalog", "catalog.ts", "catalog.contract.ts", "catalogContract"],
  ["entity", "payments", "payment.ts", "payment.entity.ts", "paymentEntity"],
  ["collection", "orders", "order.ts", "order.collection.ts", "Orders"],
  ["access", "customers", "customer.ts", "customer.access.ts", "customerAccess"],
  ["operations", "payments", "payment.ts", "payment.operations.ts", "paymentOperations"],
  ["job", "orders", "expiry.ts", "expiry.job.ts", "orderExpiryJob"],
  ["endpoint", "catalog", "preview.ts", "preview.endpoint.ts", "catalogPreviewEndpoint"],
  ["types", "products", "card.ts", "card.types.ts", "ProductCardProps"],
];

for (const [role, folder, source, file, symbol] of SYMBOL_TABLE) {
  test(`suggestName matches the role table for ${role}`, () => {
    const dir = `src/modules/${folder}`;

    assert.deepEqual(suggestName(`${dir}/${source}`, role), {
      file: `${dir}/${file}`,
      symbol,
    });
  });
}

const FRAMEWORK_FILES = [
  "src/proxy.ts",
  "src/instrumentation-client.ts",
  "src/mdx-components.tsx",
  "src/router.tsx",
  "src/routeTree.gen.ts",
  "src/payload-types.ts",
  "apps/web/src/proxy.ts",
];

for (const path of FRAMEWORK_FILES) {
  test(`framework convention file ${path} is exempt`, () => {
    assert.deepEqual(checkPath(path), []);
  });
}

test("generated *.gen.ts files are exempt like *.d.ts", () => {
  assert.deepEqual(checkPath("src/modules/catalog/route-tree.gen.ts"), []);
  assert.deepEqual(checkPath("src/api.gen.ts"), []);
});

// [source path, role, expected file, expected symbol]
const SUGGEST_FIXES = [
  ["src/modules/users/Users.ts", "collection", "src/modules/users/user.collection.ts", "Users"],
  ["src/modules/categories/Categories.ts", "collection", "src/modules/categories/category.collection.ts", "Categories"],
  ["src/modules/media/Media.ts", "collection", "src/modules/media/media.collection.ts", "Media"],
  ["src/modules/addresses/Addresses.ts", "collection", "src/modules/addresses/address.collection.ts", "Addresses"],
  ["src/modules/orders/collections.ts", "collection", "src/modules/orders/order.collection.ts", "Orders"],
  ["src/modules/shop/constants.ts", "constants", "src/modules/shop/shop.constants.ts", "shopConstants"],
  ["src/modules/shop/const.ts", "constants", "src/modules/shop/shop.constants.ts", "shopConstants"],
  ["src/modules/seo/endpoints.ts", "endpoint", "src/modules/seo/seo.endpoint.ts", "seoEndpoint"],
  ["src/modules/payments/errors.ts", "errors", "src/modules/payments/payment.errors.ts", "PaymentError"],
  ["src/modules/products/types.ts", "types", "src/modules/products/product.types.ts", "ProductProps"],
  ["src/shared/lib/slug.ts", "util", "src/shared/lib/slug.util.ts", "<verb>Slug"],
  ["src/modules/orders/_total.ts", "before-change", "src/modules/orders/_total.before-change.ts", "<verb>Total"],
  ["src/modules/orders/stock.ts", "after-change", "src/modules/orders/stock.after-change.ts", "<verb>Stock"],
  ["src/modules/products/index.ts", "comp", "src/modules/products/index.comp.tsx", "ProductIndex"],
  ["src/modules/products/product-card.ts", "comp", "src/modules/products/card.comp.tsx", "ProductCard"],
  ["src/modules/carts/state.tsx", "hook", "src/modules/carts/state.hook.ts", "useCartState"],
];

for (const [source, role, file, symbol] of SUGGEST_FIXES) {
  test(`suggestName ${source} --kind ${role}`, () => {
    assert.deepEqual(suggestName(source, role), { file, symbol });
  });
}

for (const stem of ["utils", "helpers", "common", "_utils", "orders-utils"]) {
  test(`suggestName refuses the banned stem ${stem}`, () => {
    assert.throws(
      () => suggestName(`src/modules/orders/${stem}.ts`, "util"),
      /split the file by responsibility/,
    );
  });
}

test("suggestName refuses a role-only name outside a module", () => {
  assert.throws(
    () => suggestName("src/shared/lib/constants.ts", "constants"),
    /name the file after what it holds/,
  );
});

test("suggested names pass checkPath", () => {
  for (const [source, role] of SUGGEST_FIXES) {
    assert.deepEqual(checkPath(suggestName(source, role).file), [], source);
  }
});
