// Расчёты для дополнительных экранов: прогноз денег, досрочное погашение кредитов,
// поиск подписок, календарь трат и «год в цифрах». Всё считается на телефоне.

import * as store from './store.js';
import { today, addDays, parseDate, toISODate, monthKey, shiftMonth, daysInMonth } from './utils.js';
import { expectedForWindow } from './work.js';
import { incomeByWork } from './income.js';

const DAY = 864e5;
const round = (n) => Math.round(n * 100) / 100;

// ---------- Ожидаемые зарплаты ----------

/** Средняя зарплата человека за одно окно выплаты (по последним 6 выплатам). */
export function avgSalary(person) {
  const xs = store.salaries(person).slice(0, 6);
  return xs.length ? xs.reduce((s, t) => s + t.amount, 0) / xs.length : 0;
}

// ---------- Сколько придёт в зарплату: история → ставка или сумма из настроек → среднее ----------

/** Сколько приходило в это окно зарплаты раньше: среднее по последним (до 3) выплатам. */
export function windowHistory(w, refIso = today()) {
  const sal = store.salaries(w.person);
  if (!sal.length) return null;
  const single = store.shared().paydays.filter((p) => p.person === w.person).length <= 1;
  const base = parseDate(refIso);
  const sums = [];
  for (let m = 0; m >= -8 && sums.length < 3; m--) {
    const pw = store.payWindow(w, base.getFullYear(), base.getMonth() + m);
    if (pw.from > refIso) continue;
    // одна зарплата в месяц — ловим и опоздавшую или внесённую не в тот день
    const from = addDays(pw.from, single ? -10 : -3), to = addDays(pw.to, single ? 12 : 3);
    const got = sal.filter((x) => x.date >= from && x.date <= to).reduce((a, x) => a + x.amount, 0);
    if (got > 0) sums.push(got);
  }
  return sums.length ? { amount: round(sums.reduce((a, b) => a + b, 0) / sums.length), n: sums.length } : null;
}
/** Сколько ждать в выплату с этим числом: «Учёт работы» (у кого две зарплаты в месяц) → сумма из настроек →
 *  история зарплат этого числа → среднее всех зарплат. Доход «по истории» (экран «Доходы») — сумму из настроек не берём. */
export function windowAmount(w, nominalIso, refIso = today(), fromIso = null) {
  const work = fromIso && incomeByWork(w.person) ? expectedForWindow(w.person, fromIso) : null;
  if (work) return { amount: work.amount, source: 'work', estimate: work.estimate };
  const h = windowHistory(w, refIso);
  if (h) return { amount: h.amount, source: 'history', n: h.n };
  const avg = avgSalary(w.person);
  return { amount: avg, source: avg ? 'avg' : 'none' };
}
/** Ближайшая (ещё не прошедшая) выплата окна: её число и сколько ждать. */
export function nextWindow(w, refIso = today()) {
  const base = parseDate(refIso);
  for (let m = 0; m <= 2; m++) {
    const pw = store.payWindow(w, base.getFullYear(), base.getMonth() + m);
    if (pw.to >= refIso) return { ...pw, ...windowAmount(w, pw.nominal, refIso, pw.from) };
  }
  return null;
}

/** Будущие события денег на N дней: зарплаты, регулярные операции, платежи по кредитам. */
export const upcomingEvents = (days = 90) => store.cached(`upcoming:${today()}:${days}`, () => upcomingRaw(days)).slice();
function upcomingRaw(days) {
  const t = today();
  const end = addDays(t, days);
  const events = [];
  const { people, paydays } = store.shared();
  // Зарплаты: в день выплаты (выходной — пятница перед ним), если за это окно зарплата ещё не внесена
  for (const p of people) {
    const wins = paydays.filter((w) => w.person === p.id);
    // с прошлого месяца: зарплата за 30-е может ещё не прийти 1-го числа
    for (let m = -1; m <= Math.ceil(days / 28) + 1; m++) {
      for (const w of wins) {
        const base = parseDate(t);
        const { date, from, to, nominal, forMonth } = store.payWindow(w, base.getFullYear(), base.getMonth() + m);
        if (to < t || from > end) continue;
        if (store.windowReceived(p.id, from, to)) continue;
        // «Учёт работы» → ставка или сумма из настроек → история зарплат
        const est = windowAmount(w, nominal, t, from);
        const fromWork = est.source === 'work' ? est : null;
        const amount = est.amount;
        events.push({ date: date < t ? t : date, payday: date, forMonth, amount, kind: 'salary', person: p.id, label: `Зарплата · ${p.name}${fromWork ? ' (Учёт работы)' : ''}`, estimate: !fromWork || fromWork.estimate, unknown: !(amount > 0) });
      }
    }
  }
  // Регулярные операции (в т.ч. платежи по кредитам)
  for (const r of store.recurring()) {
    if (!r.active || !r.nextDate) continue;
    if (r.loanId) { const l = store.get('loans', r.loanId); if (!l || store.loanState(l).done) continue; }
    let d = r.nextDate, guard = 0;
    let left = r.loanId ? store.loanState(store.get('loans', r.loanId)).left : Infinity;
    while (d <= end && guard++ < 60) {
      if (d >= t) {
        const amount = r.loanId ? Math.min(r.amount, left) : r.amount;
        if (amount <= 0) break;
        events.push({ date: d, amount: r.type === 'income' ? amount : -amount, kind: r.loanId ? 'loan' : 'recurring', label: store.recName(r), scope: r.scope, person: r.person, categoryId: r.categoryId, rid: r.id });
        if (r.loanId) left -= amount;
      }
      d = store.nextOccurrence(r, d);
    }
  }
  return events.sort((a, b) => a.date.localeCompare(b.date));
}

