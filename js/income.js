// Доходы: сколько каждый получает в месяц, из каких источников и в какие дни — по истории операций.
// Нужно, когда доход из нескольких источников и сумма каждый раз разная: тогда бюджет месяца
// может брать доход не из одной суммы в настройках, а из того, сколько обычно приходит.

import * as store from './store.js';
import { workData } from './work.js';
import { monthKey, shiftMonth, today } from './utils.js';

const round = (n) => Math.round(n * 100) / 100;
const sum = (xs, f = (x) => x) => xs.reduce((s, x) => s + f(x), 0);
const floor50 = (n) => Math.floor(n / 50) * 50;
const median = (xs) => { const a = xs.slice().sort((x, y) => x - y); const m = a.length >> 1; return a.length % 2 ? a[m] : (a[m - 1] + a[m]) / 2; };

/** Дни месяца, когда приходят деньги, — группами: [13, 15, 28, 30] → [{ from: 13, to: 15 }, { from: 28, to: 30 }]
 *  (зарплата переезжает на пятницу перед выходными). Больше трёх групп — null: «в разные дни». */
export function dayGroups(days) {
  // зарплата за 30-е, пришедшая 1–3 числа, — это тот же «конец месяца»: считаем её 32–34-м днём
  const late = days.some((x) => x >= 26);
  const d = [...new Set(days.map((x) => (late && x <= 3 ? x + 31 : x)))].sort((a, b) => a - b);
  if (!d.length) return null;
  const g = [{ from: d[0], to: d[0] }];
  for (const x of d.slice(1)) { const last = g[g.length - 1]; if (x - last.to <= 4) last.to = x; else g.push({ from: x, to: x }); }
  const back = (x) => (x > 31 ? x - 31 : x);
  return g.length <= 3 ? g.map((x) => ({ from: back(x.from), to: back(x.to) })) : null;
}

/** Поступления на месяц mk (зарплата за 30-е прошлого месяца — тоже на mk). person — чьи, без него — все. */
export function incomeFor(mk, person) {
  return [...store.txInMonth(shiftMonth(mk, -1)), ...store.txInMonth(mk)]
    .filter((t) => t.type === 'income' && (!person || t.person === person) && store.incomeMonth(t) === mk);
}

/** Первый полностью учтённый месяц: месяц первой операции, если она 1-го числа, иначе следующий. */
export function firstFullMonth() {
  const first = store.list('transactions').reduce((m, t) => (t.date && t.date < m ? t.date : m), today());
  return first.endsWith('-01') ? first.slice(0, 7) : shiftMonth(first.slice(0, 7), 1);
}

/** Первый месяц, доход которого учтён полностью. Если у кого-то зарплата в конце месяца (25-го и позже), она идёт
 *  в доход следующего месяца — тогда месяц полный, только если учёт начат до этой зарплаты в прошлом месяце.
 *  Иначе первый месяц выглядит «вдвое меньше» и доход кажется скачущим. */
export function firstFullIncomeMonth() {
  const late = store.shared().paydays.map((p) => Number(p.day)).filter((d) => d >= 25);
  if (!late.length) return firstFullMonth();
  const first = store.list('transactions').reduce((m, t) => (t.date && t.date < m ? t.date : m), today());
  return shiftMonth(first.slice(0, 7), Number(first.slice(8, 10)) <= Math.min(...late) - 3 ? 1 : 2);
}

/** Доходы человека по последним (до 3) полным месяцам: в среднем, разброс, по источникам и дням;
 *  plan — сколько надёжно закладывать в бюджет (не больше среднего и середины), got / left — в этом месяце. */
export function incomeStats(person) {
  return store.cached(`incomeStats:${today()}:${person}`, () => {
    const cur = monthKey();
    const full = firstFullIncomeMonth();
    let months = [];
    for (let i = 1; i <= 12 && months.length < 3; i++) {
      const mk = shiftMonth(cur, -i);
      if (mk < full) break;
      const txs = incomeFor(mk, person);
      months.push({ mk, txs, total: round(sum(txs, (t) => t.amount)) });
    }
    // полных месяцев с доходом нет — берём неполные (первый месяц учёта), но честно говорим, что это примерно
    let rough = false;
    if (!months.some((m) => m.total > 0)) {
      rough = true;
      months = [];
      for (let i = 1; i <= 6 && months.length < 3; i++) {
        const mk = shiftMonth(cur, -i);
        const txs = incomeFor(mk, person);
        if (txs.length) months.push({ mk, txs, total: round(sum(txs, (t) => t.amount)) });
      }
    }
    const got = round(sum(incomeFor(cur, person), (t) => t.amount));
    if (!months.some((m) => m.total > 0)) return { person, n: 0, months: [], avg: 0, min: 0, max: 0, plan: 0, sources: [], got, left: 0, rough };

    const totals = months.map((m) => m.total);
    const avg = round(sum(totals) / totals.length);
    const plan = floor50(Math.min(avg, median(totals)));
    const all = months.flatMap((m) => m.txs);
    const byCat = new Map();
    for (const t of all) {
      const s = byCat.get(t.categoryId) || { id: t.categoryId, total: 0, count: 0, days: [], notes: new Map() };
      s.total += t.amount; s.count++; s.days.push(Number(t.date.slice(8)));
      const note = t.note?.trim();
      if (note) s.notes.set(note.toLowerCase(), { name: note, n: (s.notes.get(note.toLowerCase())?.n || 0) + 1 });
      byCat.set(t.categoryId, s);
    }
    const allTotal = sum(all, (t) => t.amount);
    const sources = [...byCat.values()].map((s) => {
      const cat = store.get('categories', s.id);
      const d = s.days.sort((a, b) => a - b);
      return {
        id: s.id, name: cat?.name || 'Доход', icon: cat?.icon || '💰',
        perMonth: round(s.total / months.length), share: allTotal ? s.total / allTotal : 0, count: s.count,
        days: dayGroups(d),
        notes: [...s.notes.values()].filter((x) => x.name.toLowerCase() !== (cat?.name || '').toLowerCase()).sort((a, b) => b.n - a.n).slice(0, 2).map((x) => x.name),
      };
    }).sort((a, b) => b.perMonth - a.perMonth);
    return {
      person, n: months.length, rough, months: months.map(({ mk, total }) => ({ mk, total })).reverse(),
      avg, min: Math.min(...totals), max: Math.max(...totals), plan, sources, got, left: round(Math.max(0, plan - got)),
    };
  });
}

/** Зарплата из «Учёта работы»: он подключён и зарплат две в месяц (он считает выплаты по половинам месяца). */
export const incomeByWork = (person) => !!workData(person) && store.shared().paydays.filter((w) => w.person === person).length >= 2;
/** Доход человека в бюджете — по истории операций доходов (у всех, кроме тех, у кого «Учёт работы»). */
export const incomeAuto = (person) => !incomeByWork(person);
