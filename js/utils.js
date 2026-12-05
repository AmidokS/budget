// Общие утилиты: даты, деньги, id, экранирование.

import { rate } from './rates.js';

/** Версия приложения — та же, что VERSION в sw.js (это проверяет тест). */
export const APP_VERSION = '3.26.2';

export const uid = (prefix = '') =>
  prefix + (crypto.randomUUID ? crypto.randomUUID().replace(/-/g, '').slice(0, 16)
    : Date.now().toString(36) + Math.random().toString(36).slice(2, 10));

/** Детерминированный короткий хэш строки (для стабильных id при миграции). */
export function hash(str) {
  let h1 = 0xdeadbeef, h2 = 0x41c6ce57;
  for (let i = 0; i < str.length; i++) {
    const c = str.charCodeAt(i);
    h1 = Math.imul(h1 ^ c, 2654435761);
    h2 = Math.imul(h2 ^ c, 1597334677);
  }
  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
  h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
  return (4294967296 * (2097151 & h2) + (h1 >>> 0)).toString(36);
}

export const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({
  '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
}[c]));

// ---------- Даты (всегда локальные, без UTC-сдвигов) ----------

const pad = (n) => String(n).padStart(2, '0');

export const toISODate = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
export const today = () => toISODate(new Date());
export const parseDate = (s) => {
  const [y, m, d] = s.split('-').map(Number);
  return new Date(y, m - 1, d || 1);
};
export const monthKey = (d = new Date()) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}`;
export const shiftMonth = (key, delta) => {
  const [y, m] = key.split('-').map(Number);
  return monthKey(new Date(y, m - 1 + delta, 1));
};
export const daysInMonth = (key) => {
  const [y, m] = key.split('-').map(Number);
  return new Date(y, m, 0).getDate();
};
export const addDays = (iso, n) => {
  const d = parseDate(iso);
  d.setDate(d.getDate() + n);
  return toISODate(d);
};

const MONTHS = ['Январь', 'Февраль', 'Март', 'Апрель', 'Май', 'Июнь', 'Июль', 'Август', 'Сентябрь', 'Октябрь', 'Ноябрь', 'Декабрь'];
const MONTHS_GEN = ['января', 'февраля', 'марта', 'апреля', 'мая', 'июня', 'июля', 'августа', 'сентября', 'октября', 'ноября', 'декабря'];
const MONTHS_SHORT = ['янв', 'фев', 'мар', 'апр', 'май', 'июн', 'июл', 'авг', 'сен', 'окт', 'ноя', 'дек'];
const WEEKDAYS = ['воскресенье', 'понедельник', 'вторник', 'среда', 'четверг', 'пятница', 'суббота'];

export const monthTitle = (key) => {
  const [y, m] = key.split('-').map(Number);
  return `${MONTHS[m - 1]}${y !== new Date().getFullYear() ? ' ' + y : ''}`;
};
export const monthShort = (key) => MONTHS_SHORT[Number(key.split('-')[1]) - 1];
export const monthGen = (i) => MONTHS_GEN[i];
export const weekdayName = (i) => WEEKDAYS[i];

export function dayTitle(iso) {
  const t = today();
  if (iso === t) return 'Сегодня';
  if (iso === addDays(t, -1)) return 'Вчера';
  const d = parseDate(iso);
  const sameYear = d.getFullYear() === new Date().getFullYear();
  return `${d.getDate()} ${MONTHS_GEN[d.getMonth()]}${sameYear ? '' : ' ' + d.getFullYear()}, ${WEEKDAYS[d.getDay()]}`;
}

export function shortDate(iso) {
  const d = parseDate(iso);
  const sameYear = d.getFullYear() === new Date().getFullYear();
  return `${d.getDate()} ${MONTHS_GEN[d.getMonth()]}${sameYear ? '' : ' ' + d.getFullYear()}`;
}

// ---------- Деньги ----------

/** Валюты, которые нужны в приложении: код → знак после суммы. */
export const CURRENCIES = [
  { code: 'PLN', sign: 'zł', name: 'Злотый' },
  { code: 'UAH', sign: '₴', name: 'Гривна' },
  { code: 'USD', sign: '$', name: 'Доллар' },
  { code: 'EUR', sign: '€', name: 'Евро' },
];

const nf = {
  whole: new Intl.NumberFormat('ru-RU', { maximumFractionDigits: 0 }),
  cents: new Intl.NumberFormat('ru-RU', { minimumFractionDigits: 2, maximumFractionDigits: 2 }),
};

let currentCurrency = 'PLN';
export const setCurrency = (c) => { currentCurrency = CURRENCIES.some((x) => x.code === c) ? c : 'PLN'; };
export const getCurrency = () => currentCurrency;
export const currencySign = (c = currentCurrency) => (CURRENCIES.find((x) => x.code === c) || CURRENCIES[0]).sign;

/** Злотые → выбранная валюта (для показа) и обратно (для сохранения). Всё хранится в злотых. */
export const toDisplay = (pln) => (Number(pln) || 0) / rate(currentCurrency);
export const toBase = (amount) => Math.round((Number(amount) || 0) * rate(currentCurrency) * 100) / 100;
/** Сумма в злотых → строка для поля ввода в выбранной валюте («45,9»). */
export const inputValue = (pln) => (pln ? String(Math.round(toDisplay(pln) * 100) / 100).replace('.', ',') : '');

/** Сумма в конкретной валюте как есть, без пересчёта (например, «500 ₴»). */
export const moneyIn = (amount, code) => {
  const v = Math.abs(Number(amount) || 0);
  return `${(Number.isInteger(v) ? nf.whole : nf.cents).format(v)} ${currencySign(code)}`;
};

/** Сумма n — в злотых; показывается в выбранной валюте. */
export const money = (n, { sign = false, compact = false } = {}) => {
  const v = Math.round(toDisplay(n) * 100) / 100;
  // Целые суммы и «компактный» вид — без копеек, дробные — всегда с двумя знаками
  const num = (compact || Number.isInteger(v) ? nf.whole : nf.cents).format(Math.abs(v));
  const s = `${num} ${currencySign()}`;
  if (sign) return (v > 0 ? '+' : v < 0 ? '−' : '') + s;
  return v < 0 ? '−' + s : s;
};

export const parseAmount = (str) => {
  const n = parseFloat(String(str).replace(/\s/g, '').replace(',', '.'));
  return Number.isFinite(n) ? Math.round(n * 100) / 100 : NaN;
};

export const pct = (a, b) => (b > 0 ? Math.round((a / b) * 100) : 0);

export function plural(n, one, few, many) {
  const m10 = n % 10, m100 = n % 100;
  if (m10 === 1 && m100 !== 11) return one;
  if (m10 >= 2 && m10 <= 4 && (m100 < 10 || m100 >= 20)) return few;
  return many;
}

export function debounce(fn, ms) {
  let t;
  return (...a) => { clearTimeout(t); t = setTimeout(() => fn(...a), ms); };
}

export function download(filename, content, type = 'application/json') {
  // В Android-приложении файл сохраняется через само приложение (WebView не умеет скачивать blob-ссылки)
  if (window.AndroidApp?.saveFile) { window.AndroidApp.saveFile(filename, content, type); return; }
  const blob = new Blob([content], { type });
  const url = URL.createObjectURL(blob);
  const a = Object.assign(document.createElement('a'), { href: url, download: filename });
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
