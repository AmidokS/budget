// Угадать категорию по названию магазина или словам: «Lidl» → Продукты, «Orlen» → Транспорт.
// Сначала — то, чему приложение научилось на ваших операциях, потом — словарь польских магазинов и русских слов.
// Без обращений к хранилищу: всё нужное передаётся аргументами (так проще проверять тестами).

const PL = { ą: 'a', ć: 'c', ę: 'e', ł: 'l', ń: 'n', ó: 'o', ś: 's', ź: 'z', ż: 'z', ё: 'е' };
/** Нижний регистр, без польских букв и знаков препинания. */
export const normText = (s) => String(s || '').toLowerCase().replace(/[ąćęłńóśźżё]/g, (c) => PL[c]).replace(/[^a-z0-9а-я&]+/g, ' ').trim();

// Служебные слова банковских выписок, которые не говорят о магазине
const STOP = new Set(['sp', 'z', 'o', 'oo', 'zoo', 'sa', 's', 'a', 'spolka', 'spk', 'k', 'ul', 'pl', 'www', 'com', 'platnosc', 'karta', 'karty', 'karte',
  'kartą', 'zakup', 'przy', 'uzyciu', 'transakcja', 'blik', 'przelew', 'na', 'do', 'od', 'w', 'i', 'the', 'card', 'payment', 'to', 'from', 'pos', 'nr', 'ref',
  'tytul', 'oplata', 'internet', 'mobile', 'pln', 'eur', 'usd', 'uah', 'visa', 'mastercard', 'debit', 'apple', 'pay', 'google']);

/** Ключ магазина: первые значимые слова (без цифр и служебных слов). */
export function merchantKeys(text) {
  const words = normText(text).split(' ').filter((w) => w && !/\d/.test(w) && !STOP.has(w) && w.length > 1);
  return words.length ? [words.slice(0, 2).join(' '), words[0]] : [];
}

// [категория, слова]. Слова из 5+ букв ищутся как начало слова («аптек» → «аптека»), короткие — целиком,
// фразы с пробелом — как кусок текста. Порядок важен: «uber eats» раньше «uber».
const EXPENSE_RULES = [
  ['Кафе и рестораны', ['uber eats', 'bolt food', 'pyszne', 'glovo', 'wolt', 'mcdonald', 'макдо', 'kfc', 'burger', 'бургер', 'pizza', 'pizz', 'пицц', 'sushi', 'суши', 'starbucks', 'costa coffee', 'coffee', 'kawiarnia', 'кофе', 'кафе', 'cafe', 'restauracja', 'restaurant', 'ресторан', 'kebab', 'кебаб', 'шаурм', 'bistro', 'обед', 'ужин', 'завтрак', 'пиво', 'бар', 'lody', 'мороженое']],
  ['Продукты', ['biedronka', 'бедронк', 'lidl', 'лидл', 'zabka', 'жабк', 'kaufland', 'кауфланд', 'carrefour', 'auchan', 'ашан', 'netto', 'dino', 'aldi', 'альди', 'lewiatan', 'stokrotka', 'polomarket', 'intermarche', 'spar', 'freshmarket', 'delikatesy', 'frisco', 'piekarnia', 'пекарн', 'продукт', 'супермаркет', 'магазин', 'еда', 'овощ', 'фрукт', 'хлеб', 'молоко']],
  ['Транспорт', ['orlen', 'орлен', 'bp', 'shell', 'шелл', 'circle k', 'moya', 'amic', 'lotos', 'бензин', 'заправк', 'топлив', 'paliwo', 'uber', 'убер', 'bolt', 'болт', 'free now', 'freenow', 'taxi', 'такси', 'mpk', 'ztm', 'jakdojade', 'skycash', 'pkp', 'koleo', 'intercity', 'polregio', 'flixbus', 'автобус', 'трамвай', 'метро', 'билет', 'парковк', 'parking', 'myjnia', 'автомойк', 'mechanik', 'шиномонтаж', 'автосервис']],
  ['Здоровье', ['apteka', 'аптек', 'doz', 'gemini', 'ziko', 'лекарств', 'таблет', 'luxmed', 'lux med', 'medicover', 'enel med', 'dentyst', 'стоматолог', 'врач', 'lekarz', 'клиник', 'анализ', 'диагност', 'оптик']],
  ['Связь и интернет', ['t-mobile', 't mobile', 'orange', 'play', 'plus', 'heyah', 'nju', 'vectra', 'upc', 'inea', 'netia', 'интернет', 'связь', 'телефон']],
  ['Подписки', ['netflix', 'spotify', 'youtube', 'disney', 'hbo', 'max com', 'apple com', 'icloud', 'google one', 'google storage', 'chatgpt', 'openai', 'prime video', 'amazon prime', 'canal', 'tidal', 'audible', 'player pl', 'подписк']],
  ['Жильё и коммуналка', ['czynsz', 'wynajem', 'najem', 'аренд', 'квартир', 'pge', 'tauron', 'enea', 'energa', 'pgnig', 'fortum', 'veolia', 'wodociagi', 'mpwik', 'prad', 'электричеств', 'газ', 'вода', 'коммунал', 'отоплен', 'ogrzewanie']],
  ['Дом и быт', ['ikea', 'икея', 'leroy', 'castorama', 'obi', 'jysk', 'pepco', 'action', 'rossmann', 'россман', 'hebe', 'drogeria', 'kik', 'tedi', 'хозтовар', 'бытов', 'посуд', 'химия']],
  ['Одежда', ['zalando', 'reserved', 'h&m', 'hm', 'zara', 'sinsay', 'cropp', 'house', 'mohito', 'medicine', 'ccc', 'deichmann', 'eobuwie', 'modivo', 'answear', 'vinted', 'одежд', 'обув', 'кроссов', 'куртк', 'джинс']],
  ['Развлечения', ['kino', 'кино', 'multikino', 'helios', 'cinema city', 'steam', 'playstation', 'xbox', 'nintendo', 'ebilet', 'ticketmaster', 'biletomat', 'концерт', 'театр', 'боулинг', 'игры', 'игра']],
  ['Путешествия', ['booking', 'airbnb', 'ryanair', 'wizz', 'lot', 'hotel', 'отель', 'гостиниц', 'авиабилет', 'самолет', 'hostel', 'отпуск']],
  ['Подарки', ['подар', 'prezent', 'gift', 'kwiaty', 'цвет', 'букет']],
  ['Кредиты', ['rata', 'kredyt', 'кредит', 'pozyczk', 'leasing', 'лизинг']],
];

