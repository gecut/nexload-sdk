import { ListQueryProvider, useListQuery, WhereBuilder } from "@payloadcms/ui";

import { JalaliDateFilter } from "../../dist/admin/jalali-date-filter.js";

/** Shows the check the query of the list. */
function ListQuery() {
  window.where = useListQuery().query?.where;

  return null;
}

/** The list filter of Payload with the filters that the fields bring. */
export function FilterPage({ fields }) {
  const filters = new Map(fields.map(({ field, clientProps }) => [field.name, <JalaliDateFilter key={field.name} {...clientProps} />]));

  return (
    <ListQueryProvider collectionSlug="orders" data={{}} modifySearchParams query={{ limit: 10 }}>
      <WhereBuilder collectionPluralLabel="orders" collectionSlug="orders" fields={fields.map(({ field }) => field)} renderedFilters={filters} />
      <ListQuery />
      <button id="after" type="button">After</button>
    </ListQueryProvider>
  );
}