/** Средние «обычные» траты в день (без регулярных и кредитов) за последние 60 дней. */
export const dailyBurn = () => store.cached('dailyBurn:' + today(), () => {
  const from = addDays(today(), -60);
  const xs = store.list('transactions').filter((t) => t.type === 'expense' && t.date >= from && t.date <= today() && !t.recurringId && !t.loanId);
  const sum = xs.reduce((s, t) => s + t.amount, 0);
  const firstDate = xs.reduce((m, t) => (t.date < m ? t.date : m), today());
  const span = Math.max(14, Math.round((parseDate(today()) - parseDate(firstDate)) / DAY) + 1);
  return sum / Math.min(60, span);
});

/** Прогноз денег по дням. save — сколько откладывать в месяц, cut — на сколько % сократить обычные траты. */
export function forecast({ days = 90, save = 0, cut = 0 } = {}) {
  const start = store.wallets().reduce((s, w) => s + store.walletBalance(w.id), 0);
  const burn = dailyBurn() * (1 - cut / 100);
  const events = upcomingEvents(days);
  const byDate = new Map();
  for (const e of events) byDate.set(e.date, (byDate.get(e.date) || 0) + e.amount);
  const points = [];
  let bal = start, min = { date: today(), value: start };
  for (let i = 0; i <= days; i++) {
    const d = addDays(today(), i);
    if (i > 0) bal -= burn;
    bal += byDate.get(d) || 0;
    if (save > 0 && i > 0 && parseDate(d).getDate() === 1) bal -= save;
    points.push({ date: d, value: round(bal) });
    if (bal < min.value) min = { date: d, value: round(bal) };
  }
  return { start: round(start), points, min, end: points[points.length - 1], burn: round(burn), events };
}

// ---------- Досрочное погашение кредитов ----------

/** Сколько месяцев и процентов при ежемесячном платеже (+ доплата). rate — % годовых (может быть 0). */
export function payoffPlan(left, monthly, rate = 0, extra = 0) {
  const r = (rate || 0) / 100 / 12;
  const pay = monthly + extra;
  let bal = left, months = 0, interest = 0;
  if (!(pay > 0) || bal <= 0) return { months: 0, interest: 0 };
  while (bal > 0.005 && months < 600) {
    const i = bal * r;
    if (pay <= i) return { months: Infinity, interest: Infinity };
    interest += i;
    bal = bal + i - pay;
    months++;
  }
  return { months, interest: round(interest) };
}

export function payoffOptions(loan) {
  const st = store.loanState(loan);
  const base = payoffPlan(st.left, loan.monthly, loan.rate);
  // первый платёж — ближайший по графику, последний — через months − 1 месяцев после него
  const first = parseDate(st.next || today());
  return [0, 100, 200, 500].map((extra) => {
    const p = payoffPlan(st.left, loan.monthly, loan.rate, extra);
    // платёж не покрывает проценты — долг не закроется никогда: срока нет
    if (!Number.isFinite(p.months)) return { extra, ...p, end: null, savedMonths: null, savedInterest: null };
    const end = new Date(first.getFullYear(), first.getMonth() + Math.max(0, p.months - 1), 1);
    return {
      extra, ...p, end: toISODate(end),
      savedMonths: Number.isFinite(base.months) ? base.months - p.months : null,
      savedInterest: Number.isFinite(base.interest) ? round(base.interest - p.interest) : null,
    };
  });
}

