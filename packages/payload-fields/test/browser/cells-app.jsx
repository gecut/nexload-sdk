import { ListDrawerContextProvider } from "@payloadcms/ui";

import { FormattedCell } from "../../dist/admin/formatted-cell.js";
import { JalaliDateCell } from "../../dist/admin/jalali-date-cell.js";
import { MoneyCell } from "../../dist/admin/money-cell.js";

const cells = { date: JalaliDateCell, number: MoneyCell, text: FormattedCell };

/** The linked cells of one row, on a page and in a list drawer. */
export function CellsPage({ fields }) {
  const row = fields.map(({ field, clientProps, value }) => {
    const Cell = cells[field.type];

    return <Cell cellData={value} collectionSlug="orders" field={field} key={field.name} link rowData={{ id: 7 }} {...clientProps} />;
  });

  return (
    <>
      <div id="page">{row}</div>
      <ListDrawerContextProvider drawerSlug="orders" onSelect={({ collectionSlug, docID }) => { (window.chosen ??= []).push([collectionSlug, docID]); }}>
        <div id="drawer">{row}</div>
      </ListDrawerContextProvider>
      <button id="after" type="button">After</button>
    </>
  );
}
