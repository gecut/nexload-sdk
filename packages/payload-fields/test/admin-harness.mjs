import { readFileSync } from "node:fs";
import { Children, isValidElement } from "react";

// Payload does not export its reducer. The tests need the real one: it decides what an autosave answer may replace.
export const { fieldReducer } = await import(new URL("../../forms/Form/fieldReducer.js", import.meta.resolve("@payloadcms/ui")));

// Data URL modules cannot close over a mount, so each mount registers its stubs here.
const mounts = (globalThis.payloadFieldsAdminMounts ??= []);

const stubModule = (mount, module, names) => `data:text/javascript,${encodeURIComponent(
  `export const { ${names.join(", ")} } = globalThis.payloadFieldsAdminMounts[${mount}][${JSON.stringify(module)}];`,
)}`;

function createReact() {
  const slots = [];
  let call = 0;
  let pendingEffects = [];
  const useEffect = (effect) => {
    const state = slot(() => ({ cleanup: undefined }));
    pendingEffects.push(() => {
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
      useMemo: (create) => create(),
      useRef: (initial) => slot(() => ({ current: initial })),
      useState: (initial) => {
        const state = slot(() => ({ value: typeof initial === "function" ? initial() : initial }));

        return [state.value, (next) => { state.value = typeof next === "function" ? next(state.value) : next; }];
      },
      useEffect,
      useLayoutEffect: useEffect,
    },
    render: (component, props) => {
      call = 0;
      pendingEffects = [];
      const element = component(props);
      for (const run of pendingEffects) run();

      return element;
    },
    // Only the slots of effects have a cleanup.
    unmount: () => { for (const state of slots) state.cleanup?.(); },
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
    TextInput: function TextInput() {},
    useConfig: () => ({ config: { routes: { api: "/api" }, serverURL: "" } }),
    useField: ({ path: fixedPath, potentiallyStalePath }) => {
      // The order of Payload. `contextPath` is right at once when a row moves, the path prop only after the next server render.
      const path = fixedPath ?? state.contextPath ?? potentiallyStalePath;

      return {
        path,
        ...state.field,
        value: state.value === undefined ? state.fields[path]?.value : state.value,
        setValue: (next) => {
          state.value = next;
          reduce({ type: "UPDATE", path, value: next });
        },
      };
    },
    useForm: () => ({
      dispatchFields: dispatch,
      getDataByPath: (path) => state.fields[path]?.value,
    }),
    useFormFields: (select) => select([state.fields, dispatch]),
    useTranslation: () => ({ i18n: { language: state.language ?? "fa" } }),
  };
}

const flatten = (node) => Children.toArray(node).flatMap((child) =>
  isValidElement(child) ? [child, ...flatten(child.props.children)] : []);

/**
 * Loads a built Admin component with Payload's UI and React's hooks replaced by stubs.
 * Every `all()` or `find()` renders the component once; child components are not rendered.
 */
export async function mountAdmin(file, exportName, props, initial = {}) {
  const state = { value: undefined, field: {}, fields: {}, dispatched: [], ...initial };
  const react = createReact();
  const modules = { "@payloadcms/ui": createUI(state), react: react.hooks };
  const mount = mounts.push(modules) - 1;
  const built = new URL(`../dist/admin/${file}.js`, import.meta.url);
  const source = readFileSync(built, "utf8")
    .replace('import "react-day-picker/style.css";', "")
    .replace(/from "([^"]+)"/g, (_, specifier) => {
      const url = specifier in modules
        ? stubModule(mount, specifier, Object.keys(modules[specifier]))
        : specifier.startsWith(".") ? new URL(specifier, built).href : import.meta.resolve(specifier);

      return `from ${JSON.stringify(url)}`;
    });
  const { [exportName]: component } = await import(`data:text/javascript,${encodeURIComponent(source)}`);
  const all = () => flatten(react.render(component, props));
  const find = (type) => all().find((element) =>
    element.type === type || (typeof element.type === "function" && element.type.name === type));

  return { all, find, props, state, unmount: react.unmount };
}