// ---------- Где покупаем ----------

const SHOPS = /(biedronka|lidl|żabka|zabka|kaufland|auchan|carrefour|netto|dino|aldi|stokrotka|lewiatan|rossmann)/i;
/** Где обычно покупаем продукты: самый частый магазин в заметках за 90 дней (по умолчанию — Biedronka). */
export function usualShop() {
  const from = addDays(today(), -90);
  const n = new Map();
  for (const t of store.list('transactions')) {
    if (t.type !== 'expense' || t.date < from) continue;
    const m = (t.note || '').match(SHOPS);
    if (m) { const k = m[1].toLowerCase().replace('ż', 'z'); n.set(k, (n.get(k) || 0) + 1); }
  }
  const top = [...n].sort((a, b) => b[1] - a[1])[0]?.[0] || 'biedronka';
  return { zabka: 'Żabka' }[top] || top[0].toUpperCase() + top.slice(1);
}

// ---------- Подписки ----------

const norm = (s) => (s || '').toLowerCase().replace(/[^a-zа-яёąćęłńóśźż0-9 ]/gi, '').trim();

/** Ищет повторяющиеся траты: одно и то же название (или категория+сумма) минимум в 3 разных месяцах. */
export const findSubscriptions = () => store.cached('subs:' + today(), () => {
  const groups = new Map();
  for (const t of store.list('transactions')) {
    if (t.type !== 'expense' || t.loanId) continue;
    const key = t.recurringId ? 'r:' + t.recurringId : t.note ? 'n:' + norm(t.note) : 'c:' + t.categoryId + ':' + Math.round(t.amount);
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(t);
  }
  const subs = [];
  for (const [key, txs] of groups) {
    const months = new Set(txs.map((t) => t.date.slice(0, 7)));
    if (months.size < 3 && !key.startsWith('r:')) continue;
    const amounts = txs.map((t) => t.amount).sort((a, b) => a - b);
    const median = amounts[Math.floor(amounts.length / 2)];
    // Подписка — сумма почти одинаковая и примерно раз в месяц
    const steady = amounts.every((a) => Math.abs(a - median) <= Math.max(2, median * 0.15));
    const perMonth = txs.length / months.size;
    if (!steady || perMonth > 1.6) continue;
    const last = txs.reduce((m, t) => (t.date > m.date ? t : m), txs[0]);
    if (last.date < addDays(today(), -62)) continue; // давно не списывалось — уже не подписка
    // уже записано в регулярные (старые операции — ещё без ссылки на платёж): то же название или та же категория и сумма
    if (!key.startsWith('r:') && store.recurring().some((r) => r.type !== 'income' && ((r.name && norm(r.name) === norm(last.note))
      || (r.categoryId === last.categoryId && Math.abs(r.amount - median) <= Math.max(2, median * 0.15))))) continue;
    const cat = store.categoryOf(last);
    subs.push({ key, name: last.note || (key.startsWith('r:') ? store.get('recurring', last.recurringId)?.name : '') || cat.name, icon: cat.icon, monthly: median, yearly: median * 12, last: last.date, count: txs.length, person: last.person, rec: key.startsWith('r:'), txId: last.id,
      // жильё, коммуналка, кредиты — обязательное, а не подписка «на отмену»
      must: store.isBillLike({ ...last, recurringId: null }) });
  }
  return subs.sort((a, b) => b.yearly - a.yearly);
});

// ---------- Календарь ----------

export function calendarMonth(mk) {
  const [y, m] = mk.split('-').map(Number);
  const dim = daysInMonth(mk);
  const firstDow = (new Date(y, m - 1, 1).getDay() + 6) % 7; // 0 = понедельник
  const txs = store.txInMonth(mk);
  const days = Array.from({ length: dim }, (_, i) => ({ day: i + 1, date: `${mk}-${String(i + 1).padStart(2, '0')}`, expense: 0, income: 0, count: 0, events: [] }));
  for (const t of txs) {
    const d = days[Number(t.date.slice(8, 10)) - 1];
    if (!d) continue;
    if (t.type === 'expense') { d.expense += t.amount; d.count++; }
    if (t.type === 'income') d.income += t.amount;
  }
  if (mk >= monthKey()) for (const e of upcomingEvents(70)) if (e.date.startsWith(mk)) days[Number(e.date.slice(8, 10)) - 1].events.push(e);
  const max = Math.max(1, ...days.map((d) => d.expense));
  return { firstDow, days, max };
}

