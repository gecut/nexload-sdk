import assert from 'node:assert/strict';
import test, { beforeEach } from 'node:test';
import { moneyField } from '../dist/money/index.js';
import { messages } from '../dist/i18n/messages.js';
import { formatMoney, parseMoneyToMinorUnits, UNREADABLE_ENTRY } from '../dist/index.js';
import { mountAdmin, renderAdmin } from './admin-harness.mjs';

const toman = { path: 'price', field: {}, currency: { code: 'IRT', label: 'toman', fractionDigits: 0 }, display: { digits: 'latin', grouping: true } };
const mountMoney = (props, initial) => mountAdmin('money-field', 'MoneyFieldComponent', { ...toman, ...props }, initial);
// While a mistake has no message yet, the field listens on the document and on the window.
beforeEach(() => {
  globalThis.document = new EventTarget();
  globalThis.window = new EventTarget();
});
/** Changes the text of the input. `edit` is what the browser says about the change. */
const type = (view, text, edit) => view.find('input').props.onChange({ target: { value: text }, nativeEvent: edit });
const shownText = (view) => view.find('input').props.value;
const settled = () => new Promise((resolve) => { setTimeout(resolve); });
/** Moves the focus out of the field, as the browser does. */
const leave = async (view) => {
  view.find('input').props.onBlur();
  view.all()[0].props.ref.current = { contains: () => false };
  document.dispatchEvent(new Event('focusout'));
  await settled();
};
const alertOf = (view) => view.all().find((element) => element.props.role === 'alert')?.props.children;

