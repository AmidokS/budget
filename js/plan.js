// Планирование: как распорядиться деньгами, а не только записать, куда они ушли.
// Распределение зарплаты, подушка безопасности, конверты на редкие траты, правило 50/30/20,
// капитал по месяцам, честные доли в общих тратах, «можно ли купить?», цена в часах работы,
// итоги недели для «денежного свидания». Здесь только расчёты (их проверяют тесты), экраны — в plan-views.js.

import * as store from './store.js';
import { upcomingEvents, dailyBurn } from './extras.js';
import { payDebt } from './debts.js';
import { incomeFor } from './income.js';
import { today, addDays, parseDate, toISODate, monthKey, shiftMonth, daysInMonth, money, plural, shortDate } from './utils.js';

const round = (n) => Math.round(n * 100) / 100;
const roundUp10 = (n) => Math.ceil(n / 10) * 10;
const sum = (xs, f = (x) => x) => xs.reduce((s, x) => s + f(x), 0);
const days = (from, to) => Math.round((parseDate(to) - parseDate(from)) / 864e5);
/** Сколько раз ещё придёт зарплата до месяца даты (минимум 1): декабрь → март = 3. */
export const monthsUntil = (iso, from = today()) => Math.max(1, (Number(iso.slice(0, 4)) * 12 + Number(iso.slice(5, 7))) - (Number(from.slice(0, 4)) * 12 + Number(from.slice(5, 7))));
export const addYears = (iso, n) => {
  const [y, m, d] = iso.split('-').map(Number);
  const dim = new Date(y + n, m, 0).getDate();
  return `${y + n}-${String(m).padStart(2, '0')}-${String(Math.min(d, dim)).padStart(2, '0')}`;
};

// ---------- Необходимое и желания (для 50/30/20) ----------

const NEEDS = new Set(['продукты', 'жильё и коммуналка', 'кредиты', 'связь и интернет', 'дом и быт', 'транспорт', 'здоровье']);
const WANTS = new Set(['кафе и рестораны', 'одежда', 'развлечения', 'подписки', 'путешествия', 'подарки', 'другое']);

/** Категория — необходимое (need) или желание (want). Можно поменять в настройках категории. */
export function categoryKind(cat) {
  if (!cat) return 'want';
  if (cat.kind === 'need' || cat.kind === 'want') return cat.kind;
  const n = String(cat.name || '').trim().toLowerCase();
  if (NEEDS.has(n)) return 'need';
  if (WANTS.has(n)) return 'want';
  // свои категории: общее и обязательное обычно нужно, личное — желание
  return cat.scope === 'shared' || cat.scope === 'fixed' ? 'need' : 'want';
}

/** Трата — необходимое или желание. Кредиты и обязательные траты — всегда необходимое. */
export function txKind(t) {
  if (t.loanId || store.scopeOf(t) === 'fixed') return 'need';
  return categoryKind(store.get('categories', t.categoryId));
}

/** Куда ушёл доход месяца: необходимое / желания / осталось (отложено). Доли — от дохода.
 *  Доход — как в бюджете месяца: зарплата в последние дни прошлого месяца считается за этот. */
export const moneySplit = (mk) => store.cached('split:' + mk, () => {
  let needs = 0, wants = 0;
  const income = incomeFor(mk).reduce((s, t) => s + t.amount, 0);
  for (const t of store.txInMonth(mk)) {
    if (t.type === 'expense') { if (txKind(t) === 'need') needs += t.amount; else wants += t.amount; }
  }
  const savings = income - needs - wants;
  const p = (x) => (income > 0 ? Math.round((x / income) * 100) : null);
  return { income: round(income), needs: round(needs), wants: round(wants), savings: round(savings), pct: { needs: p(needs), wants: p(wants), savings: p(savings) } };
});

/** Обязательные траты в месяц: средняя за последние 3 месяца с тратами, иначе — прогноз текущего. */
export const essentialsPerMonth = () => store.cached('essentials:' + today(), () => {
  const cur = monthKey();
  const vals = [];
  for (let i = 1; i <= 6 && vals.length < 3; i++) {
    const s = moneySplit(shiftMonth(cur, -i));
    if (s.needs > 0) vals.push(s.needs);
  }
  if (vals.length) return { value: round(sum(vals) / vals.length), months: vals.length, estimate: false };
  const s = moneySplit(cur);
  const day = Number(today().slice(8));
  return { value: s.needs ? round((s.needs / day) * daysInMonth(cur)) : 0, months: 0, estimate: true };
});