// ---------- Год в цифрах ----------

const WEEKDAYS = ['воскресенье', 'понедельник', 'вторник', 'среда', 'четверг', 'пятница', 'суббота'];

export function yearStats(year) {
  const txs = store.list('transactions').filter((t) => t.date?.startsWith(String(year)));
  const exp = txs.filter((t) => t.type === 'expense');
  const t = store.totals(txs);
  const months = Array.from({ length: 12 }, (_, i) => `${year}-${String(i + 1).padStart(2, '0')}`)
    .map((k) => ({ k, ...store.totals(store.inMonth(txs, k)) })).filter((m) => m.income || m.expense);
  const byCat = store.byCategory(txs, 'expense');
  // любимые места: [название, сколько раз, сколько всего]
  const places = new Map();
  for (const x of exp) if (x.note) { const k = x.note.trim(); const p = places.get(k) || [k, 0, 0]; p[1]++; p[2] += x.amount; places.set(k, p); }
  const topPlaces = [...places.values()].sort((a, b) => b[1] - a[1]).slice(0, 3);
  const dow = Array(7).fill(0);
  for (const x of exp) dow[parseDate(x.date).getDay()] += x.amount;
  const priciestDow = dow.indexOf(Math.max(...dow));
  // крупная покупка — не аренда и не платёж по кредиту
  const NOT_PURCHASE = new Set([store.categoryId('expense', 'Жильё и коммуналка'), store.categoryId('expense', 'Кредиты')]);
  const biggest = exp.filter((x) => !x.recurringId && !x.loanId && !NOT_PURCHASE.has(x.categoryId)).sort((a, b) => b.amount - a.amount)[0] || null;
  const daysWithSpend = new Set(exp.map((x) => x.date)).size;
  const goalIn = txs.filter((x) => x.type === 'goal').reduce((s, x) => s + x.amount, 0);
  const sm = store.shared().smoke;
  let smokeDays = 0;
  if (sm.since) {
    const from = sm.since > `${year}-01-01` ? sm.since : `${year}-01-01`;
    const to = String(year) === today().slice(0, 4) ? today() : `${year}-12-31`;
    smokeDays = Math.max(0, Math.round((parseDate(to) - parseDate(from)) / DAY));
  }
  const byPerson = store.shared().people.map((p) => ({
    p, expense: exp.filter((x) => x.person === p.id).reduce((s, x) => s + x.amount, 0),
    personal: exp.filter((x) => x.person === p.id && store.scopeOf(x) !== 'shared').reduce((s, x) => s + x.amount, 0),
  }));
  // дни без трат: с 1 января (или с первой записи, если начали вести бюджет позже) по сегодня / 31 декабря
  const isCurrent = String(year) === today().slice(0, 4);
  const first = txs.reduce((m, x) => (x.date < m ? x.date : m), `${year}-12-31`);
  const daysTotal = txs.length ? Math.round((parseDate(isCurrent ? today() : `${year}-12-31`) - parseDate(first)) / DAY) + 1 : 0;
  const incomeByPerson = store.shared().people.map((p) => ({ p, income: txs.filter((x) => x.type === 'income' && x.person === p.id).reduce((s, x) => s + x.amount, 0) }));
  const wishesDone = store.wishes().filter((w) => w.done && w.doneAt && new Date(w.doneAt).getFullYear() === Number(year));
  return {
    year, isCurrent, count: txs.length, income: t.income, expense: t.expense, net: t.net, months,
    cats: byCat.slice(0, 5), daysTotal, noSpendDays: Math.max(0, daysTotal - daysWithSpend), incomeByPerson, wishesDone,
    // Текущий незаконченный месяц не сравниваем — он ещё не «полный»
    bestMonth: months.filter((m) => m.k < monthKey()).length ? months.filter((m) => m.k < monthKey()).sort((a, b) => a.expense - b.expense)[0] : null,
    worstMonth: months.length ? [...months].sort((a, b) => b.expense - a.expense)[0] : null,
    topCats: byCat.slice(0, 3), topPlaces, priciestDow: WEEKDAYS[priciestDow], biggest, daysWithSpend,
    goalIn, smokeDays, smokeSaved: Math.round(smokeDays * (sm.perDay || 0)), byPerson,
  };
}

export const yearsWithData = () => [...new Set(store.list('transactions').map((t) => t.date?.slice(0, 4)).filter(Boolean))].sort().reverse();
export { shiftMonth };
