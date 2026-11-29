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
    id: 'work_' + store.me(), person: store.me(), at: Date.now(), v: 2,
    periods: data.periods.map((p) => ({
      from: p.from, to: p.to, second: !!p.second, points: p.points, machines: p.machines,
      pointsMoney: p.pointsMoney ?? p.amount, machinesMoney: p.machinesMoney ?? 0, amount: p.amount, received: p.received, finished: p.finished,
    })),
  });
}

/** Обновить суммы, если код есть и данные старше 3 часов. Ошибки молча пропускаем. */
export async function refreshWork() {
  const code = workCode();
  const d = workData();
  // v: 2 — суммы по правилам «Учёта работы» (Жабки за весь месяц во второй половине); старые данные перезапрашиваем сразу
  if (!code || !navigator.onLine || (d && d.v === 2 && Date.now() - d.at < FRESH_MS)) return;
  try { await fetchPayout(code); } catch (e) { console.warn('Учёт работы:', e.message); }
}

/** Ожидаемая сумма по периоду: законченный — как есть, текущий — с прикидкой до конца.
 *  Точки досчитываем по дням периода, Жабки (во второй половине — за весь месяц) — по дням месяца. */
export function periodExpected(p) {
  if (!p) return 0;
  if (p.finished || p.received != null) return p.received ?? p.amount;
  const now = parseDate(today());
  const share = (fromIso, toIso) => {
    const from = parseDate(fromIso), to = parseDate(toIso);
    const total = Math.round((to - from) / 864e5) + 1;
    const passed = Math.max(1, Math.min(total, Math.round((now - from) / 864e5) + 1));
    return total / passed;
  };
  const points = (p.pointsMoney ?? p.amount) * share(p.from, p.to);
  const machines = p.second ? (p.machinesMoney || 0) * share(p.from.slice(0, 8) + '01', p.to) : 0;
  return Math.round(points + machines);
}

/** Сколько придёт в окно выплаты, начинающееся в fromIso: за последний период, закончившийся до этого окна. */
export function expectedForWindow(person, fromIso) {
  const d = workData(person);
  if (!d?.periods?.length) return null;
  // Зарплата приходит примерно через 10–15 дней после конца периода: берём период, закончившийся не раньше чем за 17 дней до окна
  const p = d.periods.filter((x) => x.to < fromIso && (parseDate(fromIso) - parseDate(x.to)) / 864e5 <= 17)
    .sort((a, b) => b.to.localeCompare(a.to))[0];
  if (p) return { amount: periodExpected(p), period: p, estimate: !p.finished };
  // Период ещё не начался — средняя по прошлым законченным периодам того же вида:
  // в окно 1–15 приходит вторая половина (с Жабками за месяц), в окно 16–конец — первая (только точки)
  const wantSecond = Number(fromIso.slice(8)) <= 15;
  const all = d.periods.filter((x) => x.finished);
  const same = all.filter((x) => !!x.second === wantSecond);
  const done = same.length ? same : all;
  if (!done.length) return null;
  return { amount: Math.round(done.reduce((s, x) => s + (x.received ?? x.amount), 0) / done.length), period: null, estimate: true };
}