// ---------- Цели: обычные, подушка, конверты на редкие траты ----------

export const GOAL_KINDS = [
  { v: 'goal', label: '🎯 Цель', icon: '🎯' },
  { v: 'cushion', label: '🛟 Подушка', icon: '🛟' },
  { v: 'sinking', label: '📅 Раз в год', icon: '📅' },
];
export const goalKind = (g) => (g?.kind === 'cushion' || g?.kind === 'sinking' ? g.kind : 'goal');
export const cushionGoal = () => store.goals().find((g) => g.kind === 'cushion') || null;
export const envelopes = () => store.goals().filter((g) => g.kind === 'sinking' && !g.done)
  .sort((a, b) => (a.due || '9999').localeCompare(b.due || '9999'));

/** Сколько положили в цель за месяц (отложили минус сняли). */
export const depositedIn = (goalId, mk) => sum(store.txInMonth(mk).filter((t) => t.type === 'goal' && t.goalId === goalId), (t) => t.amount);

/** Подушка безопасности: на сколько месяцев обязательных трат её хватит (хорошо — 3–6). */
export function cushionState() {
  const goal = cushionGoal();
  const ess = essentialsPerMonth();
  const saved = goal ? store.goalSaved(goal) : 0;
  const months = ess.value > 0 ? Math.round((saved / ess.value) * 10) / 10 : null;
  const level = months == null ? 'unknown' : months >= 6 ? 'great' : months >= 3 ? 'ok' : months >= 1 ? 'low' : 'none';
  return { goal, saved, essentials: ess.value, estimate: ess.estimate, months, level, target3: round(ess.value * 3), target6: round(ess.value * 6) };
}

/** Цель со сроком или конверт: сколько откладывать в месяц, чтобы успеть, и сколько ещё нужно в этом месяце. */
export function goalPlan(g, at = today()) {
  const saved = store.goalSaved(g);
  const target = g.target || 0;
  const due = (g.kind === 'sinking' ? g.due : g.deadline) || '';
  const left = Math.max(0, round(target - saved));
  if (!due) return { saved, target, left, due: '', perMonth: null, needNow: 0, ready: left <= 0 };
  const monthsLeft = monthsUntil(due, at);
  const thisMonth = depositedIn(g.id, at.slice(0, 7));
  // план на месяц считаем от того, что было в начале месяца — иначе он «тает» после каждого взноса
  const planMonth = Math.max(0, (target - (saved - thisMonth)) / monthsLeft);
  return {
    saved, target, left, due, monthsLeft, thisMonth,
    perMonth: round(left / monthsLeft),
    needNow: Math.max(0, round(planMonth - thisMonth)),
    daysLeft: days(at, due), ready: left <= 0, overdue: due < at && left > 0,
  };
}

/** Последний кошелёк, с которого откладывали в цель. */
const goalWallet = (goalId) => store.list('transactions').filter((t) => t.type === 'goal' && t.goalId === goalId && t.amount > 0)
  .sort((a, b) => b.date.localeCompare(a.date))[0]?.wallet;

/** Заплатить из конверта: деньги из него становятся тратой (если не хватает — остальное из кошелька).
 *  Ежегодный конверт переезжает на следующий год, разовый — закрывается. */
export function spendFromEnvelope(g, amount, { date = today(), person = store.me(), wallet } = {}) {
  const saved = store.goalSaved(g);
  const take = Math.min(Math.max(0, saved), amount);
  const w = wallet || goalWallet(g.id) || store.defaultWallet(person);
  if (take > 0) store.put('transactions', { type: 'goal', goalId: g.id, amount: -round(take), wallet: w, person, date, note: `📅 ${g.name}`, createdAt: Date.now() });
  const catId = g.categoryId && store.get('categories', g.categoryId) ? g.categoryId : store.categoryId('expense', 'Другое');
  const tx = store.put('transactions', {
    type: 'expense', amount: round(amount), categoryId: catId, person, wallet: w, scope: store.get('categories', catId)?.scope || 'shared',
    date, note: g.name, envelopeId: g.id, createdAt: Date.now() + 1,
  });
  if (g.repeat === 'yearly' && g.due) store.put('goals', { ...g, due: addYears(g.due, 1) });
  else store.put('goals', { ...g, done: true });
  return tx;
}

// ---------- Распределение зарплаты («сначала заплати себе») ----------

/** Предложение, как распределить пришедшие деньги: карманные до лимита, подушка, конверты, цели со сроком.
 *  Что не распределено — остаётся в общем котле на общие и обязательные траты. */
