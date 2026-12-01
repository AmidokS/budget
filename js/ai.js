// «Разбор месяца от ИИ»: приложение собирает сводку по суммам (без комментариев к операциям)
// и отправляет на свой сервер (Cloudflare Worker, бесплатная модель Workers AI — см. папку ai-server).
// Ответ сохраняется в общих данных семьи, поэтому второй телефон видит тот же разбор без нового запроса.

import * as store from './store.js';
import { monthKey, shiftMonth, daysInMonth, hash } from './utils.js';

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
    return {
      month: k, income: round(t.income), expense: round(t.expense), byCategory,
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

export async function requestReview(mk = monthKey()) {
  // Сам код семьи не отправляем — только его отпечаток
  const family = 'h_' + hash(store.getLocal('familyId') || store.getLocal('deviceId') || 'local') + hash(String(store.getLocal('deviceId')));
  const res = await fetch(ENDPOINT, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ family, summary: buildSummary(mk) }),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok || !data.text) throw new Error(data.error || `Ошибка ${res.status}`);
  return store.put('shared', { id: 'ai_' + mk, text: data.text, at: Date.now(), model: data.model });
}
