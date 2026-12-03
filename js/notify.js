// Напоминания на телефоне (Android-приложение): платежи накануне, зарплата, конверты на редкие траты,
// поводы для подарков, «48 часов прошли», денежное свидание в воскресенье, новый месяц.
// Приложение само считает, что и когда напомнить, и отдаёт список Android — тот ставит будильники
// и показывает уведомления, даже когда приложение закрыто. Настройки — свои на каждом телефоне.

import * as store from './store.js';
import { upcomingEvents } from './extras.js';
import { envelopes, goalPlan } from './plan.js';
import { openTasks, taskWho } from './house.js';
import { pantry } from './pantry.js';
import { today, addDays, parseDate, toISODate, money, plural, shortDate, debounce } from './utils.js';

export const NOTIFY_TYPES = [
  { k: 'bills', label: '🏦 Платежи и кредиты', sub: 'накануне вечером' },
  { k: 'salary', label: '💼 Зарплата', sub: 'в первый день, когда может прийти' },
  { k: 'envelopes', label: '📅 Редкие траты', sub: 'за неделю до срока' },
  { k: 'gifts', label: '🎁 Поводы для подарков', sub: 'за неделю и накануне' },
  { k: 'wishes', label: '⏳ Желания «подумать 48 часов»', sub: 'когда время вышло' },
  { k: 'tasks', label: '✅ Дела и сроки', sub: 'утром в день дела; продукты — накануне конца срока' },
  { k: 'week', label: '☕ Денежное свидание', sub: 'в воскресенье в 19:00' },
  { k: 'month', label: '🗓 Новый месяц', sub: '1-го числа утром' },
];

/** Можно ли ставить напоминания на этом устройстве (Android-приложение новой версии). */
export const notifyAvailable = () => typeof window !== 'undefined' && !!window.AndroidApp?.setReminders;

export function notifySettings() {
  const s = store.getLocal('notify') || {};
  return { on: !!s.on, types: Object.fromEntries(NOTIFY_TYPES.map((t) => [t.k, s.types?.[t.k] !== false])) };
}
export function setNotifySettings(patch) {
  const cur = notifySettings();
  store.setLocal('notify', { ...cur, ...patch, types: { ...cur.types, ...(patch.types || {}) } });
}

const at = (iso, hh, mm = 0) => { const d = parseDate(iso); d.setHours(hh, mm, 0, 0); return d.getTime(); };
const short = (n) => money(n, { compact: true });