export function salaryPlan(person, amount, { mk = monthKey() } = {}) {
  const s = store.shared();
  const lines = [];
  const ps = store.pocketState(person, mk);
  if (ps.limit) {
    lines.push({ key: 'pocket', kind: 'pocket', person, icon: '🎈', label: `Карманные · ${store.personName(person)}`,
      amount: Math.max(0, round(ps.limit - ps.spent - ps.balance)), note: 'до лимита на месяц' });
  }
  const cs = cushionState();
  if (cs.goal) {
    const left = Math.max(0, (cs.goal.target || cs.target3) - cs.saved);
    if (left > 0) {
      lines.push({ key: 'g:' + cs.goal.id, kind: 'goal', goalId: cs.goal.id, icon: cs.goal.icon || '🛟', label: cs.goal.name,
        amount: Math.min(round(left), roundUp10((amount * s.cushionPct) / 100)), note: `${s.cushionPct}% от суммы${cs.months != null ? ` · сейчас ${String(cs.months).replace('.', ',')} мес.` : ''}` });
    }
  }
  for (const g of store.goals()) {
    if (g.done || goalKind(g) === 'cushion') continue;
    const p = goalPlan(g);
    if (!p.due || p.ready || p.needNow <= 0) continue;
    lines.push({ key: 'g:' + g.id, kind: 'goal', goalId: g.id, icon: g.icon || (g.kind === 'sinking' ? '📅' : '🎯'), label: g.name,
      amount: Math.ceil(p.needNow), note: `к ${shortDate(p.due)} · по ${money(Math.ceil(p.perMonth), { compact: true })} в месяц` });
  }
  const planned = sum(lines, (l) => l.amount);
  return {
    amount, lines, free: round(amount - planned),
    rule: { needs: round(amount * 0.5), wants: round(amount * 0.3), savings: round(amount * 0.2) },
  };
}

/** Провести распределение: пополнить карманные, отложить в цели, отдать долги.
 *  lines — строки плана с итоговыми суммами; в closed попадут id долгов, которые этим закрылись. */
export function applySalaryPlan(person, lines, { wallet = store.defaultWallet(person), date = today(), salaryTx = null, closed = [] } = {}) {
  let done = 0;
  for (const l of lines) {
    if (!(l.amount > 0)) continue;
    if (l.kind === 'pocket') {
      store.put('transactions', { type: 'transfer', pocket: true, amount: round(l.amount), from: store.POT, to: store.defaultWallet(l.person || person), person: l.person || person, date, note: '🎈 На карманные', createdAt: Date.now() + done });
    } else if (l.kind === 'goal' && store.get('goals', l.goalId)) {
      store.put('transactions', { type: 'goal', goalId: l.goalId, amount: round(l.amount), wallet, person, date, note: '', createdAt: Date.now() + done });
    } else if (l.kind === 'debt' && store.get('loans', l.loanId)) {
      if (payDebt(store.get('loans', l.loanId), l.amount, { wallet, person, date, createdAt: Date.now() + done })) closed.push(l.loanId);
    } else continue;
    done++;
  }
  if (salaryTx) store.put('transactions', { ...salaryTx, planned: true });
  return done;
}

/** Зарплата, которую ещё не распределили (за последние 10 дней). */
export function unplannedSalary(person) {
  const from = addDays(today(), -10);
  return store.salaries(person).find((t) => t.date >= from && !t.planned) || null;
}

// ---------- Общие траты: кто сколько должен вносить ----------

/** Сколько каждый заплатил за общее и сколько составляет его честная доля (поровну или по доходу за 3 месяца). */
export function fairShares(mk = monthKey()) {
  const { people, potMode } = store.shared();
  const spent = store.sharedSpent(mk);
  const paid = store.potContributions(mk);
  const income = Object.fromEntries(people.map((p) => [p.id, sum([0, 1, 2], (i) => store.personIncome(p.id, shiftMonth(mk, -i)))]));
  const total = sum(people, (p) => income[p.id]);
  const mode = potMode === 'income' && total > 0 ? 'income' : 'equal';
  const share = (id) => (mode === 'income' ? income[id] / total : 1 / people.length);
  return {
    mode, wanted: potMode, spent: round(spent),
    people: people.map((p) => ({ id: p.id, name: p.name, paid: round(paid[p.id] || 0), share: share(p.id), fair: round(spent * share(p.id)), diff: round((paid[p.id] || 0) - spent * share(p.id)) })),
  };
}

// ---------- Цена в часах работы ----------

