// «Разбор месяца от ИИ»: приложение собирает сводку по суммам (без комментариев к операциям)
// и отправляет на свой сервер (Cloudflare Worker, бесплатная модель Workers AI — см. папку ai-server).
// Ответ сохраняется в общих данных семьи, поэтому второй телефон видит тот же разбор без нового запроса.

import * as store from './store.js';
import { monthKey, shiftMonth, daysInMonth, hash, today } from './utils.js';
import { weekSummary, goalPlan, cushionState, goalKind } from './plan.js';
import { upcomingEvents } from './extras.js';
import { incomeFor } from './income.js';

const ENDPOINT = 'https://budget-ai.aalimhul.workers.dev/review';
const round = (n) => Math.round(n);

export function buildSummary(mk = monthKey()) {
  const all = store.list('transactions');
  const { people, pocket, potTarget } = store.shared();
  const name = (id) => store.personName(id);
  const months = [shiftMonth(mk, -2), shiftMonth(mk, -1), mk].map((k) => {
    const txs = store.inMonth(all, k);
    const t = store.totals(txs);
    const byCategory = {};
    for (const c of store.byCategory(txs, 'expense')) byCategory[c.cat.name] = round(c.total);
    // доходы на этот месяц по людям и источникам (зарплата 30-го — уже на следующий месяц)
    const incomeByPerson = {};
    for (const x of incomeFor(k)) {
      const who = (incomeByPerson[name(x.person)] ||= {});
      const src = store.get('categories', x.categoryId)?.name || 'Доход';
      who[src] = round((who[src] || 0) + x.amount);
    }
    return {
      month: k, income: round(t.income), expense: round(t.expense), byCategory, incomeByPerson,
      sharedExpense: round(store.sharedSpent(k)),
      personal: Object.fromEntries(people.map((p) => [name(p.id), round(store.pocketSpent(p.id, k))])),
    };
  }).filter((m) => m.income || m.expense);
  const contrib = store.potContributions(mk);
  const now = new Date();
  return {
    today: now.toISOString().slice(0, 10),
    dayOfMonth: mk === monthKey() ? now.getDate() : daysInMonth(mk),
    daysInMonth: daysInMonth(mk),
    people: people.map((p) => p.name),
    months,
    pocket: Object.fromEntries(people.map((p) => [name(p.id), { allowance: round(pocket[p.id] || 0), carriedOver: round(store.pocketCarry(p.id, mk)), spent: round(store.pocketSpent(p.id, mk)) }])),
    pot: {
      balance: round(store.potBalance()), // сумма всех кошельков
      contributions: Object.fromEntries(people.map((p) => [name(p.id), { paid: round(contrib[p.id] || 0), target: round(potTarget[p.id] || 0) }])),
    },
    loans: store.loans().map((l) => { const st = store.loanState(l); return { name: l.name, left: round(st.left), monthly: round(l.monthly), paymentsLeft: st.payments }; }),
    goals: store.goals().map((g) => ({ name: g.name, saved: round(store.goalSaved(g)), target: round(g.target) })),
    smokeFree: store.smokeStats() ? { days: store.smokeStats().days, saved: round(store.smokeStats().saved) } : null,
  };
}

export const savedReview = (mk = monthKey()) => store.get('shared', 'ai_' + mk);

async function ask(summary) {
  // Сам код семьи не отправляем — только его отпечаток
  const family = 'h_' + hash(store.getLocal('familyId') || store.getLocal('deviceId') || 'local') + hash(String(store.getLocal('deviceId')));
  const res = await fetch(ENDPOINT, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ family, summary }),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok || !data.text) throw new Error(data.error || `Ошибка ${res.status}`);
  return data;
}

export async function requestReview(mk = monthKey()) {
  const data = await ask(buildSummary(mk));
  return store.put('shared', { id: 'ai_' + mk, text: data.text, at: Date.now(), model: data.model });
}

// ---------- Итоги недели (для «денежного свидания») ----------

/** Сводка недели: траты по категориям и людям, карманные, что впереди, цели. Без комментариев к операциям. */
export function buildWeekSummary(start) {
  const s = weekSummary(start);
  const { people } = store.shared();
  const mk = monthKey();
  const name = (id) => store.personName(id);
  const cs = cushionState();
  const t = today();
  return {
    period: 'week',
    today: t,
    people: people.map((p) => p.name),
    week: {
      from: s.start, to: s.end, expense: round(s.expense), previousWeekExpense: round(s.prevExpense), ...(s.partial ? { weekNotFinished: true } : {}), income: round(s.income),
      sharedExpense: round(s.shared), operations: s.count,
      personal: Object.fromEntries(s.personal.map((p) => [p.name, round(p.amount)])),
      byCategory: Object.fromEntries(s.byCategory.map((c) => [c.cat.name, round(c.total)])),
      biggest: s.biggest ? { category: store.categoryOf(s.biggest).name, amount: round(s.biggest.amount) } : null,
    },
    pocket: Object.fromEntries(people.map((p) => {
      const ps = store.pocketState(p.id, mk);
      return [name(p.id), { limit: round(ps.limit), spentThisMonth: round(ps.spent), canStillSpend: round(ps.canSpend) }];
    })),
    upcoming: upcomingEvents(10).filter((e) => e.kind !== 'salary' && e.amount < 0).slice(0, 10)
      .map((e) => ({ name: String(e.label || 'платёж').slice(0, 40), amount: round(-e.amount), date: e.date })),
    goals: store.goals().filter((g) => !g.done).slice(0, 8).map((g) => {
      const p = goalPlan(g);
      return { name: String(g.name).slice(0, 40), kind: goalKind(g), saved: round(p.saved), target: round(p.target), perMonth: p.perMonth == null ? null : round(p.perMonth), due: p.due || null };
    }),
    cushionMonths: cs.months,
  };
}

export const savedWeekReview = (start) => store.get('shared', 'ai_w_' + start);

export async function requestWeekReview(start) {
  const data = await ask(buildWeekSummary(start));
  return store.put('shared', { id: 'ai_w_' + start, text: data.text, at: Date.now(), model: data.model });
}
