import assert from 'node:assert/strict';
import test from 'node:test';
import { moneyField } from '../dist/money/index.js';
import { messages } from '../dist/i18n/messages.js';
import { UNREADABLE_ENTRY } from '../dist/index.js';
import { mountAdmin } from './admin-harness.mjs';

test('string input is normalized server-side', async () => {
  const f = moneyField({ name: 'price', currency: 'IRT' });
  assert.equal(await f.hooks.beforeValidate.at(-1)({ value: '۱۲۳٬۴۵۶' }), 123456);
});
test('displayCurrency rules', () => {
  assert.throws(() => moneyField({ name: 'p', currency: 'IRT', displayCurrency: 'IRT' }));
  const f = moneyField({ name: 'p', currency: 'IRR', displayCurrency: 'IRT' });
  assert.equal(f.admin.components.Field.clientProps.displayCurrency, 'IRT');
  assert.equal(f.admin.components.Cell.path, '@nexload-sdk/payload-fields/admin/money-cell#MoneyCell');
});
test('English messages', () => {
  assert.equal(moneyField({ name: 'p', currency: 'IRT' }).validate(-1, { req: { i18n: { language: 'en' } } }), messages.en['money.negative']);
});

test('display currency uses resolved currency code', () => {
  assert.doesNotThrow(() => moneyField({ name: 'p', currency: { code: 'IRR', label: 'rial', fractionDigits: 0 }, displayCurrency: 'IRT' }));
  assert.throws(() => moneyField({ name: 'p', currency: { code: 'USD', label: 'dollar', fractionDigits: 2 }, displayCurrency: 'IRT' }), /Invalid money display currency\./);
  assert.throws(() => moneyField({ name: 'p', currency: { code: 'IRR', label: 'rial', fractionDigits: 0 }, displayCurrency: 'IRR' }), /Invalid money display currency\./);
});

test('cleared API input becomes null', async () => {
  const hook = moneyField({ name: 'p', currency: 'IRR' }).hooks.beforeValidate.at(-1);
  assert.equal(await hook({ value: '' }), null);
  assert.equal(await hook({ value: '  \t ' }), null);
});

test('admin preserves typed text, accepts exact tenths, formats on blur, and syncs external changes', async () => {
  const props = { path: 'price', field: {}, currency: { code: 'IRR', label: 'rial', fractionDigits: 0 }, displayCurrency: 'IRT', display: { digits: 'latin', grouping: true } };
  const view = await mountAdmin('money-field', 'MoneyFieldComponent', props, { value: 100 });
  const render = () => view.find('input');
  render();
  let input = render();
  input.props.onChange({ target: { value: '10.5' } });
  assert.equal(view.state.value, 105);
  input = render();
  assert.equal(input.props.value, '10.5');
  input.props.onChange({ target: { value: '10.55' } });
  assert.equal(view.state.value, UNREADABLE_ENTRY);
  input = render();
  assert.equal(input.props.value, '10.55');
  input.props.onChange({ target: { value: '1000.5' } });
  input = render();
  input.props.onBlur();
  assert.equal(render().props.value, '1,000.5');
  view.state.value = 200;
  render();
  assert.equal(render().props.value, '20');
});

test('an amount with letters is refused as a whole, never cut to its first digits', async () => {
  const props = { path: 'price', field: {}, currency: { code: 'IRT', label: 'toman', fractionDigits: 0 }, display: { digits: 'latin', grouping: true } };
  const view = await mountAdmin('money-field', 'MoneyFieldComponent', props, { value: 100 });
  view.find('input').props.onChange({ target: { value: '125هزار' } });
  assert.equal(view.state.value, UNREADABLE_ENTRY);
  assert.equal(view.find('input').props.value, '125هزار');
  view.find('input').props.onChange({ target: { value: '' } });
  assert.equal(view.state.value, null);
});

test('a money field mounted with an unreadable entry shows a word of the language of the Admin', async () => {
  const props = { path: 'price', field: {}, currency: { code: 'IRT', label: 'toman', fractionDigits: 0 }, display: { digits: 'latin', grouping: true } };
  for (const [language, word] of [['fa', UNREADABLE_ENTRY], ['en', 'Unreadable']]) {
    for (const value of [UNREADABLE_ENTRY, NaN]) {
      const view = await mountAdmin('money-field', 'MoneyFieldComponent', props, { value, language });
      view.all(); // The input takes the value over in an effect after the first render.
      assert.equal(view.find('input').props.value, word);
      view.find('input').props.onBlur();
      assert.equal(view.find('input').props.value, word);
      assert.ok(Object.is(view.state.value, value));
    }
  }
});

