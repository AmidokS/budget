// Курсы валют. Все суммы хранятся в злотых; при показе и вводе пересчитываются в выбранную валюту
// по среднему курсу Национального банка Польши (НБП, таблица A). Курс кэшируется на телефоне —
// без интернета используется последний полученный.

const KEY = 'budget.v2.rates';
const API = 'https://api.nbp.pl/api/exchangerates/tables/A/?format=json';
const CODES = ['USD', 'EUR', 'UAH'];

// Примерные курсы на случай, если курс ещё ни разу не загрузился (сколько злотых за 1 единицу)
const FALLBACK = { date: '', rates: { PLN: 1, USD: 4.08, EUR: 4.47, UAH: 0.0905 }, approx: true };

let state = (() => {
  try {
    const s = JSON.parse(localStorage.getItem(KEY) || 'null');
    if (s?.rates) return { ...s, rates: { ...s.rates, PLN: 1 } };
  } catch { /* нет кэша */ }
  return FALLBACK;
})();

const listeners = new Set();
export const onRates = (fn) => listeners.add(fn);

/** Сколько злотых стоит 1 единица валюты. */
export const rate = (code) => (code === 'PLN' ? 1 : state.rates[code] || FALLBACK.rates[code] || 1);
export const ratesInfo = () => ({ date: state.date, approx: !!state.approx, fetchedAt: state.fetchedAt || 0 });

export async function refreshRates({ force = false } = {}) {
  const fresh = state.fetchedAt && Date.now() - state.fetchedAt < 6 * 3600e3;
  if ((fresh && !force) || !navigator.onLine) return false;
  try {
    const res = await fetch(API, { cache: 'no-store' });
    if (!res.ok) throw new Error(res.status);
    const [table] = await res.json();
    const rates = { PLN: 1 };
    for (const r of table.rates) if (CODES.includes(r.code)) rates[r.code] = r.mid;
    if (CODES.some((c) => !rates[c])) throw new Error('нет нужных валют');
    const changed = table.effectiveDate !== state.date || state.approx;
    state = { date: table.effectiveDate, rates, fetchedAt: Date.now() };
    localStorage.setItem(KEY, JSON.stringify(state));
    if (changed) listeners.forEach((fn) => fn());
    return true;
  } catch (e) {
    console.warn('Курсы НБП не загрузились', e);
    return false;
  }
}
