import { ConfigProvider, Form, ServerFunctionsProvider, TranslationProvider, UploadHandlersProvider, useForm, useFormFields } from "@payloadcms/ui";
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { AppRouterContext, en, fa, SearchParamsContext } from "virtual:next";

import { JalaliDateFieldComponent } from "../../dist/admin/jalali-date-field.js";
import { MoneyFieldComponent } from "../../dist/admin/money-field.js";
import { SlugFieldComponent } from "../../dist/admin/slug-field.js";
import { CellsPage } from "./cells-app.jsx";
import { FilterPage } from "./filter-app.jsx";

/** The check writes it before this script runs: the fields with the props that their factories give. */
const { fixture } = window;
const language = document.documentElement.lang;
const pages = { cells: CellsPage, filter: FilterPage, form: FormPage };
const Page = pages[fixture.page ?? "form"];
const components = { date: JalaliDateFieldComponent, number: MoneyFieldComponent, text: SlugFieldComponent };

const router = { back() {}, forward() {}, prefetch() {}, push() {}, refresh() {}, replace: (url) => window.history.replaceState(null, "", url) };
const searchParams = new URLSearchParams(window.location.search);
const config = {
  admin: { dateFormat: "yyyy" },
  collections: [{ slug: "orders", admin: {}, fields: fixture.fields.map(({ field }) => field) }],
  globals: [],
  localization: false,
  routes: { admin: "/admin", api: "/api" },
  serverURL: "",
};

/** Shows the check what the form would save, and lets it set the state of a form that saves. */
function FormValues() {
  window.setProcessing = useForm().setProcessing;
  window.values = useFormFields(([fields]) => Object.fromEntries(Object.entries(fields).map(([path, { value }]) => [path, value])));

  return null;
}

/** `values` holds the fields of the form that the page does not show. */
function FormPage({ fields }) {
  const values = { ...fixture.values, ...Object.fromEntries(fields.map(({ field, value = null }) => [field.name, value])) };
  const state = Object.fromEntries(Object.entries(values).map(([name, value]) => [name, { initialValue: value, valid: true, value }]));

  return (
    <Form initialState={state}>
      {fields.map(({ field, clientProps }) => {
        const Field = components[field.type];

        return <Field field={field} key={field.name} path={field.name} {...clientProps} />;
      })}
      <button id="after" onClick={() => { window.presses = (window.presses ?? 0) + 1; }} type="button">After</button>
      <FormValues />
    </Form>
  );
}

createRoot(document.getElementById("root")).render(
  <StrictMode>
    <AppRouterContext.Provider value={router}>
      <SearchParamsContext.Provider value={searchParams}>
        <ConfigProvider config={config}>
          <TranslationProvider
            dateFNSKey="en-US" fallbackLang="en" language={language} languageOptions={[]}
            translations={(language === "fa" ? fa : en).translations}
          >
            <ServerFunctionsProvider serverFunction={async () => ({})}>
              <UploadHandlersProvider>
                <Page fields={fixture.fields} />
              </UploadHandlersProvider>
            </ServerFunctionsProvider>
          </TranslationProvider>
        </ConfigProvider>
      </SearchParamsContext.Provider>
    </AppRouterContext.Provider>
  </StrictMode>,
);
