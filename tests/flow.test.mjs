// «Куда утекло», переводы после зарплаты, разбор обязательных платежей.
import './setup.mjs';
import test, { beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import * as store from '../js/store.js';
import * as flow from '../js/flow.js';
import { today, addDays } from '../js/utils.js';

store.load();

beforeEach(() => {
  for (const col of ['transactions', 'goals', 'loans', 'recurring']) for (const x of store.list(col)) store.remove(col, x.id);
  store.remove('shared', 'main');
});

const cat = (n) => store.categoryId('expense', n);
const tx = (date, amount, note = '', extra = {}) => ({ type: 'expense', categoryId: cat('Продукты'), person: 'arthur', amount, note, date, createdAt: Date.now(), ...extra });

test('куда утекло: мелочи до 30 zł и сколько в год, частые места, дорогой день недели', () => {
  // ноябрь 2026: 1-е — воскресенье; по субботам (7, 14, 21, 28) — по 200, в будни — Żabka по 12
  const xs = [];
  for (const d of [7, 14, 21, 28]) xs.push(tx(`2026-11-${String(d).padStart(2, '0')}`, 200, 'Lidl'));
  for (const d of [2, 3, 4, 5, 9, 10]) xs.push(tx(`2026-11-${String(d).padStart(2, '0')}`, 12, 'Żabka'));
  xs.push(tx('2026-11-11', 12, ' żabka '));
  xs.push(tx('2026-11-12', 500, 'Аренда', { recurringId: 'r1' }), tx('2026-11-13', 300, 'Долг', { loanId: 'l1' }));
  const l = flow.leaks(xs, { mk: '2026-11', days: 30 });
  assert.equal(l.total, 884, 'регулярное и долги не считаются');
  assert.equal(l.small.count, 7);
  assert.equal(l.small.total, 84);
  assert.equal(l.small.perYear, Math.round((84 / 30) * 365 * 100) / 100);
  assert.deepEqual(l.places.map((p) => [p.name, p.count, p.total]), [['Lidl', 4, 800], ['Żabka', 7, 84]], 'одно место, как ни пиши');
  assert.equal(l.weekday.dow, 6);
  assert.equal(l.weekday.name, 'по субботам');
  assert.equal(l.weekday.avg, 200);
  assert.equal(l.daysWith, 11);
});

test('переводы после зарплаты: карманные остаются, отложенное — на сбережения, долг, платежи до следующей зарплаты, общее в день', () => {
  const t = today();
  store.setShared({ paydays: [{ person: 'arthur', day: Number(addDays(t, 10).slice(8)) }, { person: 'lera', day: Number(addDays(t, 10).slice(8)) }] });
  store.put('recurring', { name: 'Аренда машины', type: 'expense', amount: 1000, freq: 'biweekly', start: t, active: true, categoryId: cat('Транспорт'), scope: 'fixed', person: 'arthur', nextDate: addDays(t, 3) });
  store.put('recurring', { name: 'Spotify', type: 'expense', amount: 20, freq: 'monthly', day: 1, start: t, active: true, categoryId: cat('Подписки'), scope: 'personal', person: 'arthur', nextDate: addDays(t, 2) });
  const loan = store.put('loans', { name: 'Папе', kind: 'person', total: 4500, monthly: 0 });
  const salary = { id: 's1', type: 'income', amount: 6000, person: 'arthur', wallet: 'w_arthur', date: t };
  const moves = flow.salaryMoves(salary, [
    { kind: 'pocket', person: 'arthur', amount: 600 },
    { kind: 'goal', goalId: 'g', label: 'Подушка', amount: 1000 },
    { kind: 'goal', goalId: 'e', label: 'Техосмотр', amount: 150 },
    { kind: 'debt', loanId: loan.id, icon: '👨', amount: 1500 },
    { kind: 'goal', goalId: 'x', label: 'Выключено', amount: 0 },
  ]);
  const M = Object.fromEntries(moves.map((m) => [m.k, m]));
  assert.equal(M.pocket.title, 'Карманные — оставить на карте');
  assert.equal(M.save.amount, 1150);
  assert.match(M.save.sub, /Подушка.*Техосмотр/);
  assert.equal(M['d:' + loan.id].title, 'Отдать: Папе');
  const salaryDate = store.payWindow({ day: Number(addDays(t, 10).slice(8)) }, +t.slice(0, 4), +t.slice(5, 7) - 1).date;
  assert.ok(M.bills, 'аренда машины до следующей зарплаты');
  assert.ok(M.bills.amount >= 1000 && !/Spotify/.test(M.bills.sub), 'личная подписка — из карманных, не отсюда');
  assert.equal(M.shared.amount, Math.round((6000 - 600 - 1150 - 1500 - M.bills.amount) * 100) / 100);
  assert.ok(moves.every((m) => m.done === false));
  assert.ok(salaryDate > t);
  // пока не всё сделано — карточка на главной
  store.put('transactions', { ...salary, moves });
  assert.equal(flow.pendingMoves()?.id, 's1');
  store.put('transactions', { ...salary, moves: moves.map((m) => ({ ...m, done: true })) });
  assert.equal(flow.pendingMoves(), null);
});

test('обязательные: в месяц и в год, доля дохода, что освободится после долга', () => {
  const t = today();
  const rent = store.put('recurring', { name: 'Аренда машины', type: 'expense', amount: 1000, freq: 'biweekly', start: t, active: true, categoryId: cat('Транспорт'), scope: 'fixed', nextDate: addDays(t, 3) });
  store.put('recurring', { name: 'Квартира', type: 'expense', amount: 3000, freq: 'monthly', day: 5, start: t, active: true, categoryId: cat('Жильё и коммуналка'), scope: 'fixed', nextDate: addDays(t, 5) });
  store.put('recurring', { name: 'Netflix', type: 'expense', amount: 45, freq: 'monthly', day: 9, start: t, active: true, categoryId: cat('Подписки'), scope: 'personal', nextDate: addDays(t, 7) });
  store.put('recurring', { name: 'Старое', type: 'expense', amount: 99, freq: 'monthly', day: 9, start: t, active: false, categoryId: cat('Подписки'), scope: 'fixed', nextDate: addDays(t, 7) });
  store.put('loans', { name: 'Ремонт', kind: 'bill', total: 3000, monthly: 0, stops: rent.id });
  store.setShared({ debtExtra: 1500 });
  const f = flow.fixedReview();
  assert.deepEqual(f.common.map((i) => i.r.name), ['Квартира', 'Аренда машины'], 'по размеру, без личных и выключенных');
  assert.equal(f.total, Math.round((3000 + 1000 * 26 / 12) * 100) / 100);
  assert.equal(f.perYear, Math.round(f.total * 12 * 100) / 100);
  assert.equal(f.personal[0].r.name, 'Netflix');
  assert.equal(f.ending.length, 1);
  assert.equal(f.ending[0].r.name, 'Аренда машины');
  assert.match(f.ending[0].ends.why, /Ремонт/);
  assert.ok(f.ending[0].ends.month, 'месяц из плана погашения');
  assert.equal(f.after, 3000);
  assert.equal(flow.freqText({ freq: 'weekly', weekday: 3 }), 'каждую среду');
});
