// Своя цифровая клавиатура суммы: что получается в поле после нажатий.
import './setup.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';

globalThis.document ??= new EventTarget(); // ui.js подписывается на события документа при загрузке
const { keypadInput, readAmount } = await import('../js/form-kit.js');

/** Нажать клавиши подряд, курсор в конце. */
const type = (keys, start = '') => {
  let v = start;
  for (const k of keys) { const r = keypadInput(v, v.length, v.length, k); if (r) v = r.value; }
  return v;
};

test('клавиатура суммы: цифры, запятая, копейки', () => {
  assert.equal(type(['0', '8', '6', ',', '4', '0', '5']), '86,40'); // «0» заменяется, третья цифра копеек не пишется
  assert.equal(type([',', '5']), '0,5');
  assert.equal(type(['1', ',', ',', '2']), '1,2');
  assert.equal(type(['1', '2', '3', '4', '5', '6', '7', '8', '9', '9']), '123456789');
});

test('клавиатура суммы: калькулятор и стирание', () => {
  assert.equal(type(['+']), '');
  assert.equal(type(['5', '0', '+', '-', '2']), '50-2'); // второй знак заменяет первый
  assert.equal(type(['1', '0', '+', '5', ',', '5']), '10+5,5');
  assert.equal(type(['1', '2', 'back']), '1');
  assert.equal(type(['1', '2', 'clear']), '');
  assert.equal(keypadInput('86,40', 2, 2, '7').value, '867,40'); // курсор в середине
  assert.equal(keypadInput('86,40', 0, 5, 'back').value, ''); // выделенное стирается целиком
  assert.equal(keypadInput('', 0, 0, 'back'), null);
});

test('сумма с калькулятором сохраняется уже посчитанной', () => {
  assert.equal(readAmount({ value: '86,40+12', defaultValue: '' }), 98.4);
  assert.equal(readAmount({ value: '100-25,5', defaultValue: '' }), 74.5);
  assert.equal(readAmount({ value: '45,9', defaultValue: '' }), 45.9);
});