test('a money field mounted with a number that is no amount says so and keeps the form alive', async () => {
  const props = { path: 'price', field: {}, currency: { code: 'IRT', label: 'toman', fractionDigits: 0 }, display: { digits: 'latin', grouping: true } };
  const alert = (view) => view.all().find((element) => element.props.role === 'alert')?.props.children;
  for (const [value, extra] of [[NaN], [Infinity], [1.5], [NaN, { displayCurrency: 'IRR' }], [Number.MAX_SAFE_INTEGER, { displayCurrency: 'IRR' }]]) {
    const view = await mountAdmin('money-field', 'MoneyFieldComponent', { ...props, ...extra }, { value, field: { showError: true, errorMessage: 'x' } });
    view.all();
    assert.equal(view.find('input').props.value, UNREADABLE_ENTRY);
    assert.equal(view.find('input').props['aria-invalid'], true);
    assert.equal(alert(view), messages.fa['money.unreadable']);
    // One message is enough. FieldError also shows the error that the form state holds under its path.
    assert.equal(view.find('FieldError').props.showError, false);
    assert.equal(view.find('FieldError').props.path, '');
    assert.ok(Object.is(view.state.value, value), 'a mount changes nothing');

    view.find('input').props.onChange({ target: { value: '1200' } });
    assert.equal(view.state.value, extra ? 120 : 1200);
    assert.equal(alert(view), undefined);
    assert.equal(view.find('FieldError').props.path, 'price');
  }
});

test('an amount that cannot be read says so at the field while somebody types', async () => {
  const props = { path: 'price', field: {}, currency: { code: 'IRT', label: 'toman', fractionDigits: 0 }, display: { digits: 'latin', grouping: true } };
  const view = await mountAdmin('money-field', 'MoneyFieldComponent', props, { value: 100, field: { showError: true, errorMessage: 'x' } });
  const type = (text) => view.find('input').props.onChange({ target: { value: text } });
  const shown = () => {
    const elements = view.all();
    const alerts = elements.filter((element) => element.props.role === 'alert');
    const input = elements.find((element) => element.type === 'input').props;
    const { showError, path } = elements.find((element) => element.type.name === 'FieldError').props;
    assert.equal(input['aria-describedby'], alerts[0]?.props.id);

    return { alerts: alerts.map((element) => element.props.children), invalid: input['aria-invalid'], showError, path };
  };
  const unreadable = { alerts: [messages.fa['money.unreadable']], invalid: true, showError: false, path: '' };

  type('125هزار');
  assert.deepEqual(shown(), unreadable);
  view.find('input').props.onBlur();
  assert.deepEqual(shown(), unreadable);

  view.state.field.showError = false;
  for (const text of ['125000', '۱۲۵٬۰۰۰', '125,000']) {
    // No message flashes while a normal amount is typed.
    for (let length = 1; length <= text.length; length++) {
      type(text.slice(0, length));
      assert.deepEqual(shown(), { alerts: [], invalid: false, showError: false, path: 'price' });
    }
  }
});

test('a wrong amount marks the field, like a wrong date', async () => {
  const props = { path: 'price', field: {}, currency: { code: 'IRT', label: 'toman', fractionDigits: 0 }, display: {} };
  for (const [value, showError, expected] of [[100, false, 'field-type money-field'], [100, true, 'field-type money-field error'], [UNREADABLE_ENTRY, false, 'field-type money-field error'], [NaN, false, 'field-type money-field error']]) {
    const view = await mountAdmin('money-field', 'MoneyFieldComponent', props, { value, field: { showError } });
    assert.equal(view.find('div').props.className, expected);
  }
});

test('a money field that the config makes read-only is locked', async () => {
  const props = { path: 'price', currency: { code: 'IRT', label: 'toman', fractionDigits: 0 }, display: {} };
  const locked = async (extra) => (await mountAdmin('money-field', 'MoneyFieldComponent', { ...props, ...extra }, { value: 100 })).find('input').props.readOnly;
  for (const readOnly of [undefined, false, true]) assert.equal(await locked({ field: { admin: { readOnly: true } }, readOnly }), true);
  assert.equal(await locked({ field: {}, readOnly: true }), true);
  assert.ok(!await locked({ field: { admin: {} }, readOnly: false }));
});

test('a money field in a moved row reads and writes its own row', async () => {
  const props = { path: 'rows.1.price', field: {}, currency: { code: 'IRT', label: 'toman', fractionDigits: 0 }, display: { digits: 'latin', grouping: true } };
  const view = await mountAdmin('money-field', 'MoneyFieldComponent', props, {
    contextPath: 'rows.0.price',
    fields: { 'rows.0.price': { value: 200 }, 'rows.1.price': { value: 300 } },
  });
  view.all();
  assert.equal(view.find('input').props.value, '200');
  assert.equal(view.find('input').props.id, 'field-rows__0__price');
  assert.equal(view.find('FieldLabel').props.htmlFor, 'field-rows__0__price');
  for (const type of ['FieldLabel', 'FieldError', 'FieldDescription']) assert.equal(view.find(type).props.path, 'rows.0.price');

  view.find('input').props.onChange({ target: { value: '250' } });
  assert.equal(view.state.fields['rows.0.price'].value, 250);
  assert.equal(view.state.fields['rows.1.price'].value, 300);
});

test('money cell safely handles invalid and overflowing values', async () => {
  const props = { currency: { code: 'IRT', label: 'toman', fractionDigits: 0 }, displayCurrency: 'IRR', display: {} };
  for (const cellData of [1.5, Number.MAX_SAFE_INTEGER + 1, Number.MAX_SAFE_INTEGER, NaN, Infinity]) {
    const view = await mountAdmin('money-cell', 'MoneyCell', { ...props, cellData });
    assert.equal(view.find('DefaultCell').props.cellData, '—');
  }
});
