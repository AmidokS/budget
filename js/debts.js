// Долги любого вида — банк, карта, человеку, неоплаченный ремонт — и план, как из них выбраться.
// Стратегии: «снежный ком» (сначала маленькие), «лавина» (сначала дорогие по процентам) или свой порядок.
// Закрытый долг освобождает свой платёж и то, что из-за него приходилось платить (аренда машины, пока она
// не отремонтирована), — эти деньги сразу идут на следующий долг. Только расчёты (их проверяют тесты),
// экраны — в path-views.js.

import * as store from './store.js';
import { today, monthKey, shiftMonth } from './utils.js';

const round = (n) => Math.round(n * 100) / 100;
const sum = (xs, f = (x) => x) => xs.reduce((s, x) => s + f(x), 0);

export const DEBT_KINDS = [
  { v: 'bank', icon: '🏦', label: 'Банк' },
  { v: 'card', icon: '💳', label: 'Карта, рассрочка' },
  { v: 'person', icon: '🤝', label: 'Человеку' },
  { v: 'bill', icon: '🧾', label: 'Счёт, ремонт' },
];
export const debtIcon = (l) => (DEBT_KINDS.find((k) => k.v === l?.kind) || DEBT_KINDS[0]).icon;

export const STRATEGIES = [
  { v: 'snowball', icon: '⛄', label: 'Снежный ком', help: 'Сначала самые маленькие: быстрее первые победы, а освободившиеся деньги идут на следующий долг.' },
  { v: 'avalanche', icon: '🏔️', label: 'Лавина', help: 'Сначала самые дорогие по процентам: меньше переплата банкам.' },
  { v: 'manual', icon: '✋', label: 'Свой порядок', help: 'Как решили сами — стрелками в списке долгов.' },
];

const PER_MONTH = { weekly: 52 / 12, biweekly: 26 / 12, monthly: 1, yearly: 1 / 12 };
/** Регулярный платёж в пересчёте на месяц: 2000 раз в 2 недели ≈ 4333 в месяц. */
export const perMonth = (r) => round((r?.amount || 0) * (PER_MONTH[r?.freq] ?? 1));

/** Что перестанет списываться, когда долг закрыт (регулярный платёж), если он ещё есть. */
export const debtStops = (l) => (l?.stops ? store.get('recurring', l.stops) : null);

/** Сколько освободится в месяц, когда долг закрыт: его платёж плюс то, что перестанет списываться. */
export function debtFrees(l) {
  const r = debtStops(l);
  return round((l.monthly || 0) + (r ? perMonth(r) : Number(l.frees) || 0));
}

/** С какого месяца начинаем отдавать долг ('YYYY-MM'), если это ещё впереди; иначе '' — отдаём уже сейчас.
 *  Например, заняли у папы в этом месяце, а отдавать начнём со следующего. */
export const payFromOf = (l) => (l?.payFrom && l.payFrom > monthKey() ? l.payFrom : '');
const monthsBetween = (a, b) => (Number(b.slice(0, 4)) - Number(a.slice(0, 4))) * 12 + Number(b.slice(5, 7)) - Number(a.slice(5, 7));

/** Все долги в порядке, который выбрали сами (новые — в конце). */
export const debts = () => store.loans().slice()
  .sort((a, b) => (a.order ?? 1e9) - (b.order ?? 1e9) || (a.createdAt || 0) - (b.createdAt || 0) || String(a.id).localeCompare(String(b.id)));
export const activeDebts = () => debts().filter((l) => !store.loanState(l).done);

/** Сколько за месяц отдали на долги вручную (сверх автоплатежей). */
export const extraPaidIn = (mk = monthKey()) => round(sum(store.txInMonth(mk).filter((t) => t.type === 'expense' && t.loanId && !t.recurringId), (t) => t.amount));

