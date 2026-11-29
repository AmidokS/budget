// Связка с приложением «Учёт работы»: сколько заплатят за периоды 1–15 и 16–конец месяца.
// Код доступа хранится только на этом телефоне. В общие данные семьи попадают лишь суммы по периодам,
// чтобы прогноз и ожидаемая зарплата были видны на обоих телефонах.

import * as store from './store.js';
import { today, parseDate } from './utils.js';

const ENDPOINT = 'https://ewidencja.aalimhul.workers.dev/payout';
const FRESH_MS = 3 * 3600e3;

export const workCode = () => store.getLocal('workCode') || '';
export const workData = (person = store.me()) => store.get('shared', 'work_' + person);

export async function fetchPayout(code = workCode()) {
  const res = await fetch(ENDPOINT, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ code, today: today() }),
  });
  const data = await res.json().catch(() => ({}));
  if (!data.ok) {
    const why = { invalid: 'Код не подходит. Нужен ваш личный код владельца («Это мой код»).', too_many: 'Слишком много попыток, попробуйте через час.', disabled: 'Код отключён.' };
    throw new Error(why[data.reason] || `Ошибка ${res.status}`);
  }
  return store.put('shared', {
    id: 'work_' + store.me(), person: store.me(), at: Date.now(),
    periods: data.periods.map((p) => ({ from: p.from, to: p.to, points: p.points, machines: p.machines, amount: p.amount, received: p.received, finished: p.finished })),
  });
}

/** Обновить суммы, если код есть и данные старше 3 часов. Ошибки молча пропускаем. */
export async function refreshWork() {
  const code = workCode();
  const d = workData();
  if (!code || !navigator.onLine || (d && Date.now() - d.at < FRESH_MS)) return;
  try { await fetchPayout(code); } catch (e) { console.warn('Учёт работы:', e.message); }
}

/** Ожидаемая сумма по периоду: законченный — как есть, текущий — с прикидкой до конца периода. */
export function periodExpected(p) {
  if (!p) return 0;
  if (p.finished || p.received != null) return p.received ?? p.amount;
  const from = parseDate(p.from), to = parseDate(p.to), now = parseDate(today());
  const total = Math.round((to - from) / 864e5) + 1;
  const passed = Math.max(1, Math.min(total, Math.round((now - from) / 864e5) + 1));
  return Math.round((p.amount / passed) * total);
}

/** Сколько придёт в окно выплаты, начинающееся в fromIso: за последний период, закончившийся до этого окна. */
export function expectedForWindow(person, fromIso) {
  const d = workData(person);
  if (!d?.periods?.length) return null;
  // Зарплата приходит примерно через 10–15 дней после конца периода: берём период, закончившийся не раньше чем за 17 дней до окна
  const p = d.periods.filter((x) => x.to < fromIso && (parseDate(fromIso) - parseDate(x.to)) / 864e5 <= 17)
    .sort((a, b) => b.to.localeCompare(a.to))[0];
  if (p) return { amount: periodExpected(p), period: p, estimate: !p.finished };
  // Период ещё не начался — средняя по прошлым законченным периодам
  const done = d.periods.filter((x) => x.finished);
  if (!done.length) return null;
  return { amount: Math.round(done.reduce((s, x) => s + (x.received ?? x.amount), 0) / done.length), period: null, estimate: true };
}
