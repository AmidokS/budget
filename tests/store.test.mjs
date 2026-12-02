// Проверки расчётов приложения: карманные, котёл, кошельки, синхронизация, регулярные платежи.
// Запуск из папки проекта: node --test tests/
import './setup.mjs';
import test, { beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import * as store from '../js/store.js';
import { today, addDays, monthKey } from '../js/utils.js';

store.load();
const tx = (t) => store.put('transactions', { createdAt: Date.now(), ...t });
const SHARED_CAT = store.categoryId('expense', 'Продукты'); // общая по умолчанию
const PERSONAL_CAT = store.categoryId('expense', 'Кафе и рестораны'); // личная по умолчанию

beforeEach(() => {
  for (const t of store.list('transactions')) store.remove('transactions', t.id);
  for (const r of store.list('recurring')) store.remove('recurring', r.id);
  store.remove('shared', 'main');
});

test('карманные: баланс = пополнения из котла − личные траты, остаток переходит в следующий месяц', () => {
  tx({ type: 'transfer', pocket: true, from: store.POT, to: 'w_arthur', person: 'arthur', amount: 500, date: '2026-12-01' });
  tx({ type: 'expense', categoryId: PERSONAL_CAT, person: 'arthur', amount: 120, date: '2026-12-05' });
  tx({ type: 'expense', categoryId: SHARED_CAT, person: 'arthur', amount: 300, date: '2026-12-05' }); // общая — не из карманных
  assert.equal(store.pocketSpent('arthur', '2026-12'), 120);
  assert.equal(store.pocketBalance('arthur', '2026-12'), 380);
  assert.equal(store.pocketCarry('arthur', '2027-01'), 380);
  tx({ type: 'expense', categoryId: PERSONAL_CAT, person: 'arthur', amount: 80, date: '2027-01-03' });
  assert.equal(store.pocketBalance('arthur', '2027-01'), 300);
});

test('карманные: лимит из настроек ограничивает «можно потратить»', () => {
  store.setShared({ pocket: { arthur: 200, lera: 600 } });
  tx({ type: 'transfer', pocket: true, from: store.POT, to: 'w_arthur', person: 'arthur', amount: 500, date: '2026-12-01' });
  tx({ type: 'expense', categoryId: PERSONAL_CAT, person: 'arthur', amount: 150, date: '2026-12-02' });
  const s = store.pocketState('arthur', '2026-12');
  assert.equal(s.canSpend, 50);
  assert.equal(s.blockedBy, 'limit');
});

test('обязательная трата не уменьшает карманные', () => {
  tx({ type: 'transfer', pocket: true, from: store.POT, to: 'w_lera', person: 'lera', amount: 300, date: '2026-12-01' });
  tx({ type: 'expense', categoryId: PERSONAL_CAT, scope: 'fixed', person: 'lera', amount: 200, date: '2026-12-02' });
  assert.equal(store.pocketBalance('lera', '2026-12'), 300);
});

test('кошельки: пополнение карманных не двигает деньги, корректировка меняет баланс', () => {
  tx({ type: 'income', person: 'arthur', wallet: 'w_arthur', amount: 1000, date: '2026-12-01' });
  tx({ type: 'transfer', pocket: true, from: store.POT, to: 'w_arthur', person: 'arthur', amount: 400, date: '2026-12-01' });
  tx({ type: 'expense', categoryId: SHARED_CAT, person: 'arthur', wallet: 'w_arthur', amount: 100, date: '2026-12-02' });
  tx({ type: 'adjust', wallet: 'w_cash', person: 'arthur', amount: 50, date: '2026-12-02' });
  assert.equal(store.walletBalance('w_arthur'), 900);
  assert.equal(store.walletBalance('w_cash'), 50);
  assert.equal(store.potBalance(), 950); // котёл = сумма всех кошельков
});

test('взнос в котёл: общая трата своей картой засчитывается, пополнение карманных — нет', () => {
  tx({ type: 'expense', categoryId: SHARED_CAT, person: 'lera', wallet: 'w_lera', amount: 250, date: '2026-12-03' });
  tx({ type: 'expense', categoryId: PERSONAL_CAT, person: 'lera', wallet: 'w_lera', amount: 999, date: '2026-12-03' });
  tx({ type: 'transfer', pocket: true, from: store.POT, to: 'w_lera', person: 'lera', amount: 300, date: '2026-12-01' });
  assert.deepEqual(store.potContributions('2026-12'), { arthur: 0, lera: 250 });
});

test('синхронизация: побеждает более новая запись, удаление доходит', () => {
  const a = tx({ type: 'expense', categoryId: SHARED_CAT, person: 'arthur', amount: 10, date: '2026-12-01' });
  store.applyRemote({ transactions: { [a.id]: { ...a, amount: 99, updatedAt: a.updatedAt - 1000 } } });
  assert.equal(store.get('transactions', a.id).amount, 10, 'старая версия с сервера не затирает локальную');
  store.applyRemote({ transactions: { [a.id]: { ...a, amount: 20, updatedAt: a.updatedAt + 1000 } } });
  assert.equal(store.get('transactions', a.id).amount, 20, 'новая версия применяется');
  store.applyRemote({ transactions: { [a.id]: { id: a.id, deleted: true, updatedAt: a.updatedAt + 2000 } } });
  assert.equal(store.get('transactions', a.id), null, 'удаление с другого телефона доходит');
});

test('регулярные платежи: создаются один раз, даже если проверка идёт повторно', () => {
  store.put('recurring', {
    id: 'rec1', active: true, type: 'expense', amount: 50, categoryId: SHARED_CAT, person: 'arthur',
    scope: 'shared', freq: 'monthly', day: Number(today().slice(8)), nextDate: addDays(today(), -40), name: 'Тест',
  });
  const first = store.runRecurring();
  assert.ok(first >= 1);
  assert.equal(store.runRecurring(), 0);
  assert.equal(store.list('transactions').filter((t) => t.recurringId === 'rec1').length, first);
  assert.ok(store.get('recurring', 'rec1').nextDate > today());
});

test('регулярные платежи: даты на границах месяцев', () => {
  assert.equal(store.nextOccurrence({ freq: 'monthly', day: 31 }, '2027-01-31'), '2027-02-28');
  assert.equal(store.nextOccurrence({ freq: 'biweekly', start: '2026-12-01' }, '2026-12-10'), '2026-12-15');
  assert.equal(store.nextOccurrence({ freq: 'yearly', month: 1, day: 29 }, '2027-03-01'), '2028-02-29');
});

test('кредит: остаток и число платежей', () => {
  const loan = store.put('loans', { name: 'Тест', total: 1000, paidBefore: 200, monthly: 100, day: 10 });
  tx({ type: 'expense', categoryId: SHARED_CAT, loanId: loan.id, person: 'arthur', amount: 100, date: '2026-12-10' });
  const st = store.loanState(loan);
  assert.equal(st.left, 700);
  assert.equal(st.payments, 7);
  store.remove('loans', loan.id);
});

test('переполненная память: приложение сообщает об ошибке один раз, а не молчит', () => {
  let fired = 0;
  const on = () => fired++;
  window.addEventListener('budget:storage-full', on);
  localStorage.quota = 10;
  try {
    tx({ type: 'expense', categoryId: SHARED_CAT, person: 'arthur', amount: 1, date: '2026-12-01' });
    tx({ type: 'expense', categoryId: SHARED_CAT, person: 'arthur', amount: 2, date: '2026-12-01' });
  } finally {
    localStorage.quota = Infinity;
    window.removeEventListener('budget:storage-full', on);
  }
  assert.equal(fired, 1);
  const t = tx({ type: 'expense', categoryId: SHARED_CAT, person: 'arthur', amount: 3, date: '2026-12-01' });
  assert.ok(JSON.parse(localStorage.getItem('budget.v2')).data.transactions[t.id], 'место появилось — снова сохраняется');
});

test('офлайн-режим: все файлы js/ перечислены в sw.js', () => {
  const sw = readFileSync(new URL('../sw.js', import.meta.url), 'utf8');
  const missing = readdirSync(new URL('../js/', import.meta.url)).filter((f) => f.endsWith('.js') && !sw.includes(`'./js/${f}'`));
  assert.deepEqual(missing, [], 'добавьте эти файлы в APP_SHELL в sw.js, иначе без интернета приложение не запустится');
});

test('разбор месяца: сводка из приложения проходит проверку сервера ИИ', async () => {
  tx({ type: 'expense', categoryId: SHARED_CAT, person: 'arthur', amount: 42, date: today() });
  const { buildSummary } = await import('../js/ai.js');
  const { default: worker } = await import('../ai-server/worker.js');
  const env = { AI: { run: async () => ({ response: 'ok' }) } };
  const res = await worker.fetch(new Request('https://x/review', {
    method: 'POST',
    headers: { Origin: 'https://amidoks.github.io', 'Content-Type': 'application/json' },
    body: JSON.stringify({ family: 'h_abc123def456', summary: buildSummary(monthKey()) }),
  }), env);
  assert.equal(res.status, 200);
});
