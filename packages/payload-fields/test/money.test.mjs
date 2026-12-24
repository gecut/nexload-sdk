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

test('a money field mounted with an unreadable entry shows the word', async () => {
  const props = { path: 'price', field: {}, currency: { code: 'IRT', label: 'toman', fractionDigits: 0 }, display: { digits: 'latin', grouping: true } };
  const view = await mountAdmin('money-field', 'MoneyFieldComponent', props, { value: UNREADABLE_ENTRY });
  view.all(); // The input takes the value over in an effect after the first render.
  assert.equal(view.find('input').props.value, UNREADABLE_ENTRY);
});

test('money cell safely handles invalid and overflowing values', async () => {
  const props = { currency: { code: 'IRT', label: 'toman', fractionDigits: 0 }, displayCurrency: 'IRR', display: {} };
  for (const cellData of [1.5, Number.MAX_SAFE_INTEGER + 1, Number.MAX_SAFE_INTEGER, NaN, Infinity]) {
    const view = await mountAdmin('money-cell', 'MoneyCell', { ...props, cellData });
    assert.equal(view.find('DefaultCell').props.cellData, '—');
  }
});
