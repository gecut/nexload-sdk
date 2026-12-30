import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

const require = createRequire(import.meta.url);
const { build } = createRequire(require.resolve("@nexload-sdk/bundler"))(
  "esbuild",
);
const resolveDir = fileURLToPath(new URL("..", import.meta.url));

// Hands esbuild the path alone, so it does not learn `sideEffects: false`.
// Some bundlers never read that field.
const withoutSideEffectsField = {
  name: "without-side-effects-field",
  setup({ onResolve, resolve }) {
    onResolve({ filter: /./ }, async ({ path, pluginData, ...options }) => {
      if (pluginData === "resolved") return;

      const result = await resolve(path, {
        importer: options.importer,
        kind: options.kind,
        pluginData: "resolved",
        resolveDir: options.resolveDir,
      });

      if (result.errors.length > 0) return { errors: result.errors };

      return { path: result.path };
    });
  },
};

async function bundle(contents, plugins = []) {
  const result = await build({
    bundle: true,
    format: "esm",
    logLevel: "silent",
    minify: true,
    platform: "browser",
    plugins,
    stdin: { contents, resolveDir },
    write: false,
  });

  return result.outputFiles[0].text;
}

for (const [name, plugins] of [
  ["a bundler that reads sideEffects", []],
  ["a bundler that does not read sideEffects", [withoutSideEffectsField]],
]) {
  test(`a function from the root leaves the province and bank tables out: ${name}`, async () => {
    // The names are in the bundle when the tables are used, so they are good markers.
    const tables = await bundle(
      'export { IRAN_BANKS, IRAN_PROVINCES } from "@nexload-sdk/persian"',
      plugins,
    );

    assert.match(tables, /Kohgiluyeh/u);
    assert.match(tables, /Karafarin/u);

    const code = await bundle(
      'export { toPersianDigits } from "@nexload-sdk/persian"',
      plugins,
    );

    assert.doesNotMatch(code, /Kohgiluyeh/u);
    assert.doesNotMatch(code, /Karafarin/u);
  });
}

test("one schema does not bring all of Zod", async () => {
  const code = await bundle(
    'export { iranMobileSchema } from "@nexload-sdk/persian/zod"',
  );

  assert.ok(code.length < 150_000, `the bundle has ${code.length} characters`);

  // Zod sets its English messages in a side effect, which must stay.
  const { iranMobileSchema } = await import(
    `data:text/javascript;base64,${Buffer.from(code).toString("base64")}`
  );

  assert.equal(iranMobileSchema().parse("09123456789"), "09123456789");
  assert.match(
    iranMobileSchema().safeParse(5).error.issues[0].message,
    /expected string/u,
  );
});