/** Сколько человек зарабатывает за час: из настроек или по доходам последних месяцев (168 рабочих часов в месяц). */
export function hourlyRate(person) {
  const set = store.shared().hourly[person];
  if (set > 0) return { rate: set, auto: false };
  const mk = monthKey();
  const vals = [1, 2, 3].map((i) => store.personIncome(person, shiftMonth(mk, -i))).filter((v) => v > 0);
  if (!vals.length) return null;
  return { rate: round(sum(vals) / vals.length / 168), auto: true };
}

/** «Это ≈ 7 ч работы». */
export function workTime(amount, person = store.me()) {
  const r = hourlyRate(person);
  if (!r || !(r.rate > 0) || !(amount > 0)) return null;
  const h = amount / r.rate;
  let text;
  if (h < 1) text = `${Math.max(1, Math.round(h * 60))} мин`;
  else if (h < 10) text = `${String(Math.round(h * 2) / 2).replace('.', ',')} ч`;
  else if (h <= 40) text = `${Math.round(h)} ч`;
  else { const d = Math.round(h / 8); text = `${d} ${plural(d, 'рабочий день', 'рабочих дня', 'рабочих дней')}`; }
  return { hours: h, text, auto: r.auto };
}

// ---------- «Можно ли купить?» ----------

/** Хватит ли денег на покупку — по карманным (личная) или по котлу до следующей зарплаты (общая).
 *  verdict: ok — можно спокойно, tight — впритык, no — лучше подождать. */
export function canBuy({ amount, scope = 'personal', person = store.me() }) {
  const t = today();
  const mk = monthKey();
  const lines = [];
  let verdict, after, waitDate = null;
  if (!(amount > 0)) return null;

  if (scope === 'personal') {
    const ps = store.pocketState(person, mk);
    const daysLeft = daysInMonth(mk) - Number(t.slice(8)) + 1;
    const end = `${mk}-${String(daysInMonth(mk)).padStart(2, '0')}`;
    const reserved = sum(upcomingEvents(daysLeft).filter((e) => e.amount < 0 && e.scope === 'personal' && e.person === person && e.date <= end), (e) => -e.amount);
    const free = round(ps.canSpend - reserved);
    after = round(free - amount);
    lines.push(`На карманных можно потратить ещё ${money(Math.max(0, ps.canSpend))}${ps.limit && ps.blockedBy === 'limit' ? ' (столько осталось до лимита)' : ''}.`);
    if (reserved > 0) lines.push(`До конца месяца ещё спишется ${money(reserved)} личных регулярных платежей.`);
    const base = ps.limit || Math.max(ps.balance + ps.spent, 1);
    verdict = after < 0 ? 'no' : after < Math.max(50, base * 0.15) ? 'tight' : 'ok';
    if (after >= 0) lines.push(`После покупки останется ${money(after)} — это ≈ ${money(after / daysLeft, { compact: true })} в день до конца месяца.`);
    else {
      waitDate = toISODate(new Date(Number(mk.slice(0, 4)), Number(mk.slice(5, 7)), 1));
      lines.push(`Не хватает ${money(-after)}. ${ps.blockedBy === 'limit' && ps.limit ? `Новый лимит — с ${shortDate(waitDate)}.` : 'Можно пополнить карманные или подождать.'}`);
    }
  } else {
    const pot = store.potBalance();
    const evs = upcomingEvents(45);
    const salary = evs.find((e) => e.kind === 'salary' && e.amount > 0);
    const until = salary ? salary.date : addDays(t, 30);
    const d = Math.max(1, days(t, until));
    const outflows = sum(evs.filter((e) => e.amount < 0 && e.date <= until), (e) => -e.amount);
    const burn = dailyBurn() * d;
    const free = round(pot - outflows - burn);
    after = round(free - amount);
    lines.push(`На всех счетах ${money(pot)}. До ${salary ? `зарплаты (${shortDate(until)})` : shortDate(until)} ещё платежи ${money(outflows, { compact: true })} и обычные траты ≈ ${money(burn, { compact: true })}.`);
    verdict = after < 0 ? 'no' : after < Math.max(200, burn * 0.25) ? 'tight' : 'ok';
    if (after >= 0) lines.push(`После покупки останется запас ≈ ${money(after, { compact: true })}.`);
    else {
      waitDate = salary ? until : null;
      lines.push(`Не хватит ≈ ${money(-after, { compact: true })}${salary ? ` — лучше после зарплаты ${shortDate(until)}` : ''}.`);
    }
  }
  const coolOff = store.shared().coolOff;
  return { verdict, after, lines, waitDate, hours: workTime(amount, person), coolOff: coolOff > 0 && amount >= coolOff };
}

