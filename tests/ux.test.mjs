// Проверки после UX-разбора 3.26.2: доход в 50/30/20, неполный первый месяц доходов,
// «≈ в год» в первые дни месяца, найденные обязательные платежи.
import './setup.mjs';
import test, { beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import * as store from '../js/store.js';
import * as plan from '../js/plan.js';
import * as flow from '../js/flow.js';
import * as income from '../js/income.js';
import { findSubscriptions } from '../js/extras.js';
import { today, addDays, monthKey, shiftMonth } from '../js/utils.js';

store.load();
const mk = monthKey();
const cat = (n, type = 'expense') => store.categoryId(type, n);
const put = (t) => store.put('transactions', { createdAt: Date.now(), person: 'arthur', ...t });

beforeEach(() => {
  for (const col of ['transactions', 'goals', 'loans', 'recurring']) for (const x of store.list(col)) store.remove(col, x.id);
  store.remove('shared', 'main');
  store.setShared({ paydays: [{ person: 'arthur', day: 15 }, { person: 'arthur', day: 30 }, { person: 'lera', day: 10 }] });
});

test('50/30/20: зарплата 30-го прошлого месяца — доход этого месяца, как в бюджете', () => {
  put({ type: 'income', categoryId: cat('Зарплата', 'income'), amount: 4000, date: `${shiftMonth(mk, -1)}-30` });
  put({ type: 'expense', categoryId: cat('Продукты'), amount: 1000, date: `${mk}-01` });
  const s = plan.moneySplit(mk);
  assert.equal(s.income, 4000);
  assert.equal(s.pct.needs, 25);
  assert.equal(plan.moneySplit(shiftMonth(mk, -1)).income, 0, 'в прошлом месяце эта зарплата не считается');
});

test('доходы: первый месяц без зарплаты за 30-е прошлого — не полный и в среднее не идёт', () => {
  // учёт начат 1-го числа три месяца назад: зарплату за 30-е до этого не записали
  const m3 = shiftMonth(mk, -3);
  put({ type: 'expense', categoryId: cat('Продукты'), amount: 10, date: `${m3}-01` });
  for (const m of [-3, -2, -1]) for (const d of [15, 30]) {
    const date = `${shiftMonth(mk, m)}-${d}`;
    if (date <= today()) put({ type: 'income', categoryId: cat('Зарплата', 'income'), amount: 4300, date });
  }
  assert.equal(income.firstFullIncomeMonth(), shiftMonth(mk, -2));
  const h = income.incomeStats('arthur');
  assert.ok(h.months.every((m) => m.total === 8600), JSON.stringify(h.months));
  assert.equal(h.min, h.max, 'доход ровный, а не «скачет»');
});

test('доходы: без зарплат в конце месяца первый месяц с 1-го числа — полный', () => {
  store.setShared({ paydays: [{ person: 'arthur', day: 15 }, { person: 'lera', day: 10 }] });
  put({ type: 'expense', categoryId: cat('Продукты'), amount: 10, date: `${shiftMonth(mk, -3)}-01` });
  assert.equal(income.firstFullIncomeMonth(), shiftMonth(mk, -3));
});

test('куда утекло: в первые дни месяца «≈ в год» не считается', () => {
  const xs = [`${mk}-01`, `${mk}-02`, `${mk}-03`].map((date) => ({ type: 'expense', categoryId: cat('Продукты'), person: 'arthur', amount: 20, note: 'Biedronka', date }));
  const early = flow.leaks(xs, { mk, days: 5 });
  assert.equal(early.places[0].perYear, null);
  assert.equal(early.small.perYear, null);
  assert.equal(flow.leaks(xs, { mk, days: 20 }).places[0].perYear, Math.round((60 / 20) * 365 * 100) / 100);
});

test('похоже на обязательные: аренда находится, а после записи в регулярные — пропадает', () => {
  for (const m of [-2, -1, 0]) put({ type: 'expense', categoryId: cat('Жильё и коммуналка'), scope: 'shared', amount: 2800, note: 'Аренда', date: addDays(today(), m * 30) });
  const found = findSubscriptions().find((v) => v.name === 'Аренда');
  assert.ok(found?.must && !found.rec && found.txId, 'найдено и есть операция-образец');
  store.put('recurring', { type: 'expense', name: 'аренда', amount: 2800, categoryId: cat('Жильё и коммуналка'), freq: 'monthly', day: 2, active: false, nextDate: addDays(today(), 400) });
  assert.equal(findSubscriptions().find((v) => v.name === 'Аренда'), undefined);
});
