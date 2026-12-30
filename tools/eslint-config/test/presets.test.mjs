import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, test } from "node:test";

import { ESLint } from "eslint";

import { baseConfig, nexloadConfig, nextJsConfig, reactConfig } from "../dist/index.js";

const root = mkdtempSync(join(tmpdir(), "eslint-presets-"));

after(() => rmSync(root, { force: true, recursive: true }));

mkdirSync(join(root, "src"), { recursive: true });
symlinkSync(join(import.meta.dirname, "../node_modules"), join(root, "node_modules"));

function eslint(config) {
  return new ESLint({ cwd: root, overrideConfig: config, overrideConfigFile: true });
}

/** Rule IDs reported for `code`; a parse error counts as its message, so it cannot pass as a clean file. */
async function ruleIds(linter, code, filePath) {
  const [result] = await linter.lintText(code, { filePath });

  assert.ok(result, `${filePath} is ignored`);

  return result.messages.map((message) => message.ruleId ?? message.message);
}

const RENDER_ONCE = 'import ReactDOM from "react-dom";\n\n';

const REPORTED = [
  ["a list item without key", "@eslint-react/no-missing-key", "export const List = ({ rows }) => <ul>{rows.map((row) => <li>{row}</li>)}</ul>;\n"],
  ["a direct change of state", "@eslint-react/no-direct-mutation-state", 'import { Component } from "react";\n\nexport class A extends Component {\n  add() {\n    this.state.x = 1;\n  }\n\n  render() {\n    return null;\n  }\n}\n'],
  ["a component defined inside a component", "@eslint-react/no-nested-component-definitions", "export function Outer() {\n  const Inner = () => <p>a</p>;\n\n  return <Inner />;\n}\n"],
  ["a children prop", "@eslint-react/jsx-no-children-prop", 'export const A = () => <p children="a" />;\n'],
  ["a fragment around one element", "@eslint-react/jsx-no-useless-fragment", "export const A = () => <><p>a</p></>;\n"],
  ["dangerouslySetInnerHTML with children", "@eslint-react/dom-no-dangerously-set-innerhtml-with-children", 'export const A = () => <p dangerouslySetInnerHTML={{ __html: "a" }}>b</p>;\n'],
  ["findDOMNode", "@eslint-react/dom-no-find-dom-node", 'import { findDOMNode } from "react-dom";\n\nexport const find = (component) => findDOMNode(component);\n'],
  ["the result of render()", "@eslint-react/dom-no-render-return-value", `${RENDER_ONCE}export const app = ReactDOM.render(null, document.body);\n`],
  ["an unknown DOM property", "@eslint-react/dom-no-unknown-property", 'export const A = () => <p class="a">b</p>;\n'],
  ["ReactDOM.render", "@eslint-react/dom-no-render", `${RENDER_ONCE}ReactDOM.render(null, document.body);\n`],
  ["ReactDOM.hydrate", "@eslint-react/dom-no-hydrate", `${RENDER_ONCE}ReactDOM.hydrate(null, document.body);\n`],
  ["useFormState", "@eslint-react/dom-no-use-form-state", 'import { useFormState } from "react-dom";\n\nexport function useAction(action) {\n  return useFormState(action, 0);\n}\n'],
  ...["WillMount", "WillReceiveProps", "WillUpdate"].map((name) => [
    `component${name}`,
    `@eslint-react/no-component${name.replaceAll(/[A-Z]/g, (letter) => `-${letter.toLowerCase()}`)}`,
    `import { Component } from "react";\n\nexport class A extends Component {\n  component${name}() {}\n\n  render() {\n    return null;\n  }\n}\n`,
  ]),
  ["a component that is not defined", "no-undef", "export const A = () => <Foo />;\n"],
  ["the same prop twice", "nexload-jsx/no-duplicate-props", 'export const A = () => <p id="a" id="b">c</p>;\n'],
  ["the same prop twice, around a spread", "nexload-jsx/no-duplicate-props", 'export const A = (props) => <p id="a" {...props} id="b">c</p>;\n'],
  ["the same prop twice with a namespace", "nexload-jsx/no-duplicate-props", 'export const A = () => <use xlink:href="#a" xlink:href="#b" />;\n'],
  ["a string ref", "nexload-jsx/no-string-refs", 'export const A = () => <p ref="name">a</p>;\n'],
  ["a string ref in braces", "nexload-jsx/no-string-refs", 'export const A = () => <p ref={"name"}>a</p>;\n'],
  ["a template string as ref", "nexload-jsx/no-string-refs", "export const A = ({ id }) => <p ref={`row-${id}`}>a</p>;\n"],
  ["an empty element with a closing tag", "@stylistic/jsx-self-closing-comp", "export const A = () => <div></div>;\n"],
  ["a hook in a condition", "react-hooks/rules-of-hooks", 'import { useState } from "react";\n\nexport function A({ on }) {\n  if (on) {\n    useState(0);\n  }\n\n  return null;\n}\n'],
];

const ACCEPTED = [
  ["a component used only in JSX", 'import { Foo } from "./foo.js";\n\nexport const A = () => <Foo />;\n'],
  ["a ref object, a ref callback and different props", 'export const A = ({ box, set }) => (\n  <div id="a" title="a" ref={box}>\n    <p ref={(node) => set(node)}>a</p>\n  </div>\n);\n'],
  ["props that differ only in case or namespace", 'export const A = () => <Box href="#a" hRef="#b" xlink:href="#c" />;\n\nfunction Box() {\n  return null;\n}\n'],
  ["a fallback that also replaces null", 'export function A({ label }) {\n  const text = label ?? "a";\n\n  return <p>{text}</p>;\n}\n'],
  ["a keyed fragment", 'import { Fragment } from "react";\n\nexport const A = ({ rows }) => rows.map((row) => (\n  <Fragment key={row}>\n    <dt>{row}</dt>\n    <dd>{row}</dd>\n  </Fragment>\n));\n'],
];

