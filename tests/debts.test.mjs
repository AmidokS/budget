// Проверки долгов и «Нашего пути»: план погашения по стратегиям, освобождение денег после закрытия,
// шаги пути, распределение зарплаты с долгом и бюджет месяца.
import './setup.mjs';
import test, { beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import * as store from '../js/store.js';
import * as plan from '../js/plan.js';
import * as debts from '../js/debts.js';
import * as path from '../js/path.js';
import { payoffOptions } from '../js/extras.js';
import { today, addDays, monthKey, shiftMonth } from '../js/utils.js';

store.load();
const mk = monthKey();

beforeEach(() => {
  for (const col of ['transactions', 'goals', 'loans', 'recurring']) for (const x of store.list(col)) store.remove(col, x.id);
  store.remove('shared', 'main');
});

// Как у нас: ремонт машины 3000 (пока не сделан — аренда 1000 раз в 2 недели ≈ 2167 в месяц), папе 4500, банку 5000
const rent = 1000 * 26 / 12;
const family = [
  { id: 'dad', name: 'Папе', left: 4500, min: 0, frees: 0, order: 0 },
  { id: 'bank', name: 'Банк', left: 5000, min: 0, rate: 20, frees: 0, order: 1 },
  { id: 'car', name: 'Ремонт машины', left: 3000, min: 0, frees: rent, order: 2 },
];

test('снежный ком: ремонт первым (окупается), потом маленькие; освободившаяся аренда идёт дальше', () => {
  const p = debts.simulate(family, { strategy: 'snowball', extra: 1500, start: '2027-01' });
  assert.deepEqual(p.debts.map((d) => d.id), ['car', 'dad', 'bank']);
  assert.equal(p.debts[0].closed, 2, 'ремонт: 1500 + 1500');
  assert.ok(p.debts[0].quick);
  assert.equal(p.debts[1].closed, 4, 'папе — 1500 + 2167 в месяц');
  assert.equal(p.months, 5);
  assert.equal(p.end, '2027-05');
  assert.deepEqual(p.thisMonth, [{ id: 'car', amount: 1500, min: 0, extra: 1500 }]);
  assert.equal(p.series[0], 12500);
  assert.equal(p.series.at(-1), 0);
});

test('свой порядок медленнее, если ремонт в конце; лавина ставит банк с процентами раньше папы', () => {
  const manual = debts.simulate(family, { strategy: 'manual', extra: 1500 });
  assert.deepEqual(manual.debts.map((d) => d.id), ['dad', 'bank', 'car']);
  assert.ok(manual.months > 5, `свой порядок: ${manual.months} мес.`);
  const av = debts.simulate(family, { strategy: 'avalanche', extra: 1500 });
  assert.deepEqual(av.debts.map((d) => d.id), ['car', 'bank', 'dad']);
  assert.ok(av.interest < manual.interest);
});

test('уже отданное в этом месяце уменьшает первый месяц, без денег план «застревает»', () => {
  const p = debts.simulate(family, { strategy: 'snowball', extra: 1500, paidThisMonth: 1000 });
  assert.deepEqual(p.thisMonth, [{ id: 'car', amount: 500, min: 0, extra: 500 }]);
  const none = debts.simulate(family, { extra: 0 });
  assert.equal(none.months, Infinity);
  assert.equal(none.end, null);
  // платёж меньше процентов — тоже не выбраться
  const bad = debts.simulate([{ id: 'x', left: 10000, min: 50, rate: 12 }], { extra: 0 });
  assert.equal(bad.months, Infinity);
});

test('обязательный платёж платится всем, закрытый долг отдаёт свой платёж следующему', () => {
  const p = debts.simulate([
    { id: 'a', left: 300, min: 100, order: 0 },
    { id: 'b', left: 1000, min: 100, order: 1 },
  ], { strategy: 'snowball', extra: 100 });
  // м1: a 100+100, b 100 → a 100, b 900; м2: a закрыт (100+100 → 0, остаток 100 → b), b 100+100 → 700; дальше 300 в месяц
  assert.equal(p.debts.find((d) => d.id === 'a').closed, 2);
  assert.equal(p.months, 5);
});

test('долг в приложении: аренда как то, что перестанет списываться; отдать часть и закрыть', () => {
  const r = store.put('recurring', { name: 'Аренда машины', type: 'expense', amount: 1000, freq: 'biweekly', start: today(), active: true, categoryId: store.categoryId('expense', 'Транспорт'), person: 'arthur', scope: 'fixed', nextDate: addDays(today(), 3) });
  const car = store.put('loans', { name: 'Ремонт машины', kind: 'bill', total: 3000, monthly: 0, stops: r.id, scope: 'shared', person: 'arthur', order: 0 });
  store.put('loans', { name: 'Папе', kind: 'person', total: 4500, monthly: 0, scope: 'shared', person: 'lera', order: 1 });
  assert.equal(debts.debtFrees(car), Math.round(rent * 100) / 100);
  const st = store.loanState(car);
  assert.equal(st.left, 3000);
  assert.equal(st.next, null, 'без обязательного платежа нет и даты');
  store.setShared({ debtExtra: 1500 });
  const p = debts.debtPlan();
  assert.equal(p.targets[0], car.id);
  assert.equal(p.months, 4);
  assert.equal(debts.payDebt(car, 1000, { person: 'arthur' }), false);
  assert.equal(debts.extraPaidIn(), 1000);
  assert.equal(debts.debtPlan().thisMonth[0].amount, 500, 'в этом месяце осталось 1500 − 1000');
  assert.equal(debts.payDebt(store.get('loans', car.id), 2000, { person: 'arthur' }), true, 'долг закрыт');
  assert.equal(store.get('loans', car.id).closedAt, today());
  const tx = store.list('transactions').find((t) => t.loanId === car.id);
  assert.equal(tx.scope, 'shared');
  assert.equal(store.pocketSpent('arthur', mk), 0, 'долг не из карманных');
  assert.deepEqual(debts.debtTotals(), { total: 7500, left: 4500, paid: 3000, open: 1, all: 2 });
});

test('свой порядок: стрелки переставляют долги', () => {
  const a = store.put('loans', { name: 'A', total: 100, order: 0 });
  const b = store.put('loans', { name: 'B', total: 200, order: 1 });
  debts.moveDebt(b.id, -1);
  assert.deepEqual(debts.activeDebts().map((l) => l.name), ['B', 'A']);
  assert.equal(store.get('loans', a.id).order, 1);
});

test('путь: стартовый запас → долги → подушка; быстрый долг (ремонт) — даже раньше запаса', () => {
  assert.equal(path.pathState().current, 'buffer');
  const cush = store.put('goals', { name: 'Подушка', kind: 'cushion', target: 6000, initial: 0, createdAt: Date.now() });
  store.put('loans', { name: 'Банк', kind: 'bank', total: 5000, monthly: 0, order: 0 });
  assert.equal(path.pathState().current, 'buffer');
  assert.equal(path.pathNow().action, 'goalIn');
  store.put('transactions', { type: 'goal', goalId: cush.id, amount: 1000, person: 'arthur', wallet: 'w_cash', date: today(), createdAt: Date.now() });
  let st = path.pathState();
  assert.equal(st.current, 'debts');
  assert.equal(path.pathNow(st).action, 'debtExtra', 'сначала решить, сколько в месяц на долги');
  // ремонт окупается — первым, даже если запас ещё не собран
  store.put('transactions', { type: 'goal', goalId: cush.id, amount: -1000, person: 'arthur', wallet: 'w_cash', date: today(), createdAt: Date.now() });
  store.put('loans', { name: 'Ремонт', kind: 'bill', total: 3000, monthly: 0, frees: 2167, order: 1 });
  store.setShared({ debtExtra: 1000 });
  st = path.pathState();
  assert.equal(st.current, 'debts');
  assert.equal(st.quickFirst?.name, 'Ремонт');
  const now = path.pathNow(st);
  assert.equal(now.action, 'debtPay');
  assert.match(now.text, /Ремонт/);
  // без долгов — подушка на 3 месяца
  for (const l of store.list('loans')) store.remove('loans', l.id);
  assert.equal(path.pathState().current, 'buffer');
  store.setShared({ starterBuffer: 0 });
  assert.equal(path.pathState().current, 'cushion');
});

test('зарплата на шаге «долги»: подушку не пополняем, долг по плану — строкой; распределение отдаёт долг', () => {
  for (let i = 1; i <= 3; i++) store.put('transactions', { type: 'expense', categoryId: store.categoryId('expense', 'Жильё и коммуналка'), person: 'arthur', amount: 2000, date: `${shiftMonth(mk, -i)}-05`, createdAt: Date.now() });
  store.put('goals', { name: 'Подушка', kind: 'cushion', target: 6000, initial: 1000, createdAt: Date.now() });
  const loan = store.put('loans', { name: 'Папе', kind: 'person', total: 800, monthly: 0, order: 0 });
  store.setShared({ debtExtra: 1500 });
  const p = path.salaryPlanFor('arthur', 4000);
  assert.equal(p.step, 'debts');
  assert.ok(!p.lines.some((l) => l.kind === 'goal' && l.label === 'Подушка'), 'подушку пока не пополняем');
  const line = p.lines.find((l) => l.kind === 'debt');
  assert.equal(line.amount, 800, 'не больше остатка долга');
  const closed = [];
  plan.applySalaryPlan('arthur', [line], { closed });
  assert.deepEqual(closed, [loan.id]);
  assert.ok(store.loanState(store.get('loans', loan.id)).done);
  // без суммы в месяц — 20% зарплаты на первый долг
  store.put('loans', { name: 'Банк', kind: 'bank', total: 5000, monthly: 0, order: 1 });
  store.setShared({ debtExtra: 0 });
  assert.equal(path.salaryPlanFor('arthur', 4000).lines.find((l) => l.kind === 'debt').amount, 800);
});

test('бюджет месяца: доход, обязательные, долги, общие, карманные — план и факт', () => {
  const cat = (n, t = 'expense') => store.categoryId(t, n);
  const day = (n) => `${mk}-${String(n).padStart(2, '0')}`;
  const loan = store.put('loans', { name: 'Папе', kind: 'person', total: 4500, monthly: 0, order: 0 });
  store.setShared({ debtExtra: 1000, sharedLimit: 1500, pocket: { arthur: 400, lera: 300 } });
  const put = (t) => store.put('transactions', { createdAt: Date.now(), person: 'arthur', date: day(1), ...t });
  put({ type: 'income', categoryId: cat('Зарплата', 'income'), amount: 6000, date: day(16) });
  // зарплата за 30-е прошлого месяца, пришедшая 1-го, — деньги на этот месяц
  put({ type: 'income', categoryId: cat('Зарплата', 'income'), amount: 1000 });
  put({ type: 'expense', categoryId: cat('Продукты'), amount: 200 });
  put({ type: 'expense', categoryId: cat('Кафе и рестораны'), amount: 50 });
  put({ type: 'expense', categoryId: cat('Транспорт'), scope: 'fixed', amount: 1000, recurringId: 'r1' });
  debts.payDebt(loan, 300, { date: day(1) });
  const b = path.monthBudget();
  const L = Object.fromEntries(b.lines.map((l) => [l.key, l]));
  assert.equal(b.income.fact, 7000);
  assert.deepEqual(b.income.received, [{ person: 'arthur', amount: 7000, count: 2 }]);
  assert.equal(L.fixed.fact, 1000);
  assert.equal(L.debts.fact, 300);
  assert.equal(L.debts.plan, 1000, 'по плану 1000 в месяц, из них 300 уже отдали');
  assert.equal(L.shared.fact, 200);
  assert.equal(L.shared.plan, 1500);
  assert.equal(L.pocket.fact, 50);
  assert.equal(L.pocket.plan, 700);
  assert.ok(Number.isFinite(b.unassigned));
});

test('до зарплаты: деньги минус платежи до неё и карманные — сколько в день', () => {
  store.setShared({ paydays: [{ person: 'arthur', from: 1, to: 31 }], pocket: { arthur: 0, lera: 0 } });
  store.put('transactions', { type: 'income', categoryId: store.categoryId('income', 'Зарплата'), amount: 3000, person: 'arthur', wallet: 'w_cash', date: addDays(today(), -40), createdAt: Date.now() });
  const u = path.untilPayday();
  assert.ok(u, 'есть ближайшая зарплата');
  assert.equal(u.cash, store.potBalance());
  assert.equal(u.free, Math.round((u.cash - u.bills - u.pockets) * 100) / 100);
  assert.ok(u.days >= 1);
});

test('зарплата, которую ещё не вносили: без истории сумма неизвестна, с историей — по ней', async () => {
  const { upcomingEvents } = await import('../js/extras.js');
  store.setShared({ paydays: [{ person: 'lera', day: 10, from: 10, to: 10 }] });
  const lera = () => upcomingEvents(70).filter((e) => e.kind === 'salary' && e.person === 'lera').pop();
  assert.equal(lera().amount, 0);
  assert.ok(lera().unknown, 'сумма неизвестна');
  store.put('transactions', { type: 'income', categoryId: store.categoryId('income', 'Зарплата'), amount: 5500, person: 'lera', date: `${shiftMonth(mk, -1)}-10`, createdAt: Date.now() });
  assert.equal(lera().amount, 5500);
  assert.ok(!lera().unknown);
});

test('зарплата: у кого «Учёт работы» и две зарплаты — из него, у остальных — по истории', async () => {
  const { windowAmount, nextWindow, upcomingEvents } = await import('../js/extras.js');
  const { incomeAuto, incomeByWork } = await import('../js/income.js');
  const w = { person: 'lera', day: 10, from: 10, to: 10, amount: 3750 };
  store.setShared({ paydays: [w] });
  // сумма из старых настроек больше не используется — только история
  assert.equal(windowAmount(w, '2026-12-10', '2026-12-05').source, 'none');
  store.put('transactions', { type: 'income', categoryId: store.categoryId('income', 'Зарплата'), amount: 3800, person: 'lera', date: '2026-11-12', createdAt: Date.now() });
  const h = windowAmount(w, '2026-12-10', '2026-12-05');
  assert.equal(h.source, 'history');
  assert.equal(h.amount, 3800);
  assert.ok(incomeAuto('lera'), 'Лера — по истории');
  // «Учёт работы» (выплаты по половинам месяца) к одной зарплате в месяц не применяется
  store.put('shared', { id: 'work_lera', person: 'lera', at: Date.now(), v: 2, periods: [{ from: '2026-11-16', to: '2026-11-30', second: true, amount: 6751, finished: true }] });
  assert.ok(!incomeByWork('lera'));
  assert.equal(windowAmount(w, '2026-12-10', '2026-12-05', '2026-12-10').source, 'history');
  store.setShared({ paydays: [w, { person: 'lera', day: 25, from: 25, to: 25 }] });
  assert.ok(incomeByWork('lera') && !incomeAuto('lera'));
  assert.equal(windowAmount(w, '2026-12-10', '2026-12-05', '2026-12-10').amount, 6751, 'при двух зарплатах — по «Учёту работы»');
  store.remove('shared', 'work_lera');
  store.setShared({ paydays: [w] });
  // прогноз берёт ту же сумму, что видна в настройках
  const ev = upcomingEvents(40).find((e) => e.kind === 'salary' && e.person === 'lera');
  if (ev) assert.equal(ev.amount, nextWindow(w).amount);
});

test('«общие траты как обычно»: месяц, в котором учёт только начался, не считается — берётся темп в день', () => {
  const day = (m, d) => `${shiftMonth(mk, m)}-${String(d).padStart(2, '0')}`;
  const put = (date, amount) => store.put('transactions', { type: 'expense', scope: 'shared', categoryId: store.categoryId('expense', 'Продукты'), person: 'arthur', amount, date, createdAt: Date.now() });
  put(day(-1, 25), 300);
  assert.equal(path.sharedPerMonth(), Math.round(path.sharedPerDay() * new Date(+mk.slice(0, 4), +mk.slice(5), 0).getDate() * 100) / 100, 'прошлый месяц неполный — по темпу в день');
  assert.ok(path.sharedPerMonth() > 300, 'не 300 за неделю учёта');
  put(day(-2, 1), 100);
  assert.equal(path.sharedPerMonth(), 200, 'с начала позапрошлого месяца оба месяца полные: (300 + 100) / 2');
});

test('день зарплаты: своё число, если выходной — пятница перед ним; 30-е в феврале — конец месяца', () => {
  const at = (day, y, m) => store.payWindow({ day }, y, m - 1).date;
  assert.equal(at(15, 2026, 12), '2026-12-15', 'вторник');
  assert.equal(at(10, 2026, 10), '2026-10-09', 'суббота → пятница');
  assert.equal(at(10, 2027, 1), '2027-01-08', 'воскресенье → пятница');
  assert.equal(at(30, 2027, 2), '2027-02-26', '28 февраля — воскресенье → пятница 26-го');
  assert.equal(store.payWindow({ day: 30 }, 2026, 11).to, '2027-01-01', 'ждём до двух дней после числа');
  // старое окно «с … по …» без числа — по последнему дню окна
  assert.equal(store.payWindow({ from: 1, to: 10 }, 2026, 11).date, '2026-12-10');
});

test('зарплата 30-го — деньги на следующий месяц: в бюджете этого месяца её нет, запаса на начало следующего не нужно', () => {
  store.setShared({ paydays: [{ person: 'arthur', day: 15 }, { person: 'arthur', day: 30 }, { person: 'lera', day: 10 }], sharedLimit: 3100 });
  // у Артура «Учёт работы»: его зарплаты — отдельными строками бюджета
  store.put('shared', { id: 'work_arthur', person: 'arthur', at: Date.now(), v: 2, periods: [{ from: `${shiftMonth(mk, -1)}-01`, to: `${shiftMonth(mk, -1)}-15`, amount: 2600, finished: true }, { from: `${shiftMonth(mk, -1)}-16`, to: `${shiftMonth(mk, -1)}-28`, second: true, amount: 6700, finished: true }] });
  assert.deepEqual(path.firstPayday('2027-01'), { date: '2027-01-08', person: 'lera' });
  const b = path.monthBudget();
  assert.ok(!b.lines.some((l) => l.key === 'next'), 'зарплата 30-го сама кормит начало следующего месяца');
  assert.equal(b.income.carried, null, 'начало месяца — на зарплату за 30-е прошлого');
  assert.ok(b.income.salaries.every((e) => e.forMonth === mk), 'в доходе только зарплаты на этот месяц');
  assert.ok(b.income.forNext.some((x) => x.person === 'arthur'), 'зарплата 30-го показана как деньги на следующий месяц');
  assert.equal(b.income.plan, Math.round((b.income.fact + b.income.ahead) * 100) / 100);
  store.remove('shared', 'work_arthur');
});

test('без зарплаты в конце месяца: начало месяца — на прошлый, начало следующего — откладываем до первой зарплаты', () => {
  store.setShared({ paydays: [{ person: 'lera', day: 10 }], sharedLimit: 3100 });
  const b = path.monthBudget();
  const next = b.lines.find((l) => l.key === 'next');
  const fpNext = path.firstPayday(shiftMonth(mk, 1));
  const days = Math.round((new Date(fpNext.date) - new Date(`${shiftMonth(mk, 1)}-01`)) / 864e5);
  assert.ok(next, 'есть строка «Начало следующего месяца»');
  assert.equal(b.income.reserve.days, days);
  const daily = 3100 / new Date(+mk.slice(0, 4), +mk.slice(5), 0).getDate();
  assert.equal(next.plan, Math.round((b.income.reserve.bills + daily * days) * 100) / 100);
  assert.ok(b.income.carried, 'первая зарплата не 1-го числа');
  assert.equal(b.income.plan, Math.round((b.income.fact + b.income.ahead + b.income.carried.amount) * 100) / 100);
});

test('на какой месяц деньги: зарплата за 30-е (и пришедшая 1-го) — на следующий, остальные — на свой', () => {
  store.setShared({ paydays: [{ person: 'arthur', day: 15 }, { person: 'arthur', day: 30 }, { person: 'lera', day: 10 }] });
  const im = (person, date, c = 'Зарплата') => store.incomeMonth({ type: 'income', person, date, categoryId: store.categoryId('income', c) });
  assert.equal(im('arthur', '2026-12-30'), '2027-01');
  assert.equal(im('arthur', '2026-12-01'), '2026-12', 'за 30 ноября, пришла 1 декабря');
  assert.equal(im('arthur', '2027-01-29'), '2027-02', '30 января — суббота, пришла в пятницу');
  assert.equal(im('arthur', '2026-12-15'), '2026-12');
  assert.equal(im('lera', '2027-01-08'), '2027-01');
  assert.equal(im('lera', '2026-12-30', 'Подработка'), '2026-12', 'не зарплата — по дате');
});

test('доходы по истории: несколько источников, сколько обычно в месяц и сколько закладывать в бюджет', async () => {
  const income = await import('../js/income.js');
  store.setShared({ paydays: [{ person: 'arthur', day: 15 }, { person: 'lera', day: 10 }] });
  const put = (m, d, amount, c, extra = {}) => store.put('transactions', { type: 'income', person: 'lera', amount, categoryId: store.categoryId('income', c), date: `${shiftMonth(mk, m)}-${String(d).padStart(2, '0')}`, createdAt: Date.now(), ...extra });
  // учёт с 1-го числа три месяца назад: три полных месяца
  store.put('transactions', { type: 'expense', person: 'arthur', amount: 10, categoryId: store.categoryId('expense', 'Продукты'), date: `${shiftMonth(mk, -3)}-01`, createdAt: Date.now() });
  [[-3, 200], [-2, 2500], [-1, 1600]].forEach(([m, side]) => { put(m, 10, 3000, 'Зарплата'); put(m, 20, side, 'Подработка', { note: 'Заказ' }); });
  put(0, 1, 1000, 'Подработка');
  const h = income.incomeStats('lera');
  assert.equal(h.n, 3);
  assert.deepEqual(h.months.map((m) => m.total), [3200, 5500, 4600]);
  assert.equal(h.avg, 4433.33);
  assert.equal(h.plan, 4400, 'не больше среднего, округлено вниз до 50');
  assert.deepEqual(h.sources.map((x) => [x.name, x.perMonth]), [['Зарплата', 3000], ['Подработка', 1433.33]]);
  assert.deepEqual(h.sources[1].notes, ['Заказ']);
  assert.equal(h.got, 1000);
  assert.equal(h.left, 3400);
  // в бюджете: доход Леры — по истории, а не по окну зарплаты
  const b = path.monthBudget();
  assert.equal(b.income.byHistory.find((x) => x.person === 'lera').left, 3400);
  assert.ok(!b.income.salaries.some((e) => e.person === 'lera'));
  assert.equal(b.income.received.find((r) => r.person === 'lera').amount, 1000);
});

test('зарплата за 30-е, пришедшая 1-го, — за прошлый месяц; пришедшая в пятницу раньше числа — за этот', () => {
  store.setShared({ paydays: [{ person: 'arthur', day: 15 }, { person: 'arthur', day: 30 }, { person: 'lera', day: 10 }] });
  const sm = (person, date) => store.salaryMonth({ person, date });
  assert.equal(sm('arthur', '2026-12-01'), '2026-11');
  assert.equal(sm('arthur', '2027-01-01'), '2026-12');
  assert.equal(sm('arthur', '2026-12-14'), '2026-12');
  assert.equal(sm('lera', '2027-01-08'), '2027-01');
  assert.equal(sm('lera', '2026-12-20'), '2026-12', 'не в окне — по своей дате');
});

test('отдавать со следующего месяца: в этом месяце деньги идут на другие долги, потом — по очереди', () => {
  const list = [
    { id: 'dad', name: 'Папе', left: 4000, min: 0, frees: 0, order: 0, wait: 1 },
    { id: 'bank', name: 'Банк', left: 5000, min: 0, frees: 0, order: 1 },
  ];
  const p = debts.simulate(list, { strategy: 'snowball', extra: 1000, start: '2027-01' });
  assert.deepEqual(p.thisMonth, [{ id: 'bank', amount: 1000, min: 0, extra: 1000 }], 'папе в первом месяце не отдаём');
  assert.equal(p.debts.find((d) => d.id === 'dad').closed, 5, 'папе — со 2-го месяца по 1000');
  assert.equal(p.months, 9);
  // все долги — позже: месяц без платежей — не «застряли»
  const later = debts.simulate([{ id: 'dad', left: 2000, min: 0, frees: 0, wait: 2 }], { extra: 1000, start: '2027-01' });
  assert.equal(later.thisMonth.length, 0);
  assert.equal(later.end, '2027-04');
});

test('долг в приложении с датой начала: план, «Наш путь», распределение зарплаты и дата первого платежа', () => {
  const next = shiftMonth(mk, 1);
  store.setShared({ debtExtra: 1000, starterBuffer: 0 });
  const dad = store.put('loans', { name: 'Папе', kind: 'person', total: 4000, monthly: 0, scope: 'shared', person: 'lera', order: 0, payFrom: next });
  assert.equal(debts.payFromOf(dad), next);
  assert.equal(debts.debtPlan().thisMonth.length, 0, 'в этом месяце не отдаём');
  assert.equal(path.debtDue().length, 0);
  assert.match(path.pathNow().text, /пока платить нечего/);
  assert.equal(path.monthBudget().lines.find((l) => l.key === 'debts')?.plan || 0, 0, 'в бюджете месяца на долг 0');
  // банк с платежом — тоже со следующего месяца: первый платёж там, последний через 3 месяца
  const bank = store.put('loans', { name: 'Банк', kind: 'bank', total: 1200, monthly: 300, day: 5, payFrom: next, scope: 'shared', person: 'arthur', order: 1 });
  const st = store.loanState(bank);
  assert.equal(st.next.slice(0, 7), next);
  assert.equal(st.endMonth, shiftMonth(mk, 4));
  // месяц начала уже наступил (или прошёл) — отдаём как обычно
  store.put('loans', { ...dad, payFrom: mk });
  assert.equal(debts.payFromOf(store.get('loans', dad.id)), '');
  assert.ok(debts.debtPlan().thisMonth.some((x) => x.id === dad.id));
});

test('сегодня на общее: свободные до зарплаты деньги поровну на дни; сегодняшние траты уменьшают остаток дня, а не лимит', () => {
  store.setShared({ paydays: [{ person: 'arthur', day: 15 }], pocket: { arthur: 0, lera: 0 } });
  const cat = store.categoryId('expense', 'Продукты');
  store.put('transactions', { type: 'income', categoryId: store.categoryId('income', 'Подработка'), amount: 3000, person: 'arthur', wallet: 'w_cash', date: addDays(today(), -40), createdAt: Date.now() });
  const a0 = path.todayAllowance();
  assert.ok(a0 && a0.limit > 0);
  store.put('transactions', { type: 'expense', scope: 'shared', categoryId: cat, amount: 20, person: 'arthur', wallet: 'w_cash', date: today(), createdAt: Date.now() });
  const a1 = path.todayAllowance();
  assert.equal(a1.limit, a0.limit, 'лимит дня тот же');
  assert.equal(a1.spent, 20);
  assert.equal(a1.left, Math.round((a0.limit - 20) * 100) / 100);
});

test('закрытие месяца: было на месяц, куда ушло, остаток; сколько можно направить без ущерба', () => {
  store.setShared({ paydays: [{ person: 'arthur', day: 15 }], pocket: { arthur: 0, lera: 0 } });
  const prev = shiftMonth(mk, -1);
  const put = (t) => store.put('transactions', { createdAt: Date.now(), person: 'arthur', wallet: 'w_cash', date: `${prev}-16`, ...t });
  put({ type: 'income', categoryId: store.categoryId('income', 'Зарплата'), amount: 5000 });
  put({ type: 'expense', scope: 'shared', categoryId: store.categoryId('expense', 'Продукты'), amount: 1200 });
  put({ type: 'expense', scope: 'fixed', categoryId: store.categoryId('expense', 'Транспорт'), amount: 1000, recurringId: 'r1' });
  const c = path.monthClose(prev);
  assert.equal(c.income, 5000);
  assert.equal(c.spent.shared, 1200);
  assert.equal(c.spent.fixed, 1000);
  assert.equal(c.left, 2800);
  assert.ok(c.move <= c.left && c.move <= c.safe);
  assert.equal(c.closed, null);
  store.put('shared', { id: 'close_' + prev, at: Date.now(), to: 'keep', amount: 0 });
  assert.ok(path.monthClose(prev).closed);
});

test('что если: больше на долги — раньше без долгов и меньше свободно в месяц', () => {
  store.setShared({ debtExtra: 500, sharedLimit: 1000, pocket: { arthur: 300, lera: 300 } });
  store.put('loans', { name: 'Папе', kind: 'person', total: 3000, monthly: 0, order: 0 });
  const base = path.whatIfBase();
  assert.equal(base.extra, 500);
  assert.equal(base.shared, 1000);
  const now = path.whatIf({ extra: 500, shared: 1000, pockets: base.pockets });
  const more = path.whatIf({ extra: 1000, shared: 1000, pockets: base.pockets });
  assert.equal(now.debtMonths, 6);
  assert.equal(more.debtMonths, 3);
  assert.equal(Math.round((now.free - more.free) * 100) / 100, 500);
});

test('зарплата с 25-го — на следующий месяц, до 24-го — на свой, в любом месяце', () => {
  assert.equal(store.fundsMonth('2027-06-24'), '2027-06'); // в июне 30 дней — всё равно на июнь
  assert.equal(store.fundsMonth('2027-01-24'), '2027-01');
  assert.equal(store.fundsMonth('2027-06-25'), '2027-07');
  assert.equal(store.fundsMonth('2027-02-28'), '2027-03'); // 30-е в феврале
  assert.equal(store.fundsMonth('2027-12-30'), '2028-01');
  assert.equal(store.fundsMonth('2027-03-15'), '2027-03');
});

test('закрытие месяца: месяц, в котором учёт только начался, не предлагаем закрывать', () => {
  const prev = shiftMonth(mk, -1);
  const put = (t) => store.put('transactions', { createdAt: Date.now(), person: 'arthur', wallet: 'w_cash', ...t });
  put({ type: 'income', categoryId: store.categoryId('income', 'Зарплата'), amount: 5000, date: `${prev}-16` });
  assert.equal(path.monthClose(prev).partial, true, 'учёт начался 16-го — траты до него не записаны');
  put({ type: 'expense', scope: 'shared', categoryId: store.categoryId('expense', 'Продукты'), amount: 10, date: `${prev}-01` });
  assert.equal(path.monthClose(prev).partial, false);
});

test('до зарплаты: платёж по кредиту без автоплатежа и платежи в сам день зарплаты тоже вычитаются', () => {
  store.setShared({ paydays: [{ person: 'arthur', from: 1, to: 31, amount: 5000 }], pocket: { arthur: 0, lera: 0 } });
  const l = store.put('loans', { name: 'Авто', total: 30000, monthly: 900, day: Number(today().slice(8, 10)), scope: 'shared', person: 'arthur', order: 0 });
  const u = path.untilPayday();
  assert.ok(u);
  const bill = u.billsList.find((e) => e.loanId === l.id);
  assert.ok(bill, 'платёж по кредиту в списке');
  assert.equal(bill.amount, -900);
  assert.ok(bill.date <= u.next.date);
  assert.ok(u.bills >= 900);
});

test('кредит со ставкой: проценты уменьшают то, что гасит платёж, — долг не закрывается раньше времени', () => {
  // остаток 1000 под 12% (1% в месяц), платёж 10-го: 10 января начислится 10, значит закрывает 1010, а не 1000
  const base = { name: 'Банк', kind: 'bank', monthly: 1010, day: 10, rate: 12, total: 1000, paidBefore: 0, base: 1000, baseAt: '2026-01-01', baseTs: 1, order: 0 };
  const a = store.put('loans', { ...base });
  store.put('transactions', { type: 'expense', amount: 1000, loanId: a.id, date: '2026-01-10', createdAt: 2 });
  const st = store.loanState(a);
  assert.ok(st.left >= 10, `осталось ${st.left}`);
  assert.equal(st.done, false);
  const b = store.put('loans', { ...base, name: 'Банк 2' });
  store.put('transactions', { type: 'expense', amount: 1010, loanId: b.id, date: '2026-01-10', createdAt: 2 });
  assert.equal(store.loanState(b).left, 0);
  assert.ok(store.loanState(b).done);
  // платежи, внесённые до того, как ввели остаток, в нём уже учтены
  const c = store.put('loans', { ...base, name: 'Банк 3', baseTs: 5 });
  store.put('transactions', { type: 'expense', amount: 500, loanId: c.id, date: '2026-01-05', createdAt: 3 });
  assert.ok(store.loanState(c).left >= 1000);
});

test('кредит: последний платёж — через (платежей − 1) месяцев после ближайшего', () => {
  // платёж сегодня ещё не внесён: 3 платежа — этот месяц и два следующих
  const l = store.put('loans', { name: 'Рассрочка', total: 300, monthly: 100, day: Number(today().slice(8)), order: 0 });
  const st = store.loanState(l);
  assert.equal(st.next, today());
  assert.equal(st.payments, 3);
  assert.equal(st.endMonth, shiftMonth(mk, 2));
});

test('автоплатёж по кредиту: последний — не больше остатка, после закрытия не списывается', () => {
  const l = store.put('loans', { name: 'Телефон', total: 250, monthly: 100, day: 1, order: 0 });
  store.put('recurring', { id: 'rl_' + l.id, name: 'Телефон', type: 'expense', amount: 100, freq: 'monthly', day: 1, loanId: l.id, active: true, nextDate: `${shiftMonth(mk, -3)}-01` });
  store.runRecurring();
  const pays = store.list('transactions').filter((t) => t.loanId === l.id).map((t) => t.amount).sort((a, b) => b - a);
  assert.deepEqual(pays, [100, 100, 50]);
  assert.ok(store.loanState(l).done);
});

test('«Если доплачивать»: платёж меньше процентов — срока нет (а не «NaN»), иначе месяц последнего платежа', () => {
  const bad = store.put('loans', { name: 'Дорогой', total: 100000, monthly: 50, rate: 20, day: 1, order: 0 });
  for (const o of payoffOptions(bad)) { assert.equal(o.end, null); assert.equal(o.months, Infinity); }
  const ok = store.put('loans', { name: 'Рассрочка', total: 300, monthly: 100, day: Number(today().slice(8)), order: 1 });
  assert.equal(payoffOptions(ok)[0].end.slice(0, 7), store.loanState(ok).endMonth);
});
