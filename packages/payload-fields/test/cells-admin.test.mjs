import assert from "node:assert/strict";
import test from "node:test";

import { mountAdmin } from "./admin-harness.mjs";

const cells = [
  {
    file: "money-cell", name: "MoneyCell", value: 125000, text: "۱۲۵٬۰۰۰", type: "number",
    own: { currency: { code: "IRT", label: "تومان", fractionDigits: 0 }, display: { locale: "fa-IR", showCurrency: false } },
  },
  { file: "jalali-date-cell", name: "JalaliDateCell", value: "2025-09-24T08:30:00.000Z", text: "۲ مهر ۱۴۰۴", type: "date", own: { display: {} } },
  { file: "formatted-cell", name: "FormattedCell", value: "09123456789", text: "0912 345 6789", type: "text", own: { kind: "mobile" } },
];
// `data-host` stands for what the cell of a host, which wraps this one, gives in addition.
const shared = { collectionSlug: "orders", rowData: { id: 7 }, linkURL: "/orders/7", viewType: "list", "data-host": "x" };

for (const { file, name, value, text, type, own } of cells) {
  const mount = (props) => mountAdmin(file, name, { ...shared, ...own, cellData: value, field: { name: "f", type }, ...props });

  test(`${name}: the linked column leaves the link and the choice in a drawer to Payload`, async () => {
    const view = await mount({ link: true, columnIndex: 2 });
    const { clientProps, columnIndex, isLinkedColumn } = view.find("RenderDefaultCell").props;
    assert.equal(isLinkedColumn, true);
    assert.equal(columnIndex, 2);
    assert.equal(clientProps.cellData, text);
    assert.equal(clientProps.link, true);
    for (const [prop, given] of Object.entries(shared)) assert.equal(clientProps[prop], given, prop);
    assert.equal(view.find("DefaultCell"), undefined);

    // An empty value can stand in the linked column as well.
    const empty = await mount({ link: true, cellData: null });
    assert.equal(empty.find("RenderDefaultCell").props.clientProps.cellData, "—");
  });

  test(`${name}: every other column is a plain cell with the props it got`, async () => {
    for (const link of [false, undefined]) {
      const onClick = () => {};
      const view = await mount({ link, onClick, className: "host" });
      const { props } = view.find("DefaultCell");
      assert.equal(props.cellData, text);
      assert.equal(props.link, link);
      assert.equal(props.onClick, onClick);
      assert.equal(props.className, "host");
      for (const [prop, given] of Object.entries(shared)) assert.equal(props[prop], given, prop);
      assert.equal(view.find("RenderDefaultCell"), undefined);
    }
  });
}

test("MoneyCell: the minus of an amount in Latin digits stays in front of it in a page from right to left", async () => {
  const shown = async (display) => {
    const view = await mountAdmin("money-cell", "MoneyCell", { ...shared, ...cells[0].own, cellData: -125000, display, field: { name: "f", type: "number" } });

    return view.find("DefaultCell").props.cellData;
  };
  assert.equal(await shown({ digits: "latin" }), "\u200e-125,000 تومان");
  assert.equal(await shown({}), "\u200e\u2212۱۲۵٬۰۰۰ تومان");
});
