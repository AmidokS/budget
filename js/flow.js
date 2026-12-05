// Куда уходят деньги: «Куда утекло» (мелочи, частые места, дорогие дни недели),
// переводы после распределения зарплаты (настоящие «конверты») и разбор обязательных платежей.

import * as store from './store.js';
import { upcomingEvents } from './extras.js';
import { perMonth, debtPlan, activeDebts } from './debts.js';
import { monthBudget, isCommonBill } from './path.js';
import { today, addDays, parseDate, money, shortDate } from './utils.js';

const round = (n) => Math.round(n * 100) / 100;
const sum = (xs, f = (x) => x) => xs.reduce((s, x) => s + f(x), 0);
const short = (n) => money(n, { compact: true });
const daysTo = (a, b) => Math.round((parseDate(b) - parseDate(a)) / 864e5);

// ---------- Куда утекло ----------

/** Мелочь — трата до этой суммы (zł): кофе, Żabka, шоколадка, проезд. */
export const SMALL = 30;

/** Обычная трата: не регулярный платёж и не по долгу. */
const flex = (t) => t.type === 'expense' && !t.recurringId && !t.loanId;
const placeKey = (note) => note.trim().toLowerCase().replace(/\s+/g, ' ');
const DOW_PL = ['по воскресеньям', 'по понедельникам', 'по вторникам', 'по средам', 'по четвергам', 'по пятницам', 'по субботам'];
const DOW_ACC = ['каждое воскресенье', 'каждый понедельник', 'каждый вторник', 'каждую среду', 'каждый четверг', 'каждую пятницу', 'каждую субботу'];

/** Разбор трат месяца: сколько ушло на мелочи (и сколько это в год), где тратим чаще всего, какой день недели дороже.
 *  txs — траты месяца (уже отфильтрованные: всё / общее / моё), prev — те же дни прошлого месяца, days — сколько дней месяца прошло. */
export function leaks(txs, { prev = [], mk, days }) {
  const xs = txs.filter(flex);
  const total = sum(xs, (t) => t.amount);
  const small = xs.filter((t) => t.amount <= SMALL);
  const smallTotal = round(sum(small, (t) => t.amount));
  const prevSmall = round(sum(prev.filter((t) => flex(t) && t.amount <= SMALL), (t) => t.amount));

  // «≈ в год» по первым дням месяца — шум (две покупки за 5 дней → «16 000 в год»): считаем, только когда прошло 2 недели
  const yearly = (x) => (days >= 14 ? round((x / days) * 365) : null);
  const m = new Map();
  for (const t of xs) {
    if (!t.note?.trim()) continue;
    const k = placeKey(t.note);
    const p = m.get(k) || { name: t.note.trim(), count: 0, total: 0, cat: store.categoryOf(t) };
    p.count++;
    p.total += t.amount;
    m.set(k, p);
  }
  const places = [...m.values()].filter((p) => p.count >= 2).sort((a, b) => b.total - a.total).slice(0, 5)
    .map((p) => ({ ...p, total: round(p.total), perYear: yearly(p.total) }));

  // День недели: в среднем за такой день против обычного дня
  const y = Number(mk.slice(0, 4)), mo = Number(mk.slice(5, 7)) - 1;
  const byDow = Array(7).fill(0), cnt = Array(7).fill(0);
  for (let d = 1; d <= days; d++) cnt[new Date(y, mo, d).getDay()]++;
  for (const t of xs) byDow[parseDate(t.date).getDay()] += t.amount;
  const avg = byDow.map((v, i) => (cnt[i] ? v / cnt[i] : 0));
  const usual = total / Math.max(1, days);
  const top = avg.indexOf(Math.max(...avg));
  const weekday = cnt[top] >= 2 && usual > 0 && avg[top] >= usual * 1.5 ? { dow: top, avg: round(avg[top]), usual: round(usual), name: DOW_PL[top] } : null;

  const daysWith = new Set(xs.map((t) => t.date)).size;
  return {
    total: round(total), days, daysWith,
    small: { count: small.length, total: smallTotal, prev: prevSmall, perYear: yearly(smallTotal), share: total ? smallTotal / total : 0 },
    places, weekday,
  };
}

// ---------- Переводы после зарплаты ----------

const walletName = (id) => store.walletLabel(store.get('wallets', id));

/** Что сделать с деньгами после распределения зарплаты — по-настоящему разложить по «конвертам»:
 *  карманные — на свою карту, отложенное — на сбережения, долг — отдать, на обязательные до следующей зарплаты — не трогать,
 *  остальное — на общие траты (и сколько это в день). lines — строки распределения с итоговыми суммами. */
