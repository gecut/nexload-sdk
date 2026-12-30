import { readFileSync } from "node:fs";
import { Children, isValidElement } from "react";

// Data URL modules cannot close over a mount, so each mount registers its stubs here.
const mounts = (globalThis.sealAdminMounts ??= []);

const stubModule = (mount, module, names) => `data:text/javascript,${encodeURIComponent(
  `export const { ${names.join(", ")} } = globalThis.sealAdminMounts[${mount}][${JSON.stringify(module)}];`,
)}`;

const sameDeps = (left, right) => left !== undefined && right !== undefined && left.length === right.length && left.every((dep, index) => Object.is(dep, right[index]));

/** The hooks the component uses. An effect runs again only when its dependencies change, as in React. */
function createReact() {
  const slots = [];
  let call = 0;
  let dirty = false;
  let pending = [];

  const slot = (create) => {
    const index = call++;

    return (slots[index] ??= create());
  };
  const effect = (phase) => (run, deps) => {
    const state = slot(() => ({}));

    if (sameDeps(state.deps, deps)) return;
    state.deps = deps;
    pending.push({ phase, run: () => {
      state.cleanup?.();
      state.cleanup = run();
    } });
  };

  return {
    hooks: {
      useEffect: effect("passive"),
      useLayoutEffect: effect("layout"),
      useMemo: (create, deps) => {
        const state = slot(() => ({}));

        if (!sameDeps(state.deps, deps)) Object.assign(state, { deps, value: create() });

        return state.value;
      },
      useRef: (initial) => slot(() => ({ current: initial })),
      useState: (initial) => {
        const state = slot(() => ({ value: initial }));

        return [state.value, (next) => {
          state.value = typeof next === "function" ? next(state.value) : next;
          dirty = true;
        }];
      },
    },
    /** Renders until no effect asks for another render. */
    render(component, props) {
      let element;

      do {
        dirty = false;
        call = 0;
        pending = [];
        element = component(props);
        for (const phase of ["layout", "passive"]) for (const entry of pending) if (entry.phase === phase) entry.run();
      } while (dirty);

      return element;
    },
    /** Renders once and leaves the effects alone, as for a hidden tree. */
    renderHidden(component, props) {
      call = 0;
      pending = [];

      return component(props);
    },
    /** Runs every cleanup and keeps the state, as React does with a tree that it hides. */
    unmount() {
      for (const state of slots) {
        state.cleanup?.();
        state.cleanup = undefined;
        // Shown again, every effect runs, whatever its dependencies are.
        if ("deps" in state && !("value" in state)) state.deps = undefined;
      }
    },
  };
}

function createUI(form) {
  return {
    Button: function Button() {},
    FieldDescription: function FieldDescription() {},
    FieldError: function FieldError() {},
    useDocumentInfo: () => ({ savedDocumentData: form.savedDocumentData }),
    useField: () => ({
      value: form.value,
      setValue: (next) => {
        form.value = next;
        form.written.push(next);
      },
      showError: false,
      errorMessage: undefined,
    }),
    useFormFields: (select) => select([form.fields, () => undefined]),
  };
}

const flatten = (node) => Children.toArray(node).flatMap((child) =>
  isValidElement(child) ? [child, ...flatten(child.props.children)] : []);

const textOf = (node) => Children.toArray(node).map((child) => (isValidElement(child) ? textOf(child.props.children) : String(child))).join("");

/**
 * Imports the built client entry with some modules replaced: `stubs` maps a specifier to the URL that stands in for it.
 * Shared chunks are rewritten in the same way, so that no file reaches the real module.
 */
function importClient(stubs) {
  const urls = new Map();
  const rewrite = (built) => {
    if (!urls.has(built.href)) {
      const source = readFileSync(built, "utf8").replace(/\b(from|import) "([^"]+)"/g, (_, keyword, specifier) => {
        const url = stubs[specifier] ?? (specifier.startsWith(".") ? rewrite(new URL(specifier, built)) : import.meta.resolve(specifier));

        return `${keyword} ${JSON.stringify(url)}`;
      });
      // Base64, because the URL of a chunk is part of the text of its importer.
      urls.set(built.href, `data:text/javascript;base64,${Buffer.from(source).toString("base64")}`);
    }

    return urls.get(built.href);
  };

  return import(rewrite(new URL("../../dist/payload/client/index.js", import.meta.url)));
}

/**
 * Loads the built `SealedCredentialsField` with Payload's UI and React's hooks replaced by stubs, and renders it.
 * `form` is what the stubs of Payload read and write; `form.written` lists every value the component gave the form.
 */
export async function mountCredentialsField(props, initial = {}) {
  const form = { value: undefined, fields: {}, savedDocumentData: undefined, written: [], ...initial };
  const react = createReact();
  const modules = { "@payloadcms/ui": createUI(form), react: react.hooks };
  const mount = mounts.push(modules) - 1;
  const stubs = Object.fromEntries(Object.keys(modules).map((specifier) => [specifier, stubModule(mount, specifier, Object.keys(modules[specifier]))]));
  const { SealedCredentialsField } = await importClient(stubs);
  const allProps = { path: "credentialsInput", field: { name: "credentialsInput" }, ...props };
  let hidden = false;
  const render = () => flatten((hidden ? react.renderHidden : react.render)(SealedCredentialsField, allProps));
  // The inputs are child components, which are not rendered: their props are what the test reads and calls.
  const input = (name) => render().find((element) => element.props.input?.name === name)?.props;

  render();

  return {
    form,
    render,
    input,
    type: (name, raw) => input(name).onChange(raw),
    errors: () => render().filter((element) => element.type === "p").map((element) => textOf(element.props.children)),
    unmount: () => {
      react.unmount();
      hidden = true;
    },
    show: () => {
      hidden = false;
      render();
    },
  };
}
