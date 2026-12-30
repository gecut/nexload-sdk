import { readFileSync, realpathSync } from "node:fs";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";

// esbuild is a dependency of the bundler, and Next.js is one of `@payloadcms/ui`. This package declares neither.
const { build } = createRequire(realpathSync(fileURLToPath(import.meta.resolve("@nexload-sdk/bundler"))))("esbuild");
const uiEntry = realpathSync(fileURLToPath(import.meta.resolve("@payloadcms/ui")));
const fromUi = createRequire(uiEntry);
const ui = uiEntry.slice(0, uiEntry.lastIndexOf("/dist/") + 6);
const reexport = (names, file) => `export { ${names} } from ${JSON.stringify(file)};`;

/** What the built components and the pages of this check take from `@payloadcms/ui`, from its single files. */
const uiModule = [
  reexport("Form", `${ui}forms/Form/index.js`),
  reexport("useForm, useFormFields", `${ui}forms/Form/context.js`),
  reexport("useField", `${ui}forms/useField/index.js`),
  reexport("FieldLabel", `${ui}fields/FieldLabel/index.js`),
  reexport("FieldError", `${ui}fields/FieldError/index.js`),
  reexport("FieldDescription", `${ui}fields/FieldDescription/index.js`),
  reexport("TextInput", `${ui}fields/Text/Input.js`),
  reexport("Button", `${ui}elements/Button/index.js`),
  reexport("ConfigProvider, useConfig", `${ui}providers/Config/index.js`),
  reexport("ServerFunctionsProvider", `${ui}providers/ServerFunctions/index.js`),
  reexport("UploadHandlersProvider", `${ui}providers/UploadHandlers/index.js`),
  reexport("TranslationProvider, useTranslation", `${ui}providers/Translation/index.js`),
  reexport("ListQueryProvider, useListQuery", `${ui}providers/ListQuery/index.js`),
  reexport("WhereBuilder", `${ui}elements/WhereBuilder/index.js`),
  reexport("DefaultCell", `${ui}elements/Table/DefaultCell/index.js`),
  reexport("RenderDefaultCell", `${ui}providers/TableColumns/RenderDefaultCell/index.js`),
  reexport("ListDrawerContextProvider", `${ui}elements/ListDrawer/Provider.js`),
].join("\n");

const nextModule = [
  reexport("AppRouterContext", fromUi.resolve("next/dist/shared/lib/app-router-context.shared-runtime")),
  reexport("SearchParamsContext", fromUi.resolve("next/dist/shared/lib/hooks-client-context.shared-runtime")),
  reexport("fa", fromUi.resolve("@payloadcms/translations/languages/fa")),
  reexport("en", fromUi.resolve("@payloadcms/translations/languages/en")),
].join("\n");

// Without a server nobody is signed in, so this stands in for the session of an administrator.
const authModule = `
  export const useAuth = () => ({ user: { id: 1 }, permissions: { collections: { orders: { fields: true } } } });
  export const AuthProvider = ({ children }) => children;
`;

const admin = {
  name: "payload-admin",
  setup(plugin) {
    plugin.onResolve({ filter: /^(?:@payloadcms\/ui|virtual:next)$/ }, ({ path }) => ({ path, namespace: "admin" }));
    plugin.onLoad({ filter: /.*/, namespace: "admin" }, ({ path }) => ({ contents: path === "virtual:next" ? nextModule : uiModule, resolveDir: import.meta.dirname }));
    plugin.onLoad({ filter: /providers\/Auth\/index\.js$/ }, () => ({ contents: authModule }));
  },
};

/** One script and one style sheet with the built components in the real form and the real list filter of Payload. */
export async function bundleAdmin() {
  const { outputFiles } = await build({
    entryPoints: [`${import.meta.dirname}/app.jsx`],
    bundle: true,
    define: { "process.env.NODE_ENV": '"development"', "process.env": "{}", global: "globalThis" },
    format: "iife",
    jsx: "automatic",
    loader: { ".scss": "empty", ".svg": "dataurl", ".woff2": "empty" },
    logLevel: "error",
    outdir: "out",
    plugins: [admin],
    write: false,
  });
  const text = (extension) => outputFiles.find(({ path }) => path.endsWith(extension)).text;

  // `app.scss` of Payload, which its root layout loads, sets this size for the whole page.
  const reset = "@layer payload-default { * { box-sizing: border-box; } }";

  return { script: text(".js"), style: [readFileSync(`${ui}styles.css`, "utf8"), reset, text(".css")].join("\n") };
}