const INCOME_RULES = [
  ['Зарплата', ['wynagrodzenie', 'pensja', 'wyplata', 'salary', 'payroll', 'зарплат', 'зп', 'аванс']],
  ['Премия', ['premia', 'bonus', 'премия', 'премию']],
  ['Подработка', ['zlecenie', 'подработ', 'фриланс', 'freelance']],
  ['Кэшбэк и проценты', ['cashback', 'кэшбэк', 'кешбэк', 'odsetki', 'interest', 'процент']],
  ['Подарки', ['подар', 'prezent', 'gift']],
];

function matches(text, tokens, kw) {
  if (kw.includes(' ')) return ` ${text} `.includes(` ${kw} `) || text.includes(kw);
  if (kw.length >= 5) return tokens.some((t) => t.startsWith(kw));
  return tokens.includes(kw);
}

/** Название категории по словарю (или null). */
export function ruleCategory(text, type = 'expense') {
  const t = normText(text);
  if (!t) return null;
  const tokens = t.split(' ');
  for (const [name, kws] of type === 'income' ? INCOME_RULES : EXPENSE_RULES) {
    if (kws.some((kw) => matches(t, tokens, normText(kw)))) return name;
  }
  return null;
}

/** Учёба на своих операциях: ключ магазина → категория (последняя по времени побеждает). */
export function learnFrom(txs, extra = {}) {
  const m = new Map();
  const sorted = [...txs].filter((t) => t.note && t.categoryId && (t.type === 'expense' || t.type === 'income'))
    .sort((a, b) => (a.date || '').localeCompare(b.date || ''));
  for (const t of sorted) for (const k of merchantKeys(t.note)) m.set(`${t.type}:${k}`, t.categoryId);
  for (const [k, v] of Object.entries(extra)) m.set(k, v); // явные исправления из импорта — главнее
  return m;
}

/** Угадать id категории: сначала по выученному, потом по словарю. cats — [{ id, name, type }]. */
export function guessCategory(text, type, cats, learned = new Map()) {
  for (const k of merchantKeys(text)) {
    const id = learned.get(`${type}:${k}`);
    if (id && cats.some((c) => c.id === id)) return { id, how: 'learned' };
  }
  const name = ruleCategory(text, type);
  const c = name && cats.find((x) => x.type === type && x.name.toLowerCase() === name.toLowerCase());
  return c ? { id: c.id, how: 'rule' } : null;
}
