import { RuleTester, ESLint } from "eslint";
import { describe, it } from "node:test";
import assert from "node:assert/strict";
import tseslint from "typescript-eslint";

import { doctrineConfig } from "../dist/doctrine/config.js";
import { doctrinePlugin } from "../dist/doctrine/plugin.js";

RuleTester.describe = describe;
RuleTester.it = it;
RuleTester.itOnly = it.only;

const tester = new RuleTester({
  languageOptions: {
    parser: tseslint.parser,
    parserOptions: { ecmaFeatures: { jsx: true } },
  },
});

tester.run("file-role", doctrinePlugin.rules["file-role"], {
  valid: [
    {
      code: "export const a = 1;",
      filename: "/r/apps/web/src/modules/products/card.comp.tsx",
    },
  ],
  invalid: [
    {
      code: "export const a = 1;",
      filename: "/r/apps/web/src/modules/products/product-card.tsx",
      errors: [{ message: /^\[ST-06\]/, line: 1 }],
    },
  ],
});

tester.run("import-boundary", doctrinePlugin.rules["import-boundary"], {
  valid: [
    {
      code: 'import { a } from "./b.util";',
      filename: "/r/apps/web/src/modules/carts/a.service.ts",
    },
  ],
  invalid: [
    {
      code: 'import { A } from "~/modules/orders/_price.util";',
      filename: "/r/apps/web/src/modules/carts/a.service.ts",
      errors: [{ message: /^\[ST-05\]/ }],
    },
    {
      code: 'export * from "@/modules/orders/pricing.service";',
      filename: "/r/apps/web/src/modules/carts/a.service.ts",
      errors: [{ message: /^\[ST-04\]/ }],
    },
    {
      code: 'const m = import("@/modules/orders/_price.util");',
      filename: "/r/apps/web/src/modules/carts/a.service.ts",
      errors: [{ message: /^\[ST-05\]/ }],
    },
    {
      code: 'import type { A } from "@/modules/orders/_price.util";',
      filename: "/r/apps/web/src/modules/carts/a.service.ts",
      errors: [{ message: /^\[ST-05\]/ }],
    },
    {
      code: 'export { x } from "@/modules/orders/pricing.service";',
      filename: "/r/apps/web/src/modules/carts/a.service.ts",
      errors: [{ message: /^\[ST-04\]/ }],
    },
  ],
});

const localComp = (lines, hook) =>
  `function Row() {\n${hook ? "  const [s] = useState(0);\n" : ""}${"  const x = 1;\n".repeat(lines - 2 - (hook ? 1 : 0))}}\n`;

tester.run("local-unit-size", doctrinePlugin.rules["local-unit-size"], {
  valid: [
    { code: "const x = 1;\n".repeat(250), filename: "/r/src/a/x.util.ts" },
    {
      code: "const x = 1;\n".repeat(249) + "const y = 1;",
      filename: "/r/src/a/x.util.ts",
    },
    { code: localComp(14, true), filename: "/r/src/a/x.comp.tsx" },
    { code: localComp(18, false), filename: "/r/src/a/x.comp.tsx" },
    {
      code: `export ${localComp(40, true)}`,
      filename: "/r/src/a/x.comp.tsx",
    },
  ],
  invalid: [
    {
      code: localComp(18, true),
      filename: "/r/src/a/x.comp.tsx",
      errors: [{ message: /^\[CD-08\]/ }],
    },
    {
      code: "const x = 1;\n".repeat(251),
      filename: "/r/src/a/x.util.ts",
      errors: [{ message: /^\[CD-08\].*file over 250 lines/ }],
    },
    {
      code: "const x = 1;\n".repeat(250) + "const y = 1;",
      filename: "/r/src/a/x.util.ts",
      errors: [{ message: /^\[CD-08\].*file over 250 lines/ }],
    },
  ],
});

describe("doctrineConfig integration", () => {
  const lint = async (text, filePath) => {
    const eslint = new ESLint({
      overrideConfigFile: true,
      overrideConfig: doctrineConfig,
      cwd: "/r",
    });
    const [result] = await eslint.lintText(text, { filePath });

    return result.messages.map((m) => m.message);
  };

  it("flags default export in modules", async () => {
    const msgs = await lint(
      "export default function A(){}",
      "/r/src/modules/a/x.comp.tsx",
    );

    assert.ok(msgs.some((m) => m.startsWith("[NM-06]")), msgs.join("\n"));
  });

  it("allows default export in app", async () => {
    const msgs = await lint("export default function A(){}", "/r/src/app/page.tsx");

    assert.ok(!msgs.some((m) => m.startsWith("[NM-06]")), msgs.join("\n"));
  });

  it("flags switch in app", async () => {
    const msgs = await lint("switch (x) {}", "/r/src/app/page.tsx");

    assert.ok(msgs.some((m) => m.startsWith("[PM-01]")), msgs.join("\n"));
  });

  it("does not apply mount relaxation or switch rule outside src", async () => {
    const msgs = await lint("switch (x) {}", "/r/vite.config.ts");

    assert.ok(!msgs.some((m) => m.startsWith("[PM-01]")), msgs.join("\n"));
  });

  it("flags string-literal default export specifier", async () => {
    const msgs = await lint(
      'const x = 1; export { x as "default" };',
      "/r/src/modules/a/x.util.ts",
    );

    assert.ok(msgs.some((m) => m.startsWith("[NM-06]")), msgs.join("\n"));
  });
});

describe("framework convention and generated files", () => {
  const lint = async (text, filePath) => {
    const eslint = new ESLint({
      overrideConfigFile: true,
      overrideConfig: doctrineConfig,
      cwd: "/r",
    });
    const [result] = await eslint.lintText(text, { filePath });

    return result.messages.map((m) => m.message);
  };
  const doctrine = (msgs) => msgs.filter((m) => /^\[[A-Z]{2}-\d{2}\]/.test(m));
  const big = "export const x = 1;\n".repeat(300);

  for (const file of [
    "proxy.ts",
    "instrumentation-client.ts",
    "mdx-components.tsx",
    "router.tsx",
    "routeTree.gen.ts",
  ]) {
    it(`gives no doctrine message for src/${file}`, async () => {
      assert.deepEqual(
        doctrine(await lint("export const x = 1;", `/r/src/${file}`)),
        [],
      );
    });
  }

  it("allows a default export in src/proxy.ts", async () => {
    assert.deepEqual(
      doctrine(await lint("export default function proxy() {}", "/r/src/proxy.ts")),
      [],
    );
  });

  for (const file of [
    "src/payload-types.ts",
    "src/routeTree.gen.ts",
    "src/migrations/20260101_init.ts",
    "src/generated/schema.ts",
    "src/env.d.ts",
  ]) {
    it(`skips local-unit-size for 300-line ${file}`, async () => {
      assert.deepEqual(doctrine(await lint(big, `/r/${file}`)), []);
    });
  }

  it("still flags a 300-line module file", async () => {
    const msgs = await lint(big, "/r/src/modules/a/x.util.ts");

    assert.ok(msgs.some((m) => m.startsWith("[CD-08]")), msgs.join("\n"));
  });

  it("flags a default export in src/modules/app/", async () => {
    const msgs = await lint(
      "export default function A() {}",
      "/r/src/modules/app/x.comp.tsx",
    );

    assert.ok(msgs.some((m) => m.startsWith("[NM-06]")), msgs.join("\n"));
  });
});