// ---------- Неделя: итоги для «денежного свидания» ----------

/** Понедельник недели, в которую попадает дата. */
export function weekStart(iso = today()) {
  const d = parseDate(iso);
  d.setDate(d.getDate() - ((d.getDay() + 6) % 7));
  return toISODate(d);
}

export function weekSummary(start = weekStart()) {
  const end = addDays(start, 6);
  const prevStart = addDays(start, -7);
  const range = (a, b) => store.list('transactions').filter((t) => t.date >= a && t.date <= b);
  const txs = range(start, end);
  const exp = txs.filter((t) => t.type === 'expense');
  // неделя ещё идёт — сравниваем с теми же днями прошлой (пн–ср с пн–ср), а не со всей неделей
  const partial = end > today();
  const prevEnd = partial ? addDays(today(), -7) : addDays(start, -1);
  const prevExp = range(prevStart, prevEnd).filter((t) => t.type === 'expense');
  const { people } = store.shared();
  // для сравнения недель — только «гибкие» траты: аренда и кредиты раз в месяц раздули бы проценты
  const flex = (t) => !store.isBillLike(t);
  return {
    start, end, partial,
    flex: round(sum(exp.filter(flex), (t) => t.amount)),
    prevFlex: round(sum(prevExp.filter(flex), (t) => t.amount)),
    expense: round(sum(exp, (t) => t.amount)),
    prevExpense: round(sum(prevExp, (t) => t.amount)),
    income: round(sum(txs.filter((t) => t.type === 'income'), (t) => t.amount)),
    shared: round(sum(exp.filter((t) => store.scopeOf(t) === 'shared'), (t) => t.amount)),
    personal: people.map((p) => ({ id: p.id, name: p.name, amount: round(sum(exp.filter((t) => t.person === p.id && store.scopeOf(t) === 'personal'), (t) => t.amount)) })),
    byCategory: store.byCategory(exp).slice(0, 5),
    biggest: [...exp].sort((a, b) => b.amount - a.amount)[0] || null,
    count: exp.length,
  };
}

export const weekDone = (start = weekStart()) => store.get('shared', 'week_' + start);

/** Сколько недель подряд провели «денежное свидание». */
export function weekStreak(start = weekStart()) {
  let k = weekDone(start) ? start : addDays(start, -7);
  let n = 0;
  while (weekDone(k) && n < 520) { n++; k = addDays(k, -7); }
  return n;
}

// ---------- Капитал ----------

/** Капитал на конец каждого месяца: деньги в кошельках + отложенное − долги по кредитам. */
export const netWorthSeries = (n = 12) => store.cached(`networth:${monthKey()}:${n}`, () => {
  const all = store.list('transactions');
  if (!all.length) return [];
  const delta = new Map();
  const add = (k, v) => delta.set(k, (delta.get(k) || 0) + v);
  let first = monthKey();
  let setAside = 0;
  for (const t of all) {
    const k = t.date?.slice(0, 7);
    if (!k) continue;
    if (k < first) first = k;
    if (t.type === 'income' || t.type === 'adjust') add(k, t.amount);
    else if (t.type === 'expense') add(k, -t.amount);
    else if (t.type === 'goal') setAside += t.amount; // отложенное — тоже наши деньги, просто не в кошельке
  }
  for (const g of store.list('goals')) {
    if (!g.initial) continue;
    setAside += g.initial;
    const k = g.createdAt ? monthKey(new Date(g.createdAt)) : first;
    add(k < first ? first : k, g.initial);
  }
  const assetsNow = store.potBalance() + setAside;
  const end = monthKey();
  const months = [];
  for (let k = end, i = 0; i < n && k >= first; i++, k = shiftMonth(k, -1)) months.unshift(k);
  const loans = store.loans();
  const pays = store.loanPayments();
  return months.map((k) => {
    let after = 0;
    for (const [m, v] of delta) if (m > k) after += v;
    const endDate = `${k}-${String(daysInMonth(k)).padStart(2, '0')}`;
    const debt = sum(loans, (l) => Math.max(0, (l.total || 0) - (l.paidBefore || 0)
      - sum((pays.get(l.id) || []).filter((t) => t.type === 'expense' && t.date <= endDate), (t) => t.amount)));
    const assets = round(assetsNow - after);
    return { mk: k, assets, debt: round(debt), value: round(assets - debt) };
  });
});