test('string input is normalized server-side', async () => {
  const f = moneyField({ name: 'price', currency: 'IRT' });
  assert.equal(await f.hooks.beforeValidate.at(-1)({ value: '۱۲۳٬۴۵۶' }), 123456);
  assert.equal(await f.hooks.beforeValidate.at(-1)({ value: '125000.5' }), 125000.5);
  await assert.rejects(f.hooks.beforeValidate.at(-1)({ value: '125000.00000000000001', data: {}, field: f, path: ['price'], collection: { slug: 'orders', flattenedFields: [f] }, req: { payload: { blocks: {} }, i18n: { language: 'en' } } }), /price/i);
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

test('a money field that the config or the permissions make read-only is text', async () => {
  const props = { path: 'price', field: {}, currency: { code: 'IRT', label: 'toman', fractionDigits: 0 }, display: { locale: 'fa-IR' } };
  const locks = [{ readOnly: true }, ...[undefined, false, true].map((readOnly) => ({ field: { admin: { readOnly: true } }, readOnly }))];
  for (const lock of locks) {
    const elements = (await mountAdmin('money-field', 'MoneyFieldComponent', { ...props, ...lock }, { value: 125000 })).all();
    assert.equal(elements.find((element) => element.type === 'input'), undefined);
    const text = elements.find((element) => element.props.className === 'money-field__text');
    assert.equal(text.type, 'span');
    assert.equal(text.props.id, 'field-price');
    assert.equal(text.props.children, '۱۲۵٬۰۰۰');
    assert.equal(elements.find((element) => element.props.className === 'money-field__currency').props.children, 'toman');
  }
  for (const [value, expected] of [[null, '—'], [0, '۰'], [UNREADABLE_ENTRY, UNREADABLE_ENTRY], [NaN, UNREADABLE_ENTRY]]) {
    const view = await mountAdmin('money-field', 'MoneyFieldComponent', { ...props, readOnly: true }, { value });
    assert.equal(view.all().find((element) => element.props.className === 'money-field__text').props.children, expected);
  }
  assert.ok(!(await mountAdmin('money-field', 'MoneyFieldComponent', { ...props, field: { admin: {} }, readOnly: false }, { value: 100 })).find('input').props.readOnly);
});

test('a form that loads or saves locks the money input and keeps its text', async () => {
  const props = { path: 'price', field: {}, currency: { code: 'IRT', label: 'toman', fractionDigits: 0 }, display: { digits: 'latin' } };
  const view = await mountAdmin('money-field', 'MoneyFieldComponent', props, { value: 1000 });
  type(view, '10005');
  view.state.field.disabled = true;
  const input = view.find('input').props;
  assert.equal(input.readOnly, true);
  assert.equal(input.value, '10005');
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

test('an amount text is read exactly or not at all', () => {
  for (const text of ['125,5', '1,2,3', '12,34', '125_000', '1234,567', '125هزار', '125,000 تومان', '125,', '', '1e5', '1\n2']) {
    assert.throws(() => parseMoneyToMinorUnits(text, 'IRT'), { name: 'TypeError', message: 'Invalid money input.' }, text);
  }
  assert.equal(parseMoneyToMinorUnits('\u200e\u2212۱۲۵٬۰۰۰', 'IRT'), -125000);
  assert.equal(parseMoneyToMinorUnits('۱۲۵،۰۰۰', 'IRT'), 125000);
  const dollar = { code: 'USD', label: 'dollar', fractionDigits: 2 };
  assert.equal(parseMoneyToMinorUnits('۱٬۲۵۰٫۵', dollar), 125050);
  assert.throws(() => parseMoneyToMinorUnits('1.255', dollar), /unsupported precision/);
  assert.throws(() => parseMoneyToMinorUnits('9007199254740993', 'IRT'), /safe integer range/);
  for (const amount of [-5, -125000, 0, 9007199254740991]) {
    for (const display of [{ locale: 'fa-IR' }, {}, { digits: 'latin' }]) {
      assert.equal(parseMoneyToMinorUnits(formatMoney(amount, 'IRT', { ...display, showCurrency: false }), 'IRT'), amount);
    }
  }
});

test('`digits: "latin"` of a money field works without a locale', () => {
  const shown = (display) => {
    const { currency, display: resolved } = moneyField({ name: 'price', currency: 'IRT', display }).admin.components.Cell.clientProps;

    return formatMoney(125000, currency, resolved);
  };
  assert.equal(shown({ digits: 'latin' }), '125,000 تومان');
  assert.equal(shown(undefined), '۱۲۵٬۰۰۰ تومان');
  assert.equal(shown({ digits: 'persian' }), '۱۲۵٬۰۰۰ تومان');
  assert.equal(shown({ digits: 'latin', locale: 'fa-IR' }), '۱۲۵٬۰۰۰ تومان');
});

test('the default display of a money field keeps the locale fa-IR', () => {
  const { display } = moneyField({ name: 'price', currency: 'IRT' }).admin.components.Field.clientProps;
  assert.deepEqual(display, { locale: 'fa-IR', digits: 'persian', grouping: true, showCurrency: true });
});

test('formatMoney reuses its number formats and keeps a limited number of them', (t) => {
  const NumberFormat = Intl.NumberFormat;
  let built = 0;
  t.after(() => { Intl.NumberFormat = NumberFormat; });
  Intl.NumberFormat = function (...args) {
    built++;

    return new NumberFormat(...args);
  };

  const show = (display, fractionDigits = 0) => formatMoney(1234567, { code: 'X', label: 'x', fractionDigits }, { showCurrency: false, ...display });
  const first = { locale: 'en-GB' };
  for (let index = 0; index < 1000; index++) assert.equal(show(first), '1,234,567');
  assert.ok(built <= 1, `${built} formats built`);

  const others = ['en-US', 'de-DE', 'fa-IR', 'fr-FR', 'sv-SE'].flatMap((locale) =>
    [true, false].flatMap((grouping) => Array.from({ length: 20 }, (_, fractionDigits) => [{ locale, grouping }, fractionDigits])));
  assert.equal(others.length, 200);
  built = 0;
  for (const [display, fractionDigits] of others) {
    const expected = new NumberFormat(display.locale, { useGrouping: display.grouping, minimumFractionDigits: fractionDigits, maximumFractionDigits: fractionDigits }).format(1234567 / 10 ** fractionDigits);
    assert.equal(show(display, fractionDigits), expected);
    // A format in use is not dropped.
    show({ locale: 'en-IN' });
  }
  assert.equal(built, 201);
  show(first);
  assert.equal(built, 202, 'the first format had left');
});

test('a negative amount in the Admin can be edited', async () => {
  const field = moneyField({ name: 'price', currency: 'IRT', allowNegative: true });
  const view = await mountAdmin('money-field', 'MoneyFieldComponent', { path: 'price', field: {}, ...field.admin.components.Field.clientProps }, { value: -5000 });
  view.all();
  const { value } = view.find('input').props;
  assert.equal(value, '\u200e\u2212۵٬۰۰۰');
  view.find('input').props.onChange({ target: { value: `${value}1` } });
  assert.equal(view.state.value, -50001);
  view.find('input').props.onBlur();
  assert.equal(view.find('input').props.value, '\u200e\u2212۵۰٬۰۰۱');
});

test('the first render of a money field holds the amount, on the server too', async () => {
  const props = { ...toman, display: { locale: 'fa-IR' } };
  assert.equal(shownText(await mountAdmin('money-field', 'MoneyFieldComponent', props, { value: 125000 })), '۱۲۵٬۰۰۰');
  assert.match(await renderAdmin('money-field', 'MoneyFieldComponent', props, { value: 125000 }), /<input[^>]* value="۱۲۵٬۰۰۰"/);
  assert.match(await renderAdmin('money-field', 'MoneyFieldComponent', { ...props, readOnly: true }, { value: 125000 }), /<span[^>]*>۱۲۵٬۰۰۰<\/span>/);
});

test('the text of a money input stays while the form hands older amounts back', async () => {
  const view = await mountMoney({}, { value: 1000, lateValue: true });
  assert.equal(shownText(view), '1,000');
  for (const text of ['1,0005', '1,00055', '1,000555']) {
    type(view, text);
    for (let render = 0; render < 3; render++) assert.equal(shownText(view), text);
  }
  assert.deepEqual(view.state.sent, [10005, 100055, 1000555]);
  view.find('input').props.onBlur();
  assert.equal(shownText(view), '1,000,555');
  // The answer of an autosave with the same amount changes nothing, another amount replaces the text.
  type(view, '1,000,5556');
  view.all();
  view.state.value = 10005556;
  assert.equal(shownText(view), '1,000,5556');
  view.state.value = 7;
  assert.equal(shownText(view), '7');
});

test('an undone edit gives the stored amount back', async () => {
  const props = { currency: { code: 'IRR', label: 'rial', fractionDigits: 0 }, displayCurrency: 'IRT' };
  const view = await mountMoney(props, { value: 12345 });
  assert.equal(shownText(view), '1,234.5');
  view.find('input').props.onBlur();
  assert.equal(shownText(view), '1,234.5');
  assert.deepEqual(view.state.sent, []);
  type(view, '1,234.56');
  type(view, '1,234.5');
  view.find('input').props.onBlur();
  assert.equal(shownText(view), '1,234.5');
  assert.equal(view.state.sent.at(-1), 12345);
});

test('a digit in a grouped amount counts, a separator that somebody brings must stand in its place', async () => {
  const cases = [
    // before, after, what the browser says, sent
    ['1,000', '1,0005', { inputType: 'insertText', data: '5' }, 10005],
    ['1,000', '1,5', { inputType: 'insertText', data: '5' }, 15],
    ['1,000', '1,0005', undefined, 10005],
    ['1,000', '125,5', undefined, UNREADABLE_ENTRY],
    ['1,000', '125,5', { inputType: 'insertFromPaste', data: '125,5' }, UNREADABLE_ENTRY],
    ['1,000', '1,5', undefined, UNREADABLE_ENTRY],
    ['1,000', '1,5', { inputType: 'insertFromPaste', data: '1,5' }, UNREADABLE_ENTRY],
    ['1,000', '1,0', { inputType: 'insertFromPaste', data: '1,0' }, UNREADABLE_ENTRY],
    ['1,000', '125,500', { inputType: 'insertFromPaste', data: '125,500' }, 125500],
  ];
  for (const [before, after, edit, sent] of cases) {
    const view = await mountMoney({}, { value: 1000 });
    assert.equal(shownText(view), before);
    type(view, after, edit);
    assert.equal(view.state.value, sent, `${after} ${edit?.inputType}`);
    assert.equal(alertOf(view), undefined, 'no message while somebody types');
    await leave(view);
    assert.equal(alertOf(view), sent === UNREADABLE_ENTRY ? messages.fa['money.unreadable'] : undefined);
    assert.equal(shownText(view), sent === UNREADABLE_ENTRY ? after : formatMoney(sent, 'IRT', { digits: 'latin', showCurrency: false }));
  }
});

test('a text that has the form of the field again can be edited like one of the field', async () => {
  const view = await mountMoney({}, { value: 1000 });
  type(view, '1,0005', { inputType: 'insertText', data: '5' });
  type(view, '1,000', { inputType: 'historyUndo', data: null });
  assert.equal(view.state.value, 1000);
  type(view, '1,0007', { inputType: 'insertText', data: '7' });
  assert.equal(view.state.value, 10007);
  // Undo and redo can also bring a separator of the person back.
  type(view, '125,5', { inputType: 'historyRedo', data: null });
  assert.equal(view.state.value, UNREADABLE_ENTRY);
  type(view, '125,50', { inputType: 'insertText', data: '0' });
  assert.equal(view.state.value, UNREADABLE_ENTRY);
});

test('a comma that somebody typed as a decimal mark is never dropped', async () => {
  const view = await mountMoney({}, { value: null });
  for (const text of ['1', '12', '125', '125,', '125,5']) type(view, text);
  assert.equal(view.state.value, UNREADABLE_ENTRY);
  await leave(view);
  assert.equal(alertOf(view), messages.fa['money.unreadable']);
  // Neither the blur nor another digit makes the comma one of the field.
  type(view, '125,50');
  assert.equal(view.state.value, UNREADABLE_ENTRY);
  assert.equal(alertOf(view), messages.fa['money.unreadable'], 'the message stays until the text can be read');
  type(view, '125,500');
  assert.equal(view.state.value, 125500);
  assert.equal(alertOf(view), undefined);
  view.find('input').props.onBlur();
  // Now the separators are the ones of the field.
  type(view, '125,5007');
  assert.equal(view.state.value, 1255007);
  // An empty input starts again.
  type(view, '1,', undefined);
  type(view, '');
  assert.equal(view.state.value, null);
  type(view, '7');
  assert.equal(view.state.value, 7);
});

test('an amount from outside ends the rules of the text before it', async () => {
  const view = await mountMoney({}, { value: null });
  type(view, '125,');
  view.state.value = 1000;
  assert.equal(shownText(view), '1,000');
  type(view, '1,0005');
  assert.equal(view.state.value, 10005);
});

test('letters are named at once, an unfinished amount only after the blur', async () => {
  for (const text of ['125هزار', '12x', '$5']) {
    const view = await mountMoney({}, { value: 1000 });
    type(view, text);
    assert.equal(alertOf(view), messages.fa['money.unreadable'], text);
  }
  for (const text of ['-', '\u200e\u2212', '125,', '10.', '۱۲۵٬', '۱۲٫۵']) {
    const view = await mountMoney({ allowNegative: true }, { value: 1000 });
    type(view, text);
    assert.equal(view.state.value, UNREADABLE_ENTRY);
    assert.equal(alertOf(view), undefined, text);
    assert.equal(view.find('div').props.className, 'field-type money-field');
    assert.equal(view.find('FieldError').props.path, 'price');
    await leave(view);
    assert.equal(alertOf(view), messages.fa['money.unreadable'], text);
    assert.equal(view.find('div').props.className, 'field-type money-field error');
  }
});

test('the message about an amount waits for the end of a press, so the pressed button keeps its click', async () => {
  const view = await mountMoney({}, { value: 1000 });
  type(view, '125,5', { inputType: 'insertFromPaste', data: '125,5' });
  view.all();
  window.dispatchEvent(new Event('pointerdown'));
  await leave(view);
  assert.equal(alertOf(view), undefined, 'pressed');
  window.dispatchEvent(new Event('pointerup'));
  assert.equal(alertOf(view), undefined, 'the click comes right after the release');
  await settled();
  assert.equal(alertOf(view), messages.fa['money.unreadable']);
});

test('a money input that holds only spaces or invisible marks is empty', async () => {
  for (const text of ['  ', '\u200e', '\u200f ']) {
    const view = await mountMoney({ allowNegative: true }, { value: -5 });
    type(view, text);
    assert.equal(view.state.value, null);
    view.find('input').props.onBlur();
    assert.equal(shownText(view), '');
    assert.equal(alertOf(view), undefined);
  }
});

test('the options for the look of a money field reach the page', async () => {
  const admin = { className: 'own', width: '50%', style: { color: 'red' }, placeholder: { fa: 'مبلغ', en: 'Amount' } };
  const outer = (view) => view.find('div').props;
  for (const [language, placeholder] of [['fa', 'مبلغ'], ['fa-IR', 'مبلغ'], ['en', 'Amount']]) {
    const view = await mountMoney({ field: { admin } }, { value: 1, language });
    assert.equal(outer(view).className, 'field-type money-field own');
    assert.deepEqual(outer(view).style, { color: 'red', '--field-width': '50%' });
    assert.equal(view.find('input').props.placeholder, placeholder);
    assert.equal(view.find('input').props.dir, undefined);
  }
  const text = await mountMoney({ field: { admin: { placeholder: '125,000', style: { flex: '0 0 10rem' } } } }, { value: UNREADABLE_ENTRY });
  assert.equal(text.find('input').props.placeholder, '125,000');
  assert.deepEqual(outer(text).style, { flex: '0 0 10rem' });
  assert.equal(outer(text).className, 'field-type money-field error');
  const plain = await mountMoney({}, { value: 1 });
  assert.deepEqual(outer(plain).style, { flex: '1 1 auto' });
  assert.equal(plain.find('input').props.placeholder, undefined);
});

test('the message of a money field stands before its input, the currency after it', async () => {
  const html = await renderAdmin('money-field', 'MoneyFieldComponent', toman, { value: UNREADABLE_ENTRY });
  assert.match(html, /^<div class="field-type money-field error"[^>]*><p [^>]*>[^<]*<\/p><input [^>]*\/><span class="money-field__currency">toman<\/span><\/div>$/);
  const [message] = html.match(/<p [^>]*>/);
  for (const part of ['class="money-field__error"', 'id="field-price-unreadable"', 'role="alert"']) assert.ok(message.includes(part), message);
});