/** «Утечка» — сколько в месяц уходит из-за долга сверх платежа по нему (аренда машины, пока не сделан ремонт). */
const leak = (d) => Math.max(0, d.frees - (d.min || 0));
/** Закрыть выгоднее всего: окупится меньше чем за 2 месяца — такой долг всегда первый (кроме своего порядка). */
export const isQuickWin = (left, leakPerMonth) => leakPerMonth > 0 && left <= leakPerMonth * 2;
const quick = (d) => isQuickWin(d.bal, leak(d));

function orderFor(strategy) {
  if (strategy === 'manual') return (a, b) => a.order - b.order;
  const base = strategy === 'avalanche' ? (a, b) => (b.rate || 0) - (a.rate || 0) || a.bal - b.bal : (a, b) => a.bal - b.bal;
  return (a, b) => (quick(b) - quick(a)) || base(a, b) || a.order - b.order;
}

/** План погашения, месяц за месяцем. Месяц 1 — текущий: из него вычитается то, что уже отдали сверх автоплатежей.
 *  list — [{ id, name, left, min, rate, frees, order, minPaid }]: min — обязательный платёж в месяц (может быть 0),
 *  frees — сколько освободится после закрытия, minPaid — автоплатёж в этом месяце уже прошёл,
 *  wait — сколько месяцев ещё не отдаём (начнём позже): деньги этих месяцев идут на другие долги.
 *  extra — сколько в месяц отдаём сверх обязательных платежей. */
export function simulate(list, { strategy = 'snowball', extra = 0, paidThisMonth = 0, start = monthKey(), max = 360 } = {}) {
  const ds = list.filter((d) => d.left > 0.005).map((d, i) => ({
    ...d, bal: d.left, min: d.min || 0, rate: d.rate || 0, frees: d.frees ?? d.min ?? 0, order: d.order ?? i, wait: d.wait || 0, closed: 0, quick: false,
  }));
  const cmp = orderFor(strategy);
  const targets = ds.slice().sort(cmp);
  for (const d of ds) d.quick = quick(d);
  const series = [round(sum(ds, (d) => d.bal))];
  const thisMonth = new Map();
  let freed = 0, interest = 0, m = 0, stuck = false;
  while (ds.some((d) => !d.closed) && m < max) {
    m++;
    const all = ds.filter((d) => !d.closed).sort(cmp);
    // долги, которые ещё рано отдавать, в этом месяце не платим (проценты на них всё равно идут)
    const open = all.filter((d) => m > d.wait);
    const mins = sum(open, (d) => (m === 1 && d.minPaid ? 0 : d.min));
    let pool = mins + Math.max(0, extra + freed - (m === 1 ? paidThisMonth : 0));
    for (const d of all) { const i = (d.bal * d.rate) / 1200; d.bal += i; interest += i; }
    const paid = new Map();
    const pay = (d, p, part) => { d.bal -= p; pool -= p; const x = paid.get(d.id) || { min: 0, extra: 0 }; x[part] += p; paid.set(d.id, x); };
    // сначала обязательные платежи по всем, потом всё остальное — первому по очереди, остаток — следующему
    for (const d of open) pay(d, Math.min(m === 1 && d.minPaid ? 0 : d.min, d.bal, pool), 'min');
    for (const d of open) { if (pool <= 0.005) break; pay(d, Math.min(d.bal, pool), 'extra'); }
    for (const d of open) if (d.bal <= 0.005) { d.bal = 0; d.closed = m; freed += d.frees; }
    if (m === 1) for (const [id, x] of paid) if (x.min + x.extra > 0.005) thisMonth.set(id, { amount: round(x.min + x.extra), min: round(x.min), extra: round(x.extra) });
    const total = round(sum(ds, (d) => d.bal));
    // денег на долги нет или они не покрывают проценты — так из долгов не выбраться
    if (m > 1 && open.length && total >= series[series.length - 1] - 0.005) { stuck = true; series.push(total); break; }
    series.push(total);
  }
  const done = !stuck && ds.every((d) => d.closed);
  const end = (k) => shiftMonth(start, k - 1);
  return {
    months: done ? m : Infinity, end: done && m ? end(m) : null, interest: round(interest), series,
    debts: ds.map((d) => ({ id: d.id, name: d.name, left: d.left, frees: d.frees, quick: d.quick, closed: d.closed, end: d.closed ? end(d.closed) : null }))
      .sort((a, b) => (a.closed || 1e9) - (b.closed || 1e9) || targets.indexOf(ds.find((x) => x.id === a.id)) - targets.indexOf(ds.find((x) => x.id === b.id))),
    targets: targets.map((d) => d.id),
    thisMonth: targets.filter((d) => thisMonth.has(d.id)).map((d) => ({ id: d.id, ...thisMonth.get(d.id) })),
  };
}

