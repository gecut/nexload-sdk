import test from 'node:test';
import assert from 'node:assert/strict';
import { UNREADABLE_ENTRY } from '../dist/index.js';
import { mountAdmin } from './admin-harness.mjs';

test('formatted cell forwards link and click props to Payload', async () => {
  const onClick = () => {};
  const props = { cellData: '09123456789', kind: 'mobile', link: true, linkURL: '/record', onClick, rowData: { id: 1 }, field: { name: 'phone', type: 'text' }, collectionSlug: 'users' };
  const { clientProps } = (await mountAdmin('formatted-cell', 'FormattedCell', props)).find('RenderDefaultCell').props;
  assert.equal(clientProps.link, true);
  assert.equal(clientProps.linkURL, '/record');
  assert.equal(clientProps.onClick, onClick);
  assert.equal(clientProps.rowData, props.rowData);
  assert.notEqual(clientProps.cellData, props.cellData);
  const plain = await mountAdmin('formatted-cell', 'FormattedCell', { ...props, link: false, cellData: null });
  assert.equal(plain.find('DefaultCell').props.cellData, '—');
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

test('the class, width, style and placeholder of the config reach the input', async () => {
  const placeholder = { fa: 'مثلا ۰۹۱۲', en: 'e.g. 0912' };
  const admin = { className: 'host', placeholder, width: '50%', style: { color: 'red' } };
  const { props } = (await mountText({ field: { showError: true } }, { field: { name: 'mobile', admin } })).find('TextInput');
  // Payload's input adds its own classes, the error class among them, and translates the placeholder.
  assert.equal(props.className, 'host');
  assert.equal(props.placeholder, placeholder);
  assert.deepEqual(props.style, { color: 'red', '--field-width': '50%' });
  assert.equal(props.showError, true);

  const plain = (await mountText()).find('TextInput').props;
  assert.equal(plain.className, undefined);
  assert.deepEqual(plain.style, { flex: '1 1 auto' });
});

test('Jalali date cell forwards Payload cell props', async () => {
  const onClick = () => {};
  const linked = await mountAdmin('jalali-date-cell', 'JalaliDateCell', { cellData: null, link: true, linkURL: '/item', onClick });
  const { clientProps } = linked.find('RenderDefaultCell').props;
  assert.equal(clientProps.cellData, '—');
  assert.equal(clientProps.link, true);
  assert.equal(clientProps.linkURL, '/item');
  assert.equal(clientProps.onClick, onClick);

  const cell = async (field) => (await mountAdmin('jalali-date-cell', 'JalaliDateCell', { cellData: '2026-12-23T11:00:00.000Z', display: { timeStyle: 'short' }, field })).find('DefaultCell').props;
  const dated = await cell({ name: 'createdAt', type: 'date', admin: { className: 'x' } });
  assert.deepEqual(dated.field, { name: 'createdAt', type: 'text', admin: { className: 'x' } });
  assert.equal(dated.cellData, '۲ دی ۱۴۰۵، ۱۴:۳۰');
  // A consumer that already passes a text field as a workaround keeps working.
  assert.deepEqual((await cell({ name: 'createdAt', type: 'text', admin: {} })).field, { name: 'createdAt', type: 'text', admin: {} });
});

test('Jalali date field keeps validation callback stable between unchanged renders', async () => {
  const view = await mountAdmin('jalali-date-field', 'JalaliDateFieldComponent', { appearance: 'dayOnly', display: {}, field: { name: 'day' }, path: 'day' });
  for (const [language, message] of [['fa', 'تاریخ معتبر نیست.'], ['en', 'Invalid date.']]) {
    view.state.language = language;
    view.all();
    const { validate } = view.state;
    view.all();
    assert.equal(view.state.validate, validate);
    assert.equal(validate(UNREADABLE_ENTRY), message);
    for (const value of [null, undefined, '2025-09-24T08:30:00.000Z']) assert.equal(validate(value), true);
  }
});
