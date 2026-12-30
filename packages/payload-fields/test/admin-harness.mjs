import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { Children, createElement, isValidElement } from "react";
import { renderToString } from "react-dom/server";

// Payload does not export its reducer. The tests need the real one: it decides what an autosave answer may replace.
export const { fieldReducer } = await import(new URL("../../forms/Form/fieldReducer.js", import.meta.resolve("@payloadcms/ui")));

// Data URL modules cannot close over a mount, so each mount registers its stubs here.
const mounts = (globalThis.payloadFieldsAdminMounts ??= []);

const stubModule = (mount, module, names) => `data:text/javascript,${encodeURIComponent(
  `export const { ${names.join(", ")} } = globalThis.payloadFieldsAdminMounts[${mount}][${JSON.stringify(module)}];`,
)}`;

/** Registers stubs of whole modules and gives the URL that stands in for each of them. */
function registerStubs(modules) {
  const mount = mounts.push(modules) - 1;

  return Object.fromEntries(Object.keys(modules).map((specifier) => [specifier, stubModule(mount, specifier, Object.keys(modules[specifier]))]));
}

/** `attach` gets what a component rendered before its effects run, as the DOM would. */
function createReact(attach = () => {}) {
  // The slots of the mounted component and, under their name, of its own child components.
  const mounted = new Map();
  let slots;
  let call = 0;
  let pendingEffects = [];
  let rendering = false;
  let changed = false;
  const useEffect = (effect, deps) => {
    const state = slot(() => ({ cleanup: undefined, deps: undefined }));
    pendingEffects.push(() => {
      if (deps && state.deps?.every((dep, index) => Object.is(dep, deps[index]))) return;
      state.deps = deps;
      state.cleanup?.();
      state.cleanup = effect();
    });
  };
  const slot = (create) => {
    const index = call++;

    return (slots[index] ??= create());
  };

  return {
    hooks: {
      useCallback: (callback) => callback,
      useId: () => "stub-id",
      useMemo: (create) => create(),
      useRef: (initial) => slot(() => ({ current: initial })),
      useState: (initial) => {
        const state = slot(() => ({ value: typeof initial === "function" ? initial() : initial }));

        return [state.value, (next) => {
          const value = typeof next === "function" ? next(state.value) : next;

          if (rendering && !Object.is(value, state.value)) changed = true;
          state.value = value;
        }];
      },
      useEffect,
      useLayoutEffect: useEffect,
    },
    render: (component, props, key = "") => {
      let element;
      let renders = 0;

      if (!mounted.has(key)) mounted.set(key, []);
      slots = mounted.get(key);
      rendering = true;
      // Like React: a state that is set during the render starts the render again, before any effect.
      do {
        if (++renders > 25) throw new Error("Too many re-renders.");
        changed = false;
        call = 0;
        pendingEffects = [];
        element = component(props);
      } while (changed);
      rendering = false;
      attach(element);
      for (const run of pendingEffects) run();

      return element;
    },
    // Only the slots of effects have a cleanup.
    unmount: () => { for (const state of [...mounted.values()].flat()) state.cleanup?.(); },
    /** Unmounts the child components that are not in `keys`, so that they start over when they come back. */
    keep: (keys) => {
      for (const [key, states] of mounted) {
        if (key === "" || keys.includes(key)) continue;
        for (const state of states) state.cleanup?.();
        mounted.delete(key);
      }
    },
  };
}

function createUI(state) {
  const reduce = (action) => { state.fields = fieldReducer(state.fields, action); };
  const dispatch = (action) => {
    state.dispatched.push(action);
    reduce(action);
  };

  return {
    Button: function Button() {},
    DefaultCell: function DefaultCell() {},
    FieldDescription: function FieldDescription() {},
    FieldError: function FieldError() {},
    FieldLabel: function FieldLabel() {},
    RenderDefaultCell: function RenderDefaultCell() {},
    TextInput: function TextInput() {},
    useConfig: () => ({ config: { routes: { api: "/api" }, serverURL: "" } }),
    useField: ({ path: fixedPath, potentiallyStalePath, validate }) => {
      state.validate = validate;
      // The order of Payload. `contextPath` is right at once when a row moves, the path prop only after the next server render.
      const path = fixedPath ?? state.contextPath ?? potentiallyStalePath;

      return {
        path,
        ...state.field,
        value: state.value === undefined ? state.fields[path]?.value : state.value,
        setValue: (next) => {
          const arrive = () => {
            state.value = next;
            reduce({ type: "UPDATE", path, value: next });
          };

          state.sent.push(next);
          if (state.lateValue) state.arriving.push(arrive);
          else arrive();
        },
      };
    },
    useForm: () => ({
      dispatchFields: dispatch,
      getDataByPath: (path) => state.fields[path]?.value,
    }),
    useFormFields: (select) => select([state.fields, dispatch]),
    useListQuery: () => ({
      query: state.query,
      handleWhereChange: async (where) => {
        state.queries.push(where);
        state.query = { ...state.query, where };
      },
    }),
    useTranslation: () => ({ i18n: { language: state.language ?? "fa" }, t: (key) => `${state.language ?? "fa"} ${key}` }),
  };
}

