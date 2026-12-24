import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { mountAdmin } from './admin-harness.mjs';

// Stub only the UI module: its Node entry loads browser-only CSS.
const stub = 'data:text/javascript,' + encodeURIComponent('export function DefaultCell() {}');
const cellSource = readFileSync(new URL('../dist/admin/formatted-cell.js', import.meta.url), 'utf8')
  .replace('"@payloadcms/ui"', JSON.stringify(stub))
  .replace('"@nexload-sdk/persian/bank"', JSON.stringify(import.meta.resolve('@nexload-sdk/persian/bank')))
  .replace('"@nexload-sdk/persian/mobile"', JSON.stringify(import.meta.resolve('@nexload-sdk/persian/mobile')))
  .replace('"react/jsx-runtime"', JSON.stringify(import.meta.resolve('react/jsx-runtime')));
const { FormattedCell } = await import('data:text/javascript,' + encodeURIComponent(cellSource));

test('formatted cell forwards link and click props to DefaultCell', () => {
  const onClick = () => {};
  const props = { cellData: '09123456789', kind: 'mobile', link: true, linkURL: '/record', onClick, rowData: { id: 1 }, field: { name: 'phone', type: 'text' }, collectionSlug: 'users' };
  const element = FormattedCell(props);
  assert.equal(element.type.name, 'DefaultCell');
  assert.equal(element.props.link, true);
  assert.equal(element.props.linkURL, '/record');
  assert.equal(element.props.onClick, onClick);
  assert.equal(element.props.rowData, props.rowData);
  assert.notEqual(element.props.cellData, props.cellData);
  assert.equal(FormattedCell({ ...props, cellData: null }).props.cellData, '—');
});

const mountText = (state, props) => mountAdmin('validated-text-field', 'ValidatedTextFieldComponent', {
  field: { name: 'mobile' }, kind: 'mobile', path: 'mobile', ...props,
}, state);

test('a text field in a moved row reads and writes its own row', async () => {
  const view = await mountText({
    contextPath: 'rows.0.mobile',
    fields: { 'rows.0.mobile': { value: '09120000000' }, 'rows.1.mobile': { value: '09121111111' } },
  }, { path: 'rows.1.mobile' });
  const input = view.find('TextInput');
  assert.equal(input.props.value, '09120000000');
  assert.equal(input.props.path, 'rows.0.mobile');
  // Payload's TextInput builds its id from the path in the same way.
  assert.equal(input.props.Label.props.htmlFor, 'field-rows__0__mobile');
  for (const slot of ['Label', 'Error', 'Description']) assert.equal(input.props[slot].props.path, 'rows.0.mobile');

  input.props.onChange({ target: { value: '0912' } });
  assert.equal(view.state.fields['rows.0.mobile'].value, '0912');
  assert.equal(view.state.fields['rows.1.mobile'].value, '09121111111');
});

test('a text field that the config makes read-only is locked', async () => {
  const locked = async (props) => (await mountText({}, props)).find('TextInput').props.readOnly;
  for (const readOnly of [undefined, false, true]) assert.equal(await locked({ field: { admin: { readOnly: true } }, readOnly }), true);
  assert.equal(await locked({ readOnly: true }), true);
  assert.ok(!await locked({ field: { admin: {} }, readOnly: false }));
});

test('Jalali date cell forwards Payload cell props', async () => {
  const source = readFileSync(new URL('../dist/admin/jalali-date-cell.js', import.meta.url), 'utf8')
    .replace('"@payloadcms/ui"', JSON.stringify(stub))
    .replace('"react/jsx-runtime"', JSON.stringify(import.meta.resolve('react/jsx-runtime')))
    .replace('"@nexload-sdk/persian/date"', JSON.stringify(import.meta.resolve('@nexload-sdk/persian/date')));
  const { JalaliDateCell } = await import('data:text/javascript,' + encodeURIComponent(source));
  const onClick = () => {};
  const result = JalaliDateCell({ cellData: null, link: true, linkURL: '/item', onClick });
  assert.equal(result.props.cellData, '—');
  assert.equal(result.props.link, true);
  assert.equal(result.props.linkURL, '/item');
  assert.equal(result.props.onClick, onClick);

  const cell = (field) => JalaliDateCell({ cellData: '2026-12-23T11:00:00.000Z', display: { timeStyle: 'short' }, field }).props;
  const dated = cell({ name: 'createdAt', type: 'date', admin: { className: 'x' } });
  assert.deepEqual(dated.field, { name: 'createdAt', type: 'text', admin: { className: 'x' } });
  assert.equal(dated.cellData, '۲ دی ۱۴۰۵، ۱۴:۳۰');
  // A consumer that already passes a text field as a workaround keeps working.
  assert.deepEqual(cell({ name: 'createdAt', type: 'text', admin: {} }).field, { name: 'createdAt', type: 'text', admin: {} });
});

test('Jalali date field keeps validation callback stable between unchanged renders', () => {
  const source = readFileSync(new URL('../src/admin/jalali-date-field.tsx', import.meta.url), 'utf8');
  assert.match(source, /const validate = useCallback\([\s\S]*?\[invalidMessage\]\s*\)/);
  assert.match(source, /useField<string \| null>\(\{[\s\S]*?\bvalidate,/);
});