export function salaryMoves(tx, lines) {
  const src = tx.wallet || store.defaultWallet(tx.person);
  const on = (k) => lines.filter((l) => l.kind === k && l.amount > 0);
  const out = [];
  for (const l of on('pocket')) {
    const to = store.defaultWallet(l.person || tx.person);
    out.push(to === src
      ? { k: 'pocket', icon: '🎈', title: 'Карманные — оставить на карте', sub: `${walletName(src)}: тратить с неё только карманные`, amount: l.amount }
      : { k: 'pocket', icon: '🎈', title: `Перевести на карманные · ${store.personName(l.person)}`, sub: `→ ${walletName(to)}`, amount: l.amount });
  }
  const goals = on('goal');
  if (goals.length) {
    out.push({ k: 'save', icon: '🛟', title: 'Перевести на сбережения', sub: goals.map((g) => `${g.label} ${short(g.amount)}`).join(' · '),
      amount: round(sum(goals, (g) => g.amount)), place: true });
  }
  for (const l of on('debt')) {
    const loan = store.get('loans', l.loanId);
    out.push({ k: 'd:' + l.loanId, icon: l.icon || '⛓️', title: `${loan?.kind === 'person' ? 'Отдать' : 'Оплатить'}: ${loan?.name || 'долг'}`, sub: 'платёж уже записан в приложении', amount: l.amount });
  }

  const rest = round(tx.amount - sum(lines, (l) => (l.amount > 0 ? l.amount : 0)));
  if (rest > 0) {
    const t = today();
    const ev = upcomingEvents(62);
    // следующая зарплата в семье: до неё эти деньги и должны дожить
    const until = ev.find((e) => e.kind === 'salary' && e.date > t)?.date || null;
    const bills = until ? ev.filter((e) => isCommonBill(e) && e.date < until) : [];
    const billsSum = round(-sum(bills, (e) => e.amount));
    const keep = round(Math.min(rest, billsSum));
    if (keep > 0) {
      out.push({ k: 'bills', icon: '📌', title: 'Не трогать: обязательные платежи', amount: keep,
        sub: `до ${shortDate(until)}: ${bills.slice(0, 3).map((e) => `${e.label} ${short(-e.amount)}`).join(' · ')}${bills.length > 3 ? '…' : ''}`,
        warn: billsSum > rest ? `на платежи не хватает ${short(billsSum - rest)}` : '' });
    }
    const left = round(rest - keep);
    if (left > 0) {
      const days = until ? Math.max(1, daysTo(t, until)) : 0;
      out.push({ k: 'shared', icon: '🫙', title: 'На общие траты', amount: left,
        sub: days ? `до ${shortDate(until)} — ≈ ${short(left / days)} в день` : 'продукты, дом, общее' });
    }
  }
  return out.map((x) => ({ ...x, done: false }));
}

/** Зарплата с непройденными переводами (за последние 10 дней). */
export function pendingMoves() {
  const from = addDays(today(), -10);
  return store.list('transactions').filter((x) => x.type === 'income' && x.moves?.length && x.date >= from && x.moves.some((m) => !m.done))
    .sort((a, b) => b.date.localeCompare(a.date))[0] || null;
}

// ---------- Обязательные платежи ----------

export const freqText = (r) => (r.freq === 'biweekly' ? 'каждые 2 недели' : r.freq === 'weekly' ? DOW_ACC[r.weekday] || 'каждую неделю' : r.freq === 'yearly' ? 'раз в год' : `${r.day} числа`);

/** Все регулярные расходы в пересчёте на месяц и год, доля от дохода, что и когда освободится после долгов. */
export function fixedReview() {
  const plan = debtPlan();
  const stopsBy = new Map(activeDebts().filter((l) => l.stops).map((l) => [l.stops, l]));
  const items = store.recurring().filter((r) => r.active && r.type === 'expense').map((r) => {
    const pm = perMonth(r);
    const cat = store.get('categories', r.categoryId);
    const scope = r.loanId ? 'fixed' : r.scope || cat?.scope || 'personal';
    let ends = null;
    const loan = r.loanId ? store.get('loans', r.loanId) : stopsBy.get(r.id);
    if (loan && r.loanId) {
      const st = store.loanState(loan);
      if (!st.done && st.endMonth) ends = { month: st.endMonth, why: 'последний платёж по графику' };
    } else if (loan) {
      const d = plan.debts.find((x) => x.id === loan.id);
      ends = { month: d?.end || null, why: `после «${loan.name}»` };
    }
    return { r, pm, py: round(pm * 12), icon: cat?.icon || '🔁', personal: scope === 'personal', ends };
  }).sort((a, b) => b.pm - a.pm);
  const common = items.filter((i) => !i.personal);
  const personal = items.filter((i) => i.personal);
  const total = round(sum(common, (i) => i.pm));
  const b = monthBudget();
  const income = round(b.income.fact + b.income.ahead);
  const ending = common.filter((i) => i.ends);
  const frees = round(sum(ending, (i) => i.pm));
  return {
    items, common, personal, total, perYear: round(total * 12), income, share: income ? total / income : null,
    ending, frees, after: round(total - frees), afterShare: income ? (total - frees) / income : null,
    personalTotal: round(sum(personal, (i) => i.pm)), top: common[0] || null,
  };
}

