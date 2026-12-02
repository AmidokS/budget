// Проверки планирования: 50/30/20, подушка, конверты, распределение зарплаты, доли, «можно ли купить?»,
// капитал, а также кэш расчётов, откат к резервной копии и чистка старых «надгробий».
import './setup.mjs';
import test, { beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import * as store from '../js/store.js';
import * as plan from '../js/plan.js';
import { today, addDays, monthKey, shiftMonth } from '../js/utils.js';

store.load();
const mk = monthKey();
const d = (day) => `${mk}-${String(day).padStart(2, '0')}`;
const tx = (t) => store.put('transactions', { createdAt: Date.now(), ...t });
const cat = (name, type = 'expense') => store.categoryId(type, name);

beforeEach(() => {
  for (const col of ['transactions', 'goals', 'loans', 'recurring']) for (const x of store.list(col)) store.remove(col, x.id);
  store.remove('shared', 'main');
});

test('50/30/20: необходимое, желания и что осталось — в долях от дохода', () => {
  tx({ type: 'income', categoryId: cat('Зарплата', 'income'), person: 'arthur', amount: 5000, date: d(1) });
  tx({ type: 'expense', categoryId: cat('Продукты'), person: 'arthur', amount: 1000, date: d(1) });
  tx({ type: 'expense', categoryId: cat('Кафе и рестораны'), person: 'arthur', amount: 500, date: d(1) });
  tx({ type: 'expense', categoryId: cat('Кафе и рестораны'), scope: 'fixed', person: 'arthur', amount: 300, date: d(1) });
  const s = plan.moneySplit(mk);
  assert.equal(s.needs, 1300);
  assert.equal(s.wants, 500);
  assert.equal(s.savings, 3200);
  assert.deepEqual(s.pct, { needs: 26, wants: 10, savings: 64 });
  // можно сказать, что категория — желание, и расчёт сразу поменяется (кэш сбрасывается)
  store.put('categories', { ...store.get('categories', cat('Продукты')), kind: 'want' });
  assert.equal(plan.moneySplit(mk).wants, 1500);
  store.put('categories', { ...store.get('categories', cat('Продукты')), kind: undefined });
});

test('подушка: на сколько месяцев обязательных трат хватит', () => {
  for (let i = 1; i <= 3; i++) tx({ type: 'expense', categoryId: cat('Жильё и коммуналка'), person: 'arthur', amount: 2000, date: `${shiftMonth(mk, -i)}-05` });
  store.put('goals', { id: 'cush', name: 'Подушка', kind: 'cushion', target: 12000, initial: 5000, createdAt: Date.now() });
  const c = plan.cushionState();
  assert.equal(c.essentials, 2000);
  assert.equal(c.months, 2.5);
  assert.equal(c.level, 'low');
  assert.equal(c.target3, 6000);
});

test('конверт на редкую трату: сколько откладывать в месяц и сколько ещё в этом', () => {
  const due = `${shiftMonth(mk, 3)}-15`;
  const g = store.put('goals', { name: 'Страховка авто', kind: 'sinking', target: 1800, initial: 300, due, repeat: 'yearly', createdAt: Date.now() });
  let p = plan.goalPlan(g);
  assert.equal(p.perMonth, 500);
  assert.equal(p.needNow, 500);
  tx({ type: 'goal', goalId: g.id, amount: 500, person: 'arthur', wallet: 'w_arthur', date: today() });
  p = plan.goalPlan(g);
  assert.equal(p.needNow, 0, 'в этом месяце уже отложили');
  assert.equal(p.left, 1000);
});

test('оплата из конверта: деньги конверта становятся тратой, ежегодный конверт переезжает на год', () => {
  const due = `${mk}-20`;
  const g = store.put('goals', { name: 'Техосмотр', kind: 'sinking', target: 200, initial: 0, due, repeat: 'yearly', categoryId: cat('Транспорт'), createdAt: Date.now() });
  tx({ type: 'income', person: 'arthur', wallet: 'w_arthur', amount: 1000, date: d(1) });
  tx({ type: 'goal', goalId: g.id, amount: 200, person: 'arthur', wallet: 'w_arthur', date: d(1) });
  assert.equal(store.walletBalance('w_arthur'), 800);
  plan.spendFromEnvelope(store.get('goals', g.id), 230, { date: today(), person: 'arthur' });
  assert.equal(store.goalSaved(store.get('goals', g.id)), 0);
  assert.equal(store.walletBalance('w_arthur'), 770, 'из кошелька ушли только недостающие 30');
  assert.equal(store.get('goals', g.id).due, `${Number(mk.slice(0, 4)) + 1}${due.slice(4)}`);
});

test('распределение зарплаты: карманные до лимита, подушка, конверты; повторно конверт не просит', () => {
  store.setShared({ pocket: { arthur: 600, lera: 600 }, cushionPct: 10 });
  store.put('goals', { id: 'cush', name: 'Подушка', kind: 'cushion', target: 10000, initial: 0, createdAt: Date.now() });
  const env = store.put('goals', { name: 'Подарки на НГ', kind: 'sinking', target: 1200, initial: 0, due: `${shiftMonth(mk, 2)}-25`, createdAt: Date.now() });
  const salary = tx({ type: 'income', categoryId: cat('Зарплата', 'income'), person: 'arthur', wallet: 'w_arthur', amount: 5000, date: today() });
  const p = plan.salaryPlan('arthur', 5000);
  const byKey = Object.fromEntries(p.lines.map((l) => [l.key, l.amount]));
  assert.equal(byKey.pocket, 600);
  assert.equal(byKey['g:cush'], 500);
  assert.equal(byKey['g:' + env.id], 600);
  assert.equal(p.free, 3300);
  assert.equal(plan.unplannedSalary('arthur')?.id, salary.id);
  plan.applySalaryPlan('arthur', p.lines, { salaryTx: salary });
  assert.equal(store.pocketState('arthur', mk).balance, 600);
  assert.equal(store.goalSaved(store.get('goals', 'cush')), 500);
  assert.equal(plan.unplannedSalary('arthur'), null);
  const again = plan.salaryPlan('arthur', 5000);
  assert.ok(!again.lines.some((l) => l.key === 'g:' + env.id), 'конверт на этот месяц уже пополнен');
  assert.equal(again.lines.find((l) => l.key === 'pocket').amount, 0);
});

test('общие траты: доли поровну или по доходу', () => {
  tx({ type: 'income', person: 'arthur', amount: 6000, date: d(1) });
  tx({ type: 'income', person: 'lera', amount: 4000, date: d(1) });
  tx({ type: 'expense', categoryId: cat('Продукты'), person: 'arthur', wallet: 'w_arthur', amount: 700, date: d(2) });
  tx({ type: 'expense', categoryId: cat('Продукты'), person: 'lera', wallet: 'w_lera', amount: 300, date: d(2) });
  let f = plan.fairShares(mk);
  assert.equal(f.mode, 'equal');
  assert.deepEqual(f.people.map((p) => p.diff), [200, -200]);
  store.setShared({ potMode: 'income' });
  f = plan.fairShares(mk);
  assert.equal(f.mode, 'income');
  assert.deepEqual(f.people.map((p) => p.fair), [600, 400]);
  assert.deepEqual(f.people.map((p) => p.diff), [100, -100]);
});

test('цена в часах работы', () => {
  store.setShared({ hourly: { arthur: 50 } });
  assert.equal(plan.workTime(350, 'arthur').text, '7 ч');
  assert.equal(plan.workTime(20, 'arthur').text, '24 мин');
  assert.equal(plan.workTime(4000, 'arthur').text, '10 рабочих дней');
  assert.equal(plan.workTime(100, 'lera'), null, 'без доходов и без ставки — не считаем');
});

test('можно ли купить из карманных: спокойно, впритык, не хватает', () => {
  store.setShared({ pocket: { arthur: 600, lera: 600 } });
  tx({ type: 'transfer', pocket: true, from: store.POT, to: 'w_arthur', person: 'arthur', amount: 600, date: today() });
  tx({ type: 'expense', categoryId: cat('Кафе и рестораны'), person: 'arthur', amount: 100, date: today() });
  assert.equal(plan.canBuy({ amount: 300, scope: 'personal', person: 'arthur' }).verdict, 'ok');
  assert.equal(plan.canBuy({ amount: 450, scope: 'personal', person: 'arthur' }).verdict, 'tight');
  const no = plan.canBuy({ amount: 520, scope: 'personal', person: 'arthur' });
  assert.equal(no.verdict, 'no');
  assert.equal(no.after, -20);
  assert.equal(plan.canBuy({ amount: 320, scope: 'personal', person: 'arthur' }).coolOff, true, 'от 300 zł — правило 48 часов');
});

test('капитал: деньги + отложенное − долг, по месяцам', () => {
  tx({ type: 'income', person: 'arthur', wallet: 'w_arthur', amount: 3000, date: `${shiftMonth(mk, -1)}-10` });
  tx({ type: 'expense', categoryId: cat('Продукты'), person: 'arthur', wallet: 'w_arthur', amount: 500, date: d(1) });
  const g = store.put('goals', { name: 'Отпуск', target: 5000, initial: 0, createdAt: Date.now() });
  tx({ type: 'goal', goalId: g.id, amount: 1000, person: 'arthur', wallet: 'w_arthur', date: d(1) });
  store.put('loans', { id: 'L', name: 'Телефон', total: 1200, paidBefore: 0, monthly: 100, day: 10 });
  tx({ type: 'expense', categoryId: cat('Кредиты'), loanId: 'L', person: 'arthur', wallet: 'w_arthur', amount: 100, date: d(1) });
  const s = plan.netWorthSeries(3);
  const last = s[s.length - 1];
  assert.equal(last.assets, 2400);
  assert.equal(last.debt, 1100);
  assert.equal(last.value, 1300);
  assert.equal(s[s.length - 2].value, 3000 - 1200, 'в прошлом месяце долг был целиком');
});

test('неделя: понедельник и итоги', () => {
  assert.equal(plan.weekStart('2026-12-06'), '2026-11-30');
  assert.equal(plan.weekStart('2026-11-30'), '2026-11-30');
  const ws = plan.weekStart();
  tx({ type: 'expense', categoryId: cat('Продукты'), person: 'arthur', amount: 80, date: ws });
  tx({ type: 'expense', categoryId: cat('Продукты'), person: 'arthur', amount: 50, date: addDays(ws, -7) }); // понедельник прошлой недели
  tx({ type: 'expense', categoryId: cat('Продукты'), person: 'arthur', amount: 30, date: addDays(ws, -1) }); // воскресенье прошлой недели
  const w = plan.weekSummary(ws);
  assert.equal(w.expense, 80);
  // неделя ещё идёт — сравнение с теми же днями прошлой недели (её воскресенье не считается)
  assert.equal(w.prevExpense, w.partial ? 50 : 80);
  assert.equal(plan.weekSummary(addDays(ws, -7)).partial, false);
  store.put('shared', { id: 'week_' + addDays(ws, -7), kind: 'week', doneAt: Date.now() });
  assert.equal(plan.weekStreak(ws), 1);
  store.remove('shared', 'week_' + addDays(ws, -7));
});

test('кэш расчётов сбрасывается при любом изменении', () => {
  const a = tx({ type: 'expense', categoryId: cat('Кафе и рестораны'), person: 'lera', amount: 40, date: today() });
  assert.equal(store.pocketSpent('lera', mk), 40);
  store.put('transactions', { ...a, amount: 55 });
  assert.equal(store.pocketSpent('lera', mk), 55);
  store.remove('transactions', a.id);
  assert.equal(store.pocketSpent('lera', mk), 0);
  store.applyRemote({ transactions: { remote1: { id: 'remote1', type: 'expense', categoryId: cat('Кафе и рестораны'), person: 'lera', amount: 7, date: today(), updatedAt: store.now() } } });
  assert.equal(store.pocketSpent('lera', mk), 7, 'данные со второго телефона тоже сбрасывают кэш');
});

test('откат к резервной копии: изменённое возвращается, лишнее удаляется, всё уходит на сервер', () => {
  const keep = tx({ type: 'expense', categoryId: cat('Продукты'), person: 'arthur', amount: 10, date: today() });
  const gone = tx({ type: 'expense', categoryId: cat('Продукты'), person: 'arthur', amount: 20, date: today() });
  const snap = store.snapshotData();
  store.put('transactions', { ...keep, amount: 999 });
  store.remove('transactions', gone.id);
  const extra = tx({ type: 'expense', categoryId: cat('Продукты'), person: 'arthur', amount: 30, date: today() });
  store.markClean(store.getDirty());
  const n = store.restoreSnapshot(snap);
  assert.equal(n, 3);
  assert.equal(store.get('transactions', keep.id).amount, 10);
  assert.ok(store.get('transactions', gone.id));
  assert.equal(store.get('transactions', extra.id), null);
  assert.equal(store.dirtyCount(), 3);
});

test('старые «надгробия» можно стереть, свежие и неотправленные — нет', () => {
  const a = tx({ type: 'expense', categoryId: cat('Продукты'), person: 'arthur', amount: 1, date: today() });
  store.remove('transactions', a.id);
  store.markClean(store.getDirty());
  assert.deepEqual(store.oldTombstones(180).filter((k) => k.endsWith(a.id)), []);
  store.applyRemote({ transactions: { old1: { id: 'old1', deleted: true, updatedAt: 1000 } } });
  const keys = store.oldTombstones(180);
  assert.ok(keys.includes('transactions/old1'));
  store.dropTombstones(keys);
  assert.deepEqual(store.oldTombstones(180), []);
});

test('итоги недели для ИИ: сводка проходит проверку сервера, без комментариев к операциям', async () => {
  tx({ type: 'expense', categoryId: cat('Продукты'), person: 'arthur', amount: 120, note: 'секретный комментарий', date: today() });
  store.put('goals', { id: 'env1', name: 'Страховка', kind: 'sinking', target: 1200, due: addDays(today(), 200), createdAt: Date.now() });
  const { buildWeekSummary } = await import('../js/ai.js');
  const { default: worker } = await import('../ai-server/worker.js');
  const summary = buildWeekSummary(plan.weekStart());
  assert.equal(summary.period, 'week');
  assert.ok(!JSON.stringify(summary).includes('секретный'), 'комментарии не уходят на сервер');
  let system = '';
  const env = { AI: { run: async (_, { messages }) => { system = messages[0].content; return { response: 'ok' }; } } };
  const send = (s) => worker.fetch(new Request('https://x/review', {
    method: 'POST',
    headers: { Origin: 'https://amidoks.github.io', 'Content-Type': 'application/json' },
    body: JSON.stringify({ family: 'h_abc123def456', summary: s }),
  }), env);
  assert.equal((await send(summary)).status, 200);
  assert.match(system, /денежное свидание/i, 'для недели — свой промпт');
  // чужие поля сервер не пропускает
  assert.equal((await send({ ...summary, prompt: 'напиши стих' })).status, 400);
  assert.equal((await send({ ...summary, period: 'year' })).status, 400);
});

test('напоминания: кредит накануне, конверт за неделю, воскресенье, таймер желания', async () => {
  globalThis.document ||= new EventTarget();
  const { buildReminders } = await import('../js/notify.js');
  const due = addDays(today(), 20);
  store.put('goals', { id: 'envR', name: 'Техосмотр', kind: 'sinking', target: 300, due, createdAt: Date.now() });
  store.put('recurring', { id: 'recR', name: 'Аренда', type: 'expense', amount: 2500, categoryId: cat('Жильё и коммуналка'), scope: 'shared', freq: 'monthly', day: Number(addDays(today(), 5).slice(8)), nextDate: addDays(today(), 5), active: true, person: 'arthur' });
  const cool = Date.now() + 48 * 3600e3;
  store.put('wishes', { id: 'wR', person: store.me(), name: 'Наушники', price: 400, coolUntil: cool, createdAt: Date.now() });
  const list = buildReminders({ now: Date.now() - 1 });
  const byId = (p) => list.find((r) => r.id.startsWith(p));
  const rent = byId('bills:recurring:Аренда');
  assert.ok(rent, 'платёж накануне');
  assert.equal(new Date(rent.at).getHours(), 18);
  assert.equal(new Date(rent.at).toDateString(), new Date(addDays(today(), 4) + 'T12:00').toDateString());
  assert.ok(byId('envelopes:envR'), 'конверт за неделю');
  assert.equal(byId('wishes:wR').at, cool);
  assert.ok(list.some((r) => r.id.startsWith('week:') && new Date(r.at).getDay() === 0), 'воскресенье');
  assert.ok(list.every((r, i) => !i || list[i - 1].at <= r.at), 'по времени');
  // выключенный вид напоминаний не ставится
  assert.ok(!buildReminders({ types: { week: false } }).some((r) => r.id.startsWith('week:')));
  store.remove('wishes', 'wR');
});

test('импорт: много операций записываются разом и не дублируются при повторе', () => {
  const rows = Array.from({ length: 300 }, (_, i) => ({ id: 'imp_t' + i, type: 'expense', amount: 10 + i, categoryId: cat('Продукты'), person: 'arthur', date: d(1), note: 'Lidl' }));
  store.putMany('transactions', rows);
  store.putMany('transactions', rows);
  assert.equal(store.list('transactions').filter((t) => t.id.startsWith('imp_t')).length, 300);
  assert.equal(plan.moneySplit(mk).needs, rows.reduce((s, r) => s + r.amount, 0), 'кэш расчётов сброшен');
});

test('зарплата: пришла на пару дней раньше окна — окно считается закрытым, но не раньше конца прошлого окна', () => {
  store.setShared({ paydays: [{ person: 'arthur', from: 11, to: 15 }, { person: 'arthur', from: 27, to: 31 }] });
  const sal = cat('Зарплата', 'income');
  tx({ type: 'income', categoryId: sal, person: 'arthur', amount: 5000, date: '2027-03-08' });
  assert.equal(store.windowReceived('arthur', '2027-03-11', '2027-03-15'), true); // пришла 8-го, окно 11–15
  assert.equal(store.windowReceived('arthur', '2027-03-27', '2027-03-31'), false); // следующее окно её не «съедает»
  // зарплата 28 февраля относится к февральскому окну 27–28
  tx({ type: 'income', categoryId: sal, person: 'arthur', amount: 5000, date: '2027-02-28' });
  assert.equal(store.windowReceived('arthur', '2027-02-27', '2027-02-28'), true);
  // на другое имя или в другую категорию — не считается
  tx({ type: 'income', categoryId: sal, person: 'lera', amount: 4000, date: '2027-04-12' });
  tx({ type: 'income', categoryId: cat('Другой доход', 'income'), person: 'arthur', amount: 4000, date: '2027-04-13' });
  assert.equal(store.windowReceived('arthur', '2027-04-11', '2027-04-15'), false);
});

test('зарплата: окно сразу после прошлого — смотрим назад только до его конца', () => {
  store.setShared({ paydays: [{ person: 'lera', from: 1, to: 3 }, { person: 'lera', from: 6, to: 8 }] });
  tx({ type: 'income', categoryId: cat('Зарплата', 'income'), person: 'lera', amount: 3000, date: '2027-05-02' });
  assert.equal(store.windowReceived('lera', '2027-05-01', '2027-05-03'), true);
  assert.equal(store.windowReceived('lera', '2027-05-06', '2027-05-08'), false); // 2-е — это первое окно, не второе
});

test('итоги года: доход по каждому, любимое место с суммой, дни без трат с первой записи', async () => {
  const { yearStats } = await import('../js/extras.js');
  tx({ type: 'income', categoryId: cat('Зарплата', 'income'), person: 'arthur', amount: 1000, date: '2025-03-01' });
  tx({ type: 'income', categoryId: cat('Зарплата', 'income'), person: 'lera', amount: 700, date: '2025-04-01' });
  for (const [d, a] of [['2025-03-01', 50], ['2025-03-02', 30], ['2025-03-05', 20]]) tx({ type: 'expense', categoryId: cat('Продукты'), person: 'arthur', amount: a, date: d, note: 'Lidl' });
  tx({ type: 'expense', categoryId: cat('Кафе и рестораны'), person: 'lera', amount: 15, date: '2025-03-05', note: 'Żabka' });
  const s = yearStats('2025');
  assert.equal(s.isCurrent, false);
  assert.deepEqual(s.incomeByPerson.map((x) => x.income), [1000, 700]);
  assert.deepEqual(s.topPlaces[0], ['Lidl', 3, 100]);
  assert.equal(s.daysTotal, 306); // с 1 марта по 31 декабря
  assert.equal(s.noSpendDays, 303); // траты были 1, 2 и 5 марта
  assert.equal(s.cats[0].total, 100);
});
