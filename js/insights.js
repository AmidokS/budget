// Разбор месяца по правилам: сравнивает с прошлым месяцем и хвалит или предупреждает.
// Работает без интернета и бесплатно. Каждая подсказка: { tone: 'good'|'warn'|'info', icon, text, sub }.

import * as store from './store.js';
import { money, monthKey, shiftMonth, daysInMonth, monthTitle, plural } from './utils.js';

const pctChange = (a, b) => (b > 0 ? Math.round(((a - b) / b) * 100) : null);

export function insights(person = store.me()) {
  const out = [];
  const now = new Date();
  const mk = monthKey(now);
  const prevK = shiftMonth(mk, -1);
  const day = now.getDate();
  const dim = daysInMonth(mk);
  const elapsed = day / dim;
  const all = store.list('transactions');
  const name = store.personName(person);
  const { pocket, potTarget, people } = store.shared();

  // 0. Скоро повод у второго человека — подсказка подарка из его списка желаний
  const pid = people.find((p) => p.id !== person)?.id;
  const nowIso = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
  for (const w of store.wishes(pid)) {
    if (w.done || !w.occasionDate || w.reservedBy === person) continue;
    const d = new Date(w.occasionDate + 'T00:00:00');
    if (w.occasion && w.occasion !== 'other') { d.setFullYear(now.getFullYear()); if (d < new Date(nowIso + 'T00:00:00')) d.setFullYear(now.getFullYear() + 1); }
    const days = Math.round((d - new Date(nowIso + 'T00:00:00')) / 864e5);
    if (days >= 0 && days <= 14) {
      out.push({ tone: 'warn', icon: '🎁', text: `${days === 0 ? 'Сегодня' : `Через ${days} ${plural(days, 'день', 'дня', 'дней')}`} у ${store.personName(pid)} повод — в списке желаний есть «${w.name}»${w.price ? ` (≈ ${money(w.price, { compact: true })})` : ''}.`, sub: 'Откройте «Желания» и отметьте «🤫 Дарю я»' });
      break;
    }
  }

  // 1. Карманные: темп трат
  const allowance = store.pocketAvailable(person, mk);
  if (allowance > 0) {
    const spent = store.pocketSpent(person, mk);
    const p = spent / allowance;
    if (p > 1) out.push({ tone: 'warn', icon: '🎈', text: `Карманные на ${monthTitle(mk).toLowerCase()} закончились: потрачено ${money(spent)} из ${money(allowance)}.`, sub: 'Личные траты сверх карманных' });
    else if (p > elapsed + 0.2 && day > 3) out.push({ tone: 'warn', icon: '🎈', text: `Карманные уходят быстро: потрачено ${Math.round(p * 100)}%, а прошло ${Math.round(elapsed * 100)}% месяца.`, sub: `Чтобы хватило, тратьте не больше ${money((allowance - spent) / Math.max(1, dim - day + 1), { compact: true })} в день` });
    else if (day >= 20 && spent > 0 && p < elapsed - 0.15) out.push({ tone: 'good', icon: '🎈', text: `Карманные под контролем: потрачено ${Math.round(p * 100)}%, а месяц почти прошёл. Молодец!`, sub: `Осталось ${money(allowance - spent)}` });
  }

  // 2. Категории: этот месяц к тому же периоду прошлого
  const byCat = (txs) => {
    const m = new Map();
    for (const t of txs) if (t.type === 'expense') m.set(t.categoryId, (m.get(t.categoryId) || 0) + t.amount);
    return m;
  };
  const prevDay = Math.min(day, daysInMonth(prevK));
  const curM = byCat(all.filter((t) => t.date?.startsWith(mk)));
  const prevSame = byCat(all.filter((t) => t.date?.startsWith(prevK) && Number(t.date.slice(8, 10)) <= prevDay));
  const changes = [];
  for (const [cid, prev] of prevSame) {
    if (prev < 80) continue;
    const cur = curM.get(cid) || 0;
    const ch = pctChange(cur, prev);
    if (ch !== null) changes.push({ cid, cur, prev, ch });
  }
  changes.sort((a, b) => Math.abs(b.ch) * b.prev - Math.abs(a.ch) * a.prev);
  for (const c of changes.slice(0, 3)) {
    const cat = store.get('categories', c.cid);
    if (!cat) continue;
    if (c.ch >= 25) out.push({ tone: 'warn', icon: cat.icon, text: `${cat.name}: на ${c.ch}% больше, чем к этому же дню прошлого месяца.`, sub: `${money(c.cur, { compact: true })} против ${money(c.prev, { compact: true })}` });
    else if (c.ch <= -15) out.push({ tone: 'good', icon: cat.icon, text: `${cat.name}: на ${-c.ch}% меньше, чем в прошлом месяце. Так держать!`, sub: `${money(c.cur, { compact: true })} против ${money(c.prev, { compact: true })}` });
  }

  // 3. Итог прошлого месяца — первые дни нового месяца
  if (day <= 5) {
    const p = store.totals(all.filter((t) => t.date?.startsWith(prevK)));
    const pp = store.totals(all.filter((t) => t.date?.startsWith(shiftMonth(prevK, -1))));
    if (p.income || p.expense) {
      const ch = pctChange(p.expense, pp.expense);
      out.push({
        tone: p.net >= 0 ? 'good' : 'warn', icon: '📅',
        text: `${monthTitle(prevK)}: доходы ${money(p.income, { compact: true })}, расходы ${money(p.expense, { compact: true })}${ch !== null ? ` (${ch > 0 ? '+' : ''}${ch}% к месяцу до этого)` : ''}.`,
        sub: p.net >= 0 ? `Осталось ${money(p.net, { compact: true })} — отличный повод пополнить цели` : `Расходы превысили доходы на ${money(-p.net, { compact: true })}`,
      });
    }
  }

  // 4. Общий котёл: взносы
  const contrib = store.potContributions(mk);
  const mine = contrib[person] || 0, target = potTarget[person] || 0;
  if (target > 0 && day >= 16 && mine < target * 0.5) out.push({ tone: 'warn', icon: '🫙', text: `${name}, в котёл внесено ${money(mine, { compact: true })} из ${money(target, { compact: true })}.`, sub: 'Не забудьте перевести свою часть' });
  const potBal = store.walletBalance(store.POT);
  if (potBal < 0) out.push({ tone: 'warn', icon: '🫙', text: `В общем котле минус ${money(-potBal, { compact: true })}.`, sub: 'Общие траты больше, чем вы туда внесли' });
  if (people.every((p) => (contrib[p.id] || 0) >= (potTarget[p.id] || 0)) && people.some((p) => potTarget[p.id] > 0)) {
    out.push({ tone: 'good', icon: '🫙', text: 'Оба внесли свою часть в общий котёл. Красота!', sub: monthTitle(mk) });
  }

  // 5. Зарплата
  const pd = store.payday(person);
  if (pd?.now) out.push({ tone: 'info', icon: '💼', text: `Зарплата ожидается ${pd.from.slice(8)}–${pd.to.slice(8)}. Когда придёт — добавьте её, чтобы план месяца сошёлся.`, sub: 'Зарплата' });

  // 6. Кредиты: платёж в ближайшие 3 дня
  for (const l of store.loans()) {
    const st = store.loanState(l);
    if (st.done) continue;
    const days = Math.round((new Date(st.next) - new Date(now.toDateString())) / 864e5);
    if (days >= 0 && days <= 3) out.push({ tone: 'info', icon: '🏦', text: `${days === 0 ? 'Сегодня' : `Через ${days} ${plural(days, 'день', 'дня', 'дней')}`} платёж по кредиту «${l.name}»: ${money(l.monthly, { compact: true })}.`, sub: `Осталось ${st.payments} ${plural(st.payments, 'платёж', 'платежа', 'платежей')}` });
  }

  // 7. Без сигарет
  const sm = store.smokeStats();
  if (sm && sm.days > 0) {
    const milestone = [7, 14, 30, 60, 90, 180, 365].find((m) => sm.days >= m && sm.days < m + 3);
    out.push({ tone: 'good', icon: '🚭', text: milestone ? `${sm.days} ${plural(sm.days, 'день', 'дня', 'дней')} без сигарет! Вы сэкономили ${money(sm.saved, { compact: true })}.` : `Без сигарет ${sm.days} ${plural(sm.days, 'день', 'дня', 'дней')} — это уже ${money(sm.saved, { compact: true })} в карманных.`, sub: 'Так держать' });
  }

  // 8. Крупная трата
  const exp = all.filter((t) => t.type === 'expense' && t.date?.startsWith(mk));
  if (exp.length >= 5) {
    const avg = exp.reduce((s, t) => s + t.amount, 0) / exp.length;
    const big = [...exp].sort((a, b) => b.amount - a.amount)[0];
    if (big && big.amount > avg * 5 && big.amount > 200 && !big.loanId && !big.recurringId) {
      out.push({ tone: 'info', icon: store.categoryOf(big).icon, text: `Самая крупная трата месяца — ${money(big.amount, { compact: true })} (${store.categoryOf(big).name}).`, sub: big.note || '' });
    }
  }

  const order = { warn: 0, good: 1, info: 2 };
  return out.sort((a, b) => order[a.tone] - order[b.tone]);
}


/** Одна подсказка для главного экрана: сначала предупреждение, иначе похвала. */
export const topInsight = (person) => insights(person)[0] || null;