/** Открытые долги в виде входа для плана. */
export function debtInputs() {
  const mk = monthKey();
  const pays = store.loanPayments();
  return activeDebts().map((l, i) => ({
    id: l.id, name: l.name, left: store.loanState(l).left, min: l.monthly || 0, rate: l.rate || 0, frees: debtFrees(l), order: i,
    wait: payFromOf(l) ? monthsBetween(mk, payFromOf(l)) : 0,
    minPaid: (pays.get(l.id) || []).some((t) => t.recurringId && t.date?.startsWith(mk)),
  }));
}

/** План по стратегии и сумме из настроек (или переданным). */
export function debtPlan({ strategy, extra } = {}) {
  const s = store.shared();
  const st = strategy || s.debtStrategy;
  const ex = extra ?? s.debtExtra;
  return store.cached(`debtPlan:${today()}:${st}:${ex}`, () => simulate(debtInputs(), { strategy: st, extra: ex, paidThisMonth: extraPaidIn() }));
}

/** Все три стратегии рядом: когда будете свободны и сколько переплатите. */
export const compareStrategies = (extra) => STRATEGIES.map((x) => ({ ...x, plan: debtPlan({ strategy: x.v, extra }) }));

/** Отдать часть долга: трата из кошелька с отметкой долга (не из карманных). Возвращает true, если долг этим закрылся. */
export function payDebt(loan, amount, { wallet, person = store.me(), date = today(), note = '', createdAt = Date.now() } = {}) {
  const wasDone = store.loanState(loan).done;
  store.put('transactions', {
    type: 'expense', amount: round(amount), categoryId: store.categoryId('expense', 'Кредиты'), loanId: loan.id,
    person, wallet: wallet || loan.wallet || store.defaultWallet(person), scope: loan.scope === 'personal' ? 'fixed' : 'shared',
    date, note: note || `${debtIcon(loan)} ${loan.name}`, createdAt,
  });
  const cur = store.get('loans', loan.id);
  const closed = !wasDone && !!cur && store.loanState(cur).done;
  if (closed) store.put('loans', { ...cur, closedAt: date });
  return closed;
}

/** Переставить долг в своём порядке на шаг выше (d = −1) или ниже (d = 1). */
export function moveDebt(id, d) {
  const ids = activeDebts().map((l) => l.id);
  const i = ids.indexOf(id), j = i + d;
  if (i < 0 || j < 0 || j >= ids.length) return;
  [ids[i], ids[j]] = [ids[j], ids[i]];
  ids.forEach((x, k) => { const l = store.get('loans', x); if (l && l.order !== k) store.put('loans', { ...l, order: k }); });
}

/** Сколько всего было долгов (по всем, включая закрытые) и сколько из этого уже отдали. */
export function debtTotals() {
  const all = debts();
  const total = round(sum(all, (l) => Math.max(0, (l.total || 0) - (l.paidBefore || 0))));
  const left = round(sum(all, (l) => store.loanState(l).left));
  return { total, left, paid: round(Math.max(0, total - left)), open: all.filter((l) => !store.loanState(l).done).length, all: all.length };
}