/** Все напоминания на ближайшие дни: [{ id, at (мс), title, text, url }]. */
export function buildReminders({ days = 35, now = Date.now(), types = notifySettings().types, person = store.me() } = {}) {
  const t = today();
  const end = addDays(t, days);
  const out = [];
  const add = (type, id, when, title, text, url = '#/home') => { if (types[type] !== false && when > now) out.push({ id: `${type}:${id}`, at: when, title, text, url }); };

  // Платежи: кредиты, регулярные списания от 50 zł (общие и свои) — накануне в 18:00
  if (types.bills !== false) {
    for (const e of upcomingEvents(days)) {
      if (e.kind === 'salary' || e.amount >= 0) continue;
      if (e.kind !== 'loan' && -e.amount < 50) continue;
      if (e.scope && e.scope !== 'shared' && e.person && e.person !== person) continue;
      const title = e.kind === 'loan' ? `🏦 Завтра платёж по кредиту` : `🔁 Завтра спишется ${e.label || 'регулярный платёж'}`;
      add('bills', `${e.kind}:${e.label}:${e.date}`, at(addDays(e.date, -1), 18), title,
        `${e.kind === 'loan' ? `«${e.label}» — ` : ''}${short(-e.amount)}. Проверьте, хватает ли на карте.`, '#/money');
    }
  }

  // Зарплата: утром в день выплаты, если за это окно ещё не внесена
  for (const w of store.shared().paydays.filter((x) => x.person === person)) {
    for (let m = 0; m <= 2; m++) {
      const base = parseDate(t);
      const { from, to } = store.payWindow(w, base.getFullYear(), base.getMonth() + m);
      if (from > end || to < t || store.windowReceived(person, from, to)) continue;
      add('salary', from, at(from < t ? t : from, 10), '💼 Скоро зарплата', 'Когда придёт — внесите её, и приложение предложит, как распределить.', '#/home');
    }
  }

  // Конверты на редкие траты: за неделю до срока
  for (const g of envelopes()) {
    if (!g.due || g.due > addDays(end, 7)) continue;
    const p = goalPlan(g);
    add('envelopes', `${g.id}:${g.due}`, at(addDays(g.due, -7), 10), `📅 Через неделю: ${g.name}`,
      p.left > 0 ? `В конверте ${short(p.saved)} из ${short(p.target)} — не хватает ${short(p.left)}.` : `В конверте всё собрано: ${short(p.saved)}.`, '#/money');
  }

  // Поводы второго человека (день рождения, годовщина…): за неделю и накануне
  const partner = store.partner();
  for (const w of store.wishes(partner)) {
    if (w.done || !w.occasionDate) continue;
    let d = w.occasionDate;
    if (w.occasion && w.occasion !== 'other') { d = `${t.slice(0, 4)}${d.slice(4)}`; if (d < t) d = `${Number(t.slice(0, 4)) + 1}${d.slice(4)}`; }
    if (d < t || d > end) continue;
    const who = store.personName(partner);
    add('gifts', `${w.id}:${d}:7`, at(addDays(d, -7), 10), `🎁 Через неделю повод у ${who}`, `В списке желаний: «${w.name}»${w.price ? ` · ≈ ${short(w.price)}` : ''}.`, '#/wishes');
    add('gifts', `${w.id}:${d}:1`, at(addDays(d, -1), 10), `🎁 Завтра повод у ${who}`, `«${w.name}» — подарок готов?`, '#/wishes');
  }

  // Свои желания, отложенные «подумать»: когда время вышло
  for (const w of store.wishes(person)) {
    if (w.done || !w.coolUntil) continue;
    add('wishes', `${w.id}:${w.coolUntil}`, w.coolUntil, '⏳ Время подумать вышло', `Всё ещё хочется «${w.name}»? Если да — покупайте спокойно.`, '#/wishes');
  }

  // Дела: утром в день дела (мои, по моей очереди или чьи угодно); со «напомнить заранее» — ещё и за столько дней
  for (const x of openTasks()) {
    const who = taskWho(x);
    if (who && who !== person) continue;
    // сам срок может быть дальше месяца, а «заранее» — уже скоро (паспорт через 40 дней, напомнить за 30)
    if (x.due <= end) add('tasks', `${x.id}:${x.due}`, at(x.due, 9), `${x.icon || '✅'} ${x.unit ? 'Сегодня' : 'Срок сегодня'}: ${x.name}`,
      x.who === 'turns' ? 'Сейчас ваша очередь.' : x.unit ? 'Сделали — отметьте в «Доме».' : 'Отметьте в «Доме», когда будет сделано.', '#/shop/tasks');
    if (x.warn > 0 && addDays(x.due, -x.warn) <= end) add('tasks', `${x.id}:${x.due}:w`, at(addDays(x.due, -x.warn), 10), `${x.icon || '📄'} Через ${x.warn} ${plural(x.warn, 'день', 'дня', 'дней')}: ${x.name}`,
      `Срок — ${shortDate(x.due)}. Самое время заняться.`, '#/shop/tasks');
  }

  // Запасы: срок годности выходит завтра (если ещё есть дома)
  for (const x of pantry()) {
    if (!x.expires || x.qty === 0 || x.expires > end) continue;
    add('tasks', `pan:${x.id}:${x.expires}`, at(addDays(x.expires, -1), 10), `⏳ Завтра выходит срок: ${x.name}`, 'Используйте в первую очередь — или отметьте в «Запасах», что закончилось.', '#/shop/pantry');
  }

  // Денежное свидание: каждое воскресенье в 19:00
  for (let d = t; d <= end; d = addDays(d, 1)) {
    if (parseDate(d).getDay() === 0) add('week', d, at(d, 19), '☕ Денежное свидание', '10 минут вдвоём: как прошла неделя и что впереди.', '#/money/week');
    if (d.endsWith('-01')) add('month', d, at(d, 10), '🗓 Новый месяц', 'Пополните карманные из котла и посмотрите итоги прошлого месяца.', '#/home');
  }

  return out.sort((a, b) => a.at - b.at).slice(0, 60);
}

/** Отдать список Android-приложению (оно заменит все старые напоминания новыми). */
export function scheduleReminders() {
  if (!notifyAvailable()) return 0;
  const s = notifySettings();
  const list = s.on ? buildReminders({ types: s.types }) : [];
  const json = JSON.stringify(list);
  if (json === lastSent) return list.length;
  lastSent = json;
  try { window.AndroidApp.setReminders(json); } catch (e) { console.warn('Напоминания не поставились', e); }
  return list.length;
}
let lastSent = '';
export const scheduleSoon = debounce(scheduleReminders, 3000);

/** Включить уведомления: Android 13+ спросит разрешение. */
export function enableNotifications() {
  try { window.AndroidApp?.requestNotifications?.(); } catch { /* старое приложение */ }
  setNotifySettings({ on: true });
  lastSent = '';
  return scheduleReminders();
}

export const notificationsAllowed = () => { try { return window.AndroidApp?.notificationsAllowed?.() !== false; } catch { return true; } };

/** Текст про следующее напоминание — для экрана настроек. */
export function nextReminderText() {
  const s = notifySettings();
  if (!s.on) return '';
  const next = buildReminders({ types: s.types })[0];
  if (!next) return 'Ближайший месяц напоминать не о чем';
  const d = new Date(next.at);
  const n = Math.round((parseDate(toISODate(d)) - parseDate(today())) / 864e5);
  const when = n === 0 ? 'сегодня' : n === 1 ? 'завтра' : n < 7 ? `через ${n} ${plural(n, 'день', 'дня', 'дней')}` : shortDate(toISODate(d));
  return `Следующее — ${when} в ${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}: ${next.title.replace(/^\S+\s/, '')}`;
}