const flatten = (node) => Children.toArray(node).flatMap((child) =>
  isValidElement(child) ? [child, ...flatten(child.props.children)] : []);

/**
 * Imports a built Admin entry with some modules replaced: `stubs` maps a specifier to the URL that stands in for it.
 * The shared chunks of the entry are rewritten in the same way, so that no file reaches the real module.
 */
export function importAdmin(file, stubs) {
  const urls = new Map();
  const rewrite = (built) => {
    if (!urls.has(built.href)) {
      const source = readFileSync(built, "utf8")
        .replace(/^import "[^"]+\.css";$/gm, "")
        .replace(/\b(from|import) "([^"]+)"/g, (_, keyword, specifier) => {
          const url = stubs[specifier] ?? (specifier.startsWith(".") ? rewrite(new URL(specifier, built)) : import.meta.resolve(specifier));

          return `${keyword} ${JSON.stringify(url)}`;
        });
      // Base64, because the URL of a chunk is part of the text of its importer.
      urls.set(built.href, `data:text/javascript;base64,${Buffer.from(source).toString("base64")}`);
    }

    return urls.get(built.href);
  };

  return import(rewrite(new URL(`../dist/admin/${file}.js`, import.meta.url)));
}

/** Imports a source file that has no build file of its own, with the same `stubs`. */
export async function importSource(file, stubs = {}) {
  const { build } = createRequire(import.meta.resolve("@nexload-sdk/bundler"))("esbuild");
  const { outputFiles: [bundle] } = await build({
    bundle: true, entryPoints: [new URL(`../src/${file}`, import.meta.url).pathname], format: "esm", jsx: "automatic", logLevel: "silent", packages: "external", write: false,
  });
  const source = bundle.text.replace(/\bfrom "([^"]+)"/g, (_, specifier) => `from ${JSON.stringify(stubs[specifier] ?? import.meta.resolve(specifier))}`);

  return import(`data:text/javascript;base64,${Buffer.from(source).toString("base64")}`);
}

/** Calls a hook of a source file: `render` gives its result for these arguments, `unmount` ends it. */
export async function mountHook(file, exportName) {
  const react = createReact();
  const { [exportName]: hook } = await importSource(file, registerStubs({ react: react.hooks }));

  return { render: (...args) => react.render(() => hook(...args)), unmount: react.unmount };
}

const createState = (initial) => ({ value: undefined, field: {}, fields: {}, dispatched: [], sent: [], arriving: [], queries: [], ...initial });

/** The HTML that the server sends for a built Admin component: real React, one render, no effect. */
export async function renderAdmin(file, exportName, props, initial = {}) {
  const { [exportName]: component } = await importAdmin(file, registerStubs({ "@payloadcms/ui": createUI(createState(initial)) }));

  return renderToString(createElement(component, props));
}

const OWN_CHILDREN = ["ExistsSelect", "JalaliCalendar", "JalaliDateInput", "LinkableCell"];

/**
 * Loads a built Admin component with Payload's UI and React's hooks replaced by stubs.
 * Every `all()` or `find()` renders the component once. Of its child components only those in `OWN_CHILDREN` are rendered,
 * at every depth, and their elements follow the ones of the component.
 * `dom` gives the node of an element with a ref; without it every ref stays empty.
 * `query` is the query of a list, and `queries` lists every filter that the component gave to it.
 * `sent` lists what the component gave to the form. With `lateValue` the form hands each of these values back only after
 * one more render, as `useField` does.
 */
export async function mountAdmin(file, exportName, props, initial = {}) {
  const state = createState(initial);
  const react = createReact((rendered) => {
    if (!state.dom) return;
    for (const { type, props: { inputRef, ref = inputRef, ...others } } of flatten(rendered)) {
      if (typeof ref === "function") ref(state.dom(type, others) ?? null);
      else if (ref) ref.current = state.dom(type, others);
    }
  });
  const { [exportName]: component } = await importAdmin(file, registerStubs({ "@payloadcms/ui": createUI(state), react: react.hooks }));
  const all = () => {
    const elements = flatten(react.render(component, props));
    const children = [];
    // The list grows during the loop: a child can have children of its own.
    for (const { type, props: own } of elements) {
      if (typeof type !== "function" || !OWN_CHILDREN.includes(type.name)) continue;
      children.push(type.name);
      elements.push(...flatten(react.render(type, own, type.name)));
    }
    react.keep(children);
    state.arriving.shift()?.();

    return elements;
  };
  const find = (type) => all().find((element) =>
    element.type === type || (typeof element.type === "function" && element.type.name === type));

  return { all, find, props, state, unmount: react.unmount };
}
