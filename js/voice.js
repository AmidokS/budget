// Голосовой ввод: «Лидл восемьдесят шесть сорок» → трата 86,40 zł, комментарий «Лидл».
// Распознаёт речь браузер (Chrome) или Android-приложение; здесь — разбор фразы и запуск распознавания.

const UNITS = {
  ноль: 0, один: 1, одна: 1, одну: 1, два: 2, две: 2, три: 3, четыре: 4, пять: 5, шесть: 6, семь: 7, восемь: 8, девять: 9,
  десять: 10, одиннадцать: 11, двенадцать: 12, тринадцать: 13, четырнадцать: 14, пятнадцать: 15, шестнадцать: 16,
  семнадцать: 17, восемнадцать: 18, девятнадцать: 19,
};
const TENS = { двадцать: 20, тридцать: 30, сорок: 40, пятьдесят: 50, шестьдесят: 60, семьдесят: 70, восемьдесят: 80, девяносто: 90 };
const HUNDREDS = { сто: 100, двести: 200, триста: 300, четыреста: 400, пятьсот: 500, шестьсот: 600, семьсот: 700, восемьсот: 800, девятьсот: 900 };
const THOUSAND = /^тысяч/;
const HALF = /^полтор/;
const CURRENCY = /^(злот\S*|зл|zł|zl|pln|злотых|руб\S*|гривен\S*|грн|евро|доллар\S*|бакс\S*)$/;
const CENTS = /^(грош\S*|копе\S*|копеек|центов|цент\S*|gr)$/;
const FILLER = new Set(['за', 'на', 'в', 'во', 'из', 'и', 'потратил', 'потратила', 'потратили', 'купил', 'купила', 'купили', 'заплатил', 'заплатила', 'заплатили', 'это', 'было', 'стоило', 'расход', 'трата']);
const INCOME = /^(зарплат\S*|зп|получил\S*|пришл\S*|пришла|пришло|доход\S*|прем\S*|аванс\S*|подработ\S*|кэшбэк\S*|кешбэк\S*|вернули)$/;

/** Класс слова-числа: 3 — сотни, 2 — десятки, 1.5 — 10–19, 1 — единицы. */
function word(w) {
  if (w in HUNDREDS) return { v: HUNDREDS[w], cls: 3 };
  if (w in TENS) return { v: TENS[w], cls: 2 };
  if (w in UNITS) return { v: UNITS[w], cls: UNITS[w] >= 10 ? 1.5 : 1 };
  return null;
}

/** Слова → группы чисел. «восемьдесят шесть сорок» → [86, 40]; «тысяча двести» → [1200]. */
function numberGroups(tokens) {
  const groups = []; // { value, start, end }
  let cur = null;
  const close = () => { if (cur) { groups.push(cur); cur = null; } };
  for (let i = 0; i < tokens.length; i++) {
    const t = tokens[i];
    const digits = /^\d+([.,]\d{1,2})?$/.test(t) ? parseFloat(t.replace(',', '.')) : null;
    if (digits != null) {
      close();
      groups.push({ value: digits, start: i, end: i, digits: true, raw: t });
      continue;
    }
    if (HALF.test(t)) {
      close();
      if (THOUSAND.test(tokens[i + 1] || '')) { groups.push({ value: 1500, start: i, end: i + 1 }); i++; } else groups.push({ value: 1.5, start: i, end: i });
      continue;
    }
    if (THOUSAND.test(t)) {
      if (cur && !cur.thousands) { cur.value = cur.value * 1000; cur.thousands = true; cur.last = 4; cur.end = i; } else { close(); cur = { value: 1000, start: i, end: i, thousands: true, last: 4 }; }
      continue;
    }
    const w = word(t);
    if (!w) { close(); continue; }
    if (cur && w.cls < cur.last && !(cur.last === 1.5)) { cur.value += w.v; cur.last = w.cls; cur.end = i; } else { close(); cur = { value: w.v, start: i, end: i, last: w.cls }; }
  }
  close();
  return groups;
}

/** Разобрать фразу: сумма, доход/расход и что осталось (магазин или что купили). */
export function parseVoice(text) {
  const src = String(text || '').toLowerCase().replace(/ё/g, 'е')
    .replace(/(\d)(?=[^\d\s.,])/g, '$1 ')       // «50zł» → «50 zł»
    .replace(/(\d) (\d{3})(?!\d)/g, '$1$2');    // «1 200» → «1200»
  const tokens = src.split(/[\s,;!?]+/).map((t) => t.replace(/^[«"'(]+|[»"').]+$/g, '')).filter(Boolean);
  const groups = numberGroups(tokens);
  if (!groups.length) return { amount: null, type: null, note: capitalize(rest(tokens, new Set())) };

  const g = groups[0];
  let amount = g.value;
  const used = new Set();
  for (let i = g.start; i <= g.end; i++) used.add(i);
  // копейки: «86 40», «86 злотых 40 грошей», «восемьдесят шесть сорок»
  let j = g.end + 1;
  if (CURRENCY.test(tokens[j] || '')) { used.add(j); j++; }
  const next = groups.find((x) => x.start === j);
  if (next && next.value < 100 && Number.isInteger(next.value) && !String(g.raw || '').match(/[.,]/)) {
    amount = Math.round((amount + next.value / 100) * 100) / 100;
    for (let i = next.start; i <= next.end; i++) used.add(i);
    if (CENTS.test(tokens[next.end + 1] || '')) used.add(next.end + 1);
  }
  tokens.forEach((t, i) => { if (CURRENCY.test(t) || CENTS.test(t)) used.add(i); });
  const type = tokens.some((t) => INCOME.test(t)) ? 'income' : 'expense';
  return { amount: amount > 0 ? amount : null, type, note: capitalize(rest(tokens, used)) };
}

function rest(tokens, used) {
  const words = tokens.filter((t, i) => !used.has(i));
  while (words.length && FILLER.has(words[0])) words.shift();
  while (words.length && FILLER.has(words[words.length - 1])) words.pop();
  return words.join(' ').slice(0, 60);
}
const capitalize = (s) => (s ? s[0].toUpperCase() + s.slice(1) : '');

// ---------- Распознавание речи ----------

const Rec = () => (typeof window !== 'undefined' ? window.SpeechRecognition || window.webkitSpeechRecognition : null);
/** Можно ли говорить: браузер умеет распознавать речь или Android-приложение новой версии. */
export const voiceAvailable = () => !!(Rec() || (typeof window !== 'undefined' && window.AndroidApp?.listen));

/** Послушать фразу. Возвращает текст (или null, если ничего не сказали / отменили). */
export function listen() {
  return new Promise((resolve, reject) => {
    if (window.AndroidApp?.listen) {
      // Android: системное окно распознавания Google, ответ приходит в window.__androidSpeech
      window.__androidSpeech = (text, error) => { window.__androidSpeech = null; if (error) reject(new Error(error)); else resolve(text || null); };
      window.AndroidApp.listen('ru-RU');
      return;
    }
    const R = Rec();
    if (!R) { reject(new Error('Голосовой ввод не поддерживается')); return; }
    const r = new R();
    r.lang = 'ru-RU';
    r.interimResults = false;
    r.maxAlternatives = 1;
    let got = null;
    r.onresult = (e) => { got = e.results?.[0]?.[0]?.transcript || null; };
    r.onerror = (e) => { if (e.error === 'no-speech' || e.error === 'aborted') resolve(null); else reject(new Error(e.error === 'not-allowed' ? 'Нет доступа к микрофону' : 'Не получилось распознать')); };
    r.onend = () => resolve(got);
    r.start();
  });
}