for (const [preset, config] of [["react", reactConfig], ["next", nextJsConfig]]) {
  const linter = eslint(config);

  for (const [title, rule, code] of REPORTED) {
    test(`${preset} reports ${title}`, async () => {
      assert.deepEqual([...new Set(await ruleIds(linter, code, "src/a.jsx"))].filter((id) => id === rule), [rule], (await ruleIds(linter, code, "src/a.jsx")).join(", "));
    });
  }

  for (const [title, code] of ACCEPTED) {
    test(`${preset} accepts ${title}`, async () => {
      assert.deepEqual(await ruleIds(linter, code, "src/a.jsx"), []);
    });
  }
}

const NODE_FILE = 'export const size = Buffer.byteLength(process.env.NODE_ENV ?? "");\n';

for (const options of [{ next: true, node: true }, { react: true, node: true }, { payload: true, node: true }, { node: true }]) {
  test(`${JSON.stringify(options)} knows the globals of Node`, async () => {
    const reported = await ruleIds(eslint(nexloadConfig(options)), NODE_FILE, "next.config.mjs");

    assert.deepEqual(reported.filter((id) => id === "no-undef"), []);
  });
}

test("without the node option, the globals of Node are not defined", async () => {
  assert.deepEqual(await ruleIds(eslint(nexloadConfig()), NODE_FILE, "next.config.mjs"), ["no-undef", "no-undef"]);
});

test("node adds only its globals to the react preset", () => {
  const count = (options, name) => nexloadConfig(options).filter((config) => config.name === name).length;

  assert.equal(count({ react: true, node: true }, "nexload/unicorn"), 1);
  assert.equal(count({ react: true, node: true }, "nexload/node"), 1);
});

test("files limits the composed configs, and the ignores stay global", async () => {
  const linter = eslint(
    nexloadConfig(
      { node: true, files: ["src/**"], ignores: ["gen/**"], rules: { "no-alert": "error" } },
      { rules: { "no-eval": "error" } },
    ),
  );
  const inside = await linter.calculateConfigForFile("src/a.mjs");
  const outside = await linter.calculateConfigForFile("other/a.mjs");

  assert.equal(inside.rules["no-debugger"][0], 2);
  assert.equal(inside.rules["no-alert"][0], 2);
  assert.ok("Buffer" in inside.languageOptions.globals);
  assert.equal(outside.rules["no-debugger"], undefined);
  assert.equal(outside.rules["no-alert"], undefined);
  // The caller's own config decides its files itself.
  assert.equal(inside.rules["no-eval"][0], 2);
  assert.equal(outside.rules["no-eval"][0], 2);

  for (const ignored of ["dist/a.mjs", "other/dist/a.mjs", "gen/a.mjs"]) {
    assert.equal(await linter.isPathIgnored(ignored), true, ignored);
  }

  assert.equal(await linter.isPathIgnored("src/a.mjs"), false);
});

test("files keeps the file limits of a preset", async () => {
  const linter = eslint(nexloadConfig({ react: true, files: ["src/**"] }));
  const typescript = await linter.calculateConfigForFile("src/a.tsx");
  const script = await linter.calculateConfigForFile("src/a.mjs");

  assert.equal(typescript.rules["@typescript-eslint/no-floating-promises"][0], 2);
  assert.equal(script.rules["@typescript-eslint/no-floating-promises"][0], 0);
  assert.equal(script.rules["react-hooks/rules-of-hooks"], undefined);
});

test("rules and ignores both take effect", async () => {
  const linter = eslint(nexloadConfig({ rules: { "no-debugger": "off" }, ignores: ["gen/**"] }));

  assert.deepEqual(await ruleIds(linter, "debugger;\n", "src/a.mjs"), []);
  assert.equal(await linter.isPathIgnored("gen/a.mjs"), true);
});

test("base accepts top-level node:test calls and reports other floating promises", async () => {
  const code = [
    'import { describe, it, suite, test } from "node:test";\n',
    'test("a", () => {});',
    'it("a", () => {});',
    'describe("a", () => {});',
    'suite("a", () => {});',
    "Promise.resolve();\n",
  ].join("\n");

  writeFileSync(join(root, "tsconfig.json"), JSON.stringify({ compilerOptions: { module: "nodenext", strict: true, types: ["node"] }, include: ["src"] }));
  writeFileSync(join(root, "src/a.test.ts"), code);

  const [result] = await eslint(baseConfig).lintText(code, { filePath: "src/a.test.ts" });

  assert.deepEqual(result.messages.map(({ line, ruleId, message }) => [line, ruleId ?? message]), [[7, "@typescript-eslint/no-floating-promises"]]);
});

test("base reports every console call", async () => {
  const code = 'console.log("a");\nconsole.warn("a");\nconsole.error("a");\n';
  const [result] = await eslint([...baseConfig, { languageOptions: { globals: { console: "readonly" } } }]).lintText(code, { filePath: "src/a.mjs" });

  assert.deepEqual(result.messages.map(({ line, ruleId }) => [line, ruleId]), [[1, "no-console"], [2, "no-console"], [3, "no-console"]]);
});

test("base checks the name of a file, not the names of its folders", async () => {
  const linter = eslint(baseConfig);

  assert.deepEqual(await ruleIds(linter, "export const a = 1;\n", "src/MyFolder/a.mjs"), []);
  assert.deepEqual(await ruleIds(linter, "export const a = 1;\n", "src/MyFile.mjs"), ["unicorn/filename-case"]);
});
