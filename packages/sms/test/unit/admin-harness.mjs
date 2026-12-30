import { registerHooks } from "node:module";

// Modules cannot close over a mount, so the stubs read the current one here.
const current = (globalThis.smsAdminMount = {});

const STUBS = {
  "@payloadcms/ui": `
    const mount = globalThis.smsAdminMount;
    export function Button() {}
    export const toast = { success: (text) => mount.toasts.push(["success", text]), error: (text) => mount.toasts.push(["error", text]) };
    export const useConfig = () => ({ config: { serverURL: "", routes: { api: "/api" } } });
    export const useDocumentInfo = () => ({ id: mount.id });
  `,
  // The entry re-exports it, and it loads the real UI.
  "@nexload-sdk/seal/payload/client": "export const SealedCredentialsField = undefined;",
  // Each component of the entry has one state at most. An effect runs in the render, so the next render sees what it set.
  react: `
    export const useEffect = (effect) => { effect(); };
    const mount = globalThis.smsAdminMount;
    export const useState = (initial) => [mount.state ?? initial, (next) => { mount.state = next; }];
  `,
};

const component = new URL("../../dist/payload/client/index.js", import.meta.url).href;

// Only the entry's own imports are replaced.
registerHooks({
  resolve: (specifier, context, next) =>
    context.parentURL === component && Object.hasOwn(STUBS, specifier)
      ? { url: `data:text/javascript,${encodeURIComponent(STUBS[specifier])}`, shortCircuit: true }
      : next(specifier, context),
});

const { MessageRetryAction, SavedFilters } = await import(component);

/**
 * Renders the built `MessageRetryAction` for document `id`, with Payload's UI, React's state and the browser replaced.
 * `fetch` answers its calls and `confirm` its question; `calls`, `toasts` and `reloads` hold what it did.
 */
export function mountRetryAction(t, { id = 7, confirm = true, fetch }) {
  const { fetch: realFetch, window: realWindow } = globalThis;
  const mount = Object.assign(current, { id, state: undefined, toasts: [], calls: [], reloads: 0 });

  globalThis.window = { confirm: () => confirm, location: { reload: () => { mount.reloads += 1; } } };
  globalThis.fetch = async (url, init) => {
    mount.calls.push({ url, init });

    return fetch(url, init);
  };
  t.after(() => Object.assign(globalThis, { fetch: realFetch, window: realWindow }));

  const button = () => MessageRetryAction().props.children.props;

  return { mount, button, click: () => button().onClick() };
}

/** The first render of the built `SavedFilters`, as on the server, and the one after its effect ran. */
export function renderSavedFilters(filters) {
  Object.assign(current, { state: undefined });

  return { first: SavedFilters({ filters }), second: SavedFilters({ filters }) };
}
