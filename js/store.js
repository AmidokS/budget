// Хранилище: локальные данные + очередь изменений для синхронизации.
// Каждая запись имеет id и updatedAt. Удаление = «надгробие» { id, deleted: true }.
// Слияние с сервером — по правилу «последняя запись побеждает» (по updatedAt).

import { uid, hash, today, addDays, parseDate, toISODate, monthKey, shiftMonth } from './utils.js';

export const COLLECTIONS = ['transactions', 'categories', 'goals', 'budgets', 'recurring', 'shared', 'wallets', 'loans', 'wishes', 'reactions'];
const KEY = 'budget.v2';
const LOCAL_KEY = 'budget.v2.local';

const listeners = new Set();
let data = Object.fromEntries(COLLECTIONS.map((c) => [c, {}]));
let dirty = new Set(); // "collection/id"
let local = {};        // настройки только этого устройства

// ---------- Значения по умолчанию ----------

export const COMMON = 'common';
export const DEFAULT_PEOPLE = [
  { id: 'arthur', name: 'Артур', color: '#60a5fa' },
  { id: 'lera', name: 'Лера', color: '#f472b6' },
];

// [тип, название, значок, цвет, по умолчанию общее (shared) или личное (personal)]
const DEFAULT_CATEGORIES = [
  ['income', 'Зарплата', '💼', '#22c55e'],
  ['income', 'Подработка', '💻', '#10b981'],
  ['income', 'Премия', '🎁', '#14b8a6'],
  ['income', 'Подарки', '🎉', '#06b6d4'],
  ['income', 'Кэшбэк и проценты', '🏦', '#0ea5e9'],
  ['income', 'Другой доход', '💰', '#84cc16'],
  ['expense', 'Продукты', '🛒', '#f97316', 'shared'],
  ['expense', 'Жильё и коммуналка', '🏠', '#8b5cf6', 'shared'],
  ['expense', 'Кредиты', '🏦', '#64748b', 'shared'],
  ['expense', 'Связь и интернет', '📱', '#6366f1', 'shared'],
  ['expense', 'Дом и быт', '🧹', '#14b8a6', 'shared'],
  ['expense', 'Кафе и рестораны', '🍽️', '#ef4444', 'personal'],
  ['expense', 'Транспорт', '🚗', '#eab308', 'personal'],
  ['expense', 'Здоровье', '💊', '#ec4899', 'personal'],
  ['expense', 'Одежда', '👕', '#d946ef', 'personal'],
  ['expense', 'Развлечения', '🎬', '#f43f5e', 'personal'],
  ['expense', 'Подписки', '📺', '#a855f7', 'personal'],
  ['expense', 'Путешествия', '✈️', '#0ea5e9', 'shared'],
  ['expense', 'Подарки', '🎁', '#fb7185', 'personal'],
  ['expense', 'Другое', '📦', '#94a3b8', 'personal'],
];

// Кошельки по умолчанию: общий котёл, карты, иностранная карта Леры (только оплата покупок), наличные
const DEFAULT_WALLETS = [
  { id: 'w_pot', name: 'Общий котёл', owner: 'common', kind: 'pot', icon: '🫙', order: 0 },
  { id: 'w_arthur', name: 'Карта Артура', owner: 'arthur', kind: 'card', icon: '💳', order: 1 },
  { id: 'w_lera', name: 'Карта Леры', owner: 'lera', kind: 'card', icon: '💳', order: 2 },
  { id: 'w_lera_ext', name: 'Иностранная карта Леры', owner: 'lera', kind: 'restricted', icon: '🌍', order: 3, note: 'Только оплата покупок, снять нельзя' },
  { id: 'w_cash', name: 'Наличные', owner: 'common', kind: 'cash', icon: '💵', order: 4 },
];

export const categoryId = (type, name) => 'c_' + hash(type + ':' + name.trim().toLowerCase());

const PALETTE = ['#f97316', '#ef4444', '#eab308', '#8b5cf6', '#6366f1', '#ec4899', '#d946ef', '#f43f5e',
  '#a855f7', '#0ea5e9', '#14b8a6', '#22c55e', '#84cc16', '#06b6d4', '#fb7185', '#94a3b8'];
export const colorFor = (s) => PALETTE[parseInt(hash(s), 36) % PALETTE.length];

// ---------- Загрузка / сохранение ----------

export function load() {
  try {
    const raw = JSON.parse(localStorage.getItem(KEY) || 'null');
    if (raw) {
      for (const c of COLLECTIONS) data[c] = raw.data?.[c] || {};
      touch();
      dirty = new Set(raw.dirty || []);
    }
  } catch (e) { console.warn('Не удалось прочитать данные', e); }
  try { local = JSON.parse(localStorage.getItem(LOCAL_KEY) || '{}'); } catch { local = {}; }
  if (!local.deviceId) local.deviceId = uid('d_');

  if (!local.legacyPurged) {
    purgeLegacy();
    local.legacyPurged = Date.now();
  }
  if (!local.initialized) local.initialized = Date.now();
  seedDefaults();
  saveLocal();
  persist();
}

const persist = () => {
  const json = JSON.stringify({ data, dirty: [...dirty] });
  try {
    localStorage.setItem(KEY, json);
    storageFull = false;
  } catch (e) {
    // Места нет: освободим то, что можно восстановить (старый кэш фото и курсов), и попробуем ещё раз
    for (const k of Object.keys(localStorage)) {
      if ((k.startsWith('budget.photo.') && k !== 'budget.photo.pending') || k === 'budget.v2.rates') localStorage.removeItem(k);
    }
    try { localStorage.setItem(KEY, json); storageFull = false; return; } catch { /* всё ещё нет места */ }
    console.error('Хранилище переполнено', e);
    if (!storageFull) {
      storageFull = true;
      // Покажем предупреждение (main.js): изменения живут только в памяти, пока не уйдут на сервер
      if (typeof window !== 'undefined') window.dispatchEvent(new CustomEvent('budget:storage-full'));
    }
  }
};
let storageFull = false;
const saveLocal = () => localStorage.setItem(LOCAL_KEY, JSON.stringify(local));

let notifyQueued = false;
function notify() {
  if (notifyQueued) return;
  notifyQueued = true;
  queueMicrotask(() => { notifyQueued = false; listeners.forEach((fn) => fn()); });
}
export const subscribe = (fn) => { listeners.add(fn); return () => listeners.delete(fn); };

// ---------- Время ----------
// Версии записей сравниваются по времени изменения. Чтобы сбитые часы телефона не мешали,
// используем время сервера Firebase (поправку присылает sync.js).

export const now = () => Date.now() + (Number(local.clockOffset) || 0);
export function setClockOffset(ms) {
  if (Math.abs((Number(local.clockOffset) || 0) - ms) < 1000) return;
  local.clockOffset = Math.round(ms);
  saveLocal();
}

// ---------- Базовые операции ----------

// Кэш живых записей по коллекциям: расчёты вызывают list() десятки раз за одну перерисовку,
// а удалённые записи («надгробия») копятся — не будем каждый раз фильтровать всё заново.
let listCache = {};
// Запомненные результаты расчётов (балансы, карманные по месяцам…). Любое изменение данных их сбрасывает,
// поэтому сюда кладём только то, что зависит от данных, но не от сегодняшней даты и не от настроек телефона.
let memo = new Map();
const touch = (col) => { if (col) delete listCache[col]; else listCache = {}; memo.clear(); };
const live = (col) => (listCache[col] ||= Object.values(data[col]).filter((x) => x && !x.deleted));
export const list = (col) => live(col).slice();
export const get = (col, id) => { const x = data[col][id]; return x && !x.deleted ? x : null; };
/** Посчитать один раз до следующего изменения данных. */
export function cached(key, fn) {
  if (memo.has(key)) return memo.get(key);
  const v = fn();
  memo.set(key, v);
  return v;
}

/** Операции по месяцам («2026-12» → [...]) — чтобы не перебирать всю историю ради одного месяца. */
const monthIndex = () => cached('monthIndex', () => {
  const m = new Map();
  for (const t of live('transactions')) {
    const k = t.date?.slice(0, 7);
    if (!k) continue;
    if (!m.has(k)) m.set(k, []);
    m.get(k).push(t);
  }
  return m;
});
const monthTx = (mk) => monthIndex().get(mk) || [];
/** Операции месяца (копия — можно сортировать). */
export const txInMonth = (mk) => monthTx(mk).slice();

export function put(col, item, { silent = false, ts } = {}) {
  const rec = { ...item, id: item.id || uid(), updatedAt: ts ?? now(), by: local.deviceId };
  data[col][rec.id] = rec;
  touch(col);
  dirty.add(`${col}/${rec.id}`);
  persist();
  if (!silent) notify();
  return rec;
}

/** Много записей разом (импорт выписки): одно сохранение на телефоне и одна перерисовка. */
export function putMany(col, items) {
  const ts = now();
  const out = items.map((item) => {
    const rec = { ...item, id: item.id || uid(), updatedAt: ts, by: local.deviceId };
    data[col][rec.id] = rec;
    dirty.add(`${col}/${rec.id}`);
    return rec;
  });
  touch(col);
  persist();
  notify();
  return out;
}

export function remove(col, id) {
  if (!data[col][id]) return;
  data[col][id] = { id, deleted: true, updatedAt: now(), by: local.deviceId };
  touch(col);
  dirty.add(`${col}/${id}`);
  persist();
  notify();
}

/** Применить данные с сервера. Возвращает true, если что-то изменилось. */
export function applyRemote(remote) {
  let changed = false;
  for (const col of COLLECTIONS) {
    const items = remote?.[col] || {};
    for (const [id, r] of Object.entries(items)) {
      if (!r || typeof r !== 'object') continue;
      const l = data[col][id];
      if (!l || (r.updatedAt || 0) > (l.updatedAt || 0)) {
        data[col][id] = { ...r, id };
        touch(col);
        dirty.delete(`${col}/${id}`);
        changed = true;
      } else if ((l.updatedAt || 0) > (r.updatedAt || 0)) {
        dirty.add(`${col}/${id}`); // наша версия новее — отправим
      }
    }
  }
  if (changed) { persist(); notify(); }
  return changed;
}

export const getDirty = () => [...dirty].map((k) => {
  const [col, id] = k.split('/');
  return { key: k, col, id, item: data[col][id] };
}).filter((x) => x.item);

export function markClean(entries) {
  for (const { key, col, id, item } of entries) {
    if (data[col][id] === item) dirty.delete(key);
  }
  persist();
}
export const dirtyCount = () => dirty.size;
export const markAllDirty = () => {
  for (const col of COLLECTIONS) for (const id of Object.keys(data[col])) dirty.add(`${col}/${id}`);
  persist();
};

// ---------- Локальные настройки ----------

export const getLocal = (k) => local[k];
export const setLocal = (k, v) => { local[k] = v; saveLocal(); notify(); };
/** То же, но без перерисовки экрана (для служебных отметок вроде «просмотрено»). */
export const setLocalQuiet = (k, v) => { local[k] = v; saveLocal(); };

// ---------- Общие настройки семьи ----------

export function shared() {
  const s = get('shared', 'main') || {};
  return {
    people: s.people?.length ? s.people : DEFAULT_PEOPLE,
    totalLimit: s.totalLimit || 0,
    // Карманные деньги на месяц у каждого (бывшие деньги на сигареты), в злотых
    pocket: { arthur: 600, lera: 600, ...(s.pocket || {}) },
    // Сколько каждый вносит в общий котёл за месяц
    potTarget: { arthur: 2000, lera: 2000, ...(s.potTarget || {}) },
    // Зарплаты: число месяца (если выходной — в пятницу перед ним) и обычная сумма.
    // from/to — то же число, для старых версий приложения, которые знали только окна «с … по …».
    paydays: s.paydays?.length ? s.paydays : [
      { person: 'arthur', day: 15, from: 15, to: 15 },
      { person: 'arthur', day: 30, from: 30, to: 30 },
      { person: 'lera', day: 10, from: 10, to: 10 },
    ],
    // Бросили курить: с какой даты и сколько уходило на сигареты в день (на двоих)
    smoke: { since: '', perDay: 0, ...(s.smoke || {}) },
    // С какого месяца копится перенос карманных (остаток прошлых месяцев переходит дальше).
    // По умолчанию — с ноября 2026, когда появился перенос; запись в базу не нужна.
    pocketSince: s.pocketSince || '2026-11',
    // С декабря 2026 карманные не начисляются сами: их пополняют переводом из котла,
    // а сумма «карманные» стала лимитом трат в месяц. Баланс с этого месяца начинается с нуля.
    pocketTopupSince: s.pocketTopupSince || '2026-12',
    // В начале месяца карманные пополняются сами — до лимита (с учётом остатка прошлого месяца). Выключается в настройках.
    pocketAuto: s.pocketAuto !== false,
    // Как делить общие траты: поровну или пропорционально доходу
    potMode: s.potMode === 'income' ? 'income' : 'equal',
    // Правило 48 часов: личную покупку от этой суммы предлагаем сначала «отложить подумать» (0 — выключено)
    coolOff: s.coolOff ?? 300,
    // Сколько человек зарабатывает за час (0 — посчитать по доходам)
    hourly: { ...(s.hourly || {}) },
    // Сколько процентов зарплаты по умолчанию откладывать в подушку
    cushionPct: s.cushionPct ?? 10,
    // Долги: как гасить (snowball — сначала маленькие, avalanche — дорогие, manual — свой порядок)
    // и сколько в месяц отдавать сверх обязательных платежей
    debtStrategy: ['snowball', 'avalanche', 'manual'].includes(s.debtStrategy) ? s.debtStrategy : 'snowball',
    debtExtra: s.debtExtra || 0,
    // «4 шага», шаг 1: стартовый запас, чтобы любая поломка не превращалась в новый долг
    starterBuffer: s.starterBuffer ?? 1000,
    // Бюджет месяца: сколько в месяц на общие траты (продукты, дом…); 0 — считать по прошлым месяцам
    sharedLimit: s.sharedLimit || 0,
    // Чей доход в бюджете считать по истории (несколько источников, сумма каждый раз разная): { lera: true }
    incomeAuto: { ...(s.incomeAuto || {}) },
    // Где лежат сбережения (название счёта или копилки) — для списка переводов после зарплаты
    saveAccount: s.saveAccount || '',
  };
}

// ---------- Чьё это устройство ----------

export const me = () => local.me || shared().people[0]?.id || 'arthur';
export const partner = () => shared().people.find((p) => p.id !== me())?.id || 'lera';
export const setShared = (patch) => put('shared', { ...shared(), ...patch, id: 'main' });

export function personName(id) {
  if (!id || id === COMMON) return 'Общее';
  return shared().people.find((p) => p.id === id)?.name || id;
}
export const personColor = (id) => shared().people.find((p) => p.id === id)?.color || '#94a3b8';

// ---------- Селекторы ----------

export const categories = (type) => list('categories')
  .filter((c) => !type || c.type === type)
  .sort((a, b) => (a.order ?? 999) - (b.order ?? 999) || a.name.localeCompare(b.name, 'ru'));

const UNKNOWN_CAT = { name: 'Без категории', icon: '❔', color: '#94a3b8' };
const GOAL_CAT = { name: 'Копилка', icon: '🎯', color: '#a78bfa' };
export function categoryOf(tx) {
  if (tx.type === 'goal') {
    const g = tx.goalId && get('goals', tx.goalId);
    return { ...GOAL_CAT, name: g ? g.name : tx.amount >= 0 ? 'Перевод в копилку' : 'Из копилки', icon: g?.icon || '🎯' };
  }
  return get('categories', tx.categoryId) || UNKNOWN_CAT; // удалённая категория — «Без категории»
}

export const transactions = () => list('transactions')
  .sort((a, b) => (b.date || '').localeCompare(a.date || '') || (b.createdAt || 0) - (a.createdAt || 0));

export const inMonth = (txs, key) => txs.filter((t) => t.date?.startsWith(key));

/** Баланс «на руках»: доходы − расходы − отложенное в копилки. */
export function balance() {
  let b = 0;
  for (const t of list('transactions')) {
    if (t.type === 'income') b += t.amount;
    else if (t.type === 'expense') b -= t.amount;
    else if (t.type === 'goal') b -= t.amount;
  }
  return b;
}

export function totals(txs) {
  let income = 0, expense = 0;
  for (const t of txs) {
    if (t.type === 'income') income += t.amount;
    else if (t.type === 'expense') expense += t.amount;
  }
  return { income, expense, net: income - expense };
}

export function byCategory(txs, type = 'expense') {
  const m = new Map();
  for (const t of txs) {
    if (t.type !== type) continue;
    const cur = m.get(t.categoryId) || { id: t.categoryId, total: 0, count: 0, cat: categoryOf(t) };
    cur.total += t.amount; cur.count++;
    m.set(t.categoryId, cur);
  }
  return [...m.values()].sort((a, b) => b.total - a.total);
}

/** Сколько отложено по каждой цели (без «уже было отложено» при создании). */
const goalSums = () => cached('goalSums', () => {
  const m = new Map();
  for (const t of live('transactions')) if (t.type === 'goal' && t.goalId) m.set(t.goalId, (m.get(t.goalId) || 0) + t.amount);
  return m;
});
export function goalSaved(goal) {
  return Math.round(((goal.initial || 0) + (goalSums().get(goal.id) || 0)) * 100) / 100;
}

export const goals = () => list('goals').sort((a, b) => (a.done ? 1 : 0) - (b.done ? 1 : 0) || (a.createdAt || 0) - (b.createdAt || 0));
export const budgets = () => list('budgets');
export const recurring = () => list('recurring').sort((a, b) => (a.nextDate || '').localeCompare(b.nextDate || ''));
/** Название регулярного платежа: имя, а у старых записей — заметка или категория. */
export const recName = (r) => r.name || r.note || get('categories', r.categoryId)?.name || 'Платёж';

// ---------- Кошельки, котёл, карманные ----------

export const POT = 'w_pot';
/** Старый отдельный кошелёк «Общий котёл»: показываем, только пока на нём что-то осталось. */
const legacyPotLeft = () => cached('legacyPotLeft', () => {
  let b = 0;
  for (const t of live('transactions')) {
    if (t.pocket) continue;
    if ((t.type === 'income' || t.type === 'adjust') && t.wallet === POT) b += t.amount;
    else if ((t.type === 'expense' || t.type === 'goal') && t.wallet === POT) b -= t.amount;
    else if (t.type === 'transfer') { if (t.to === POT) b += t.amount; if (t.from === POT) b -= t.amount; }
  }
  return Math.round(b * 100) / 100;
});
/** Старое имя «Общий котёл» показываем понятнее: это кошелёк из прежнего учёта, а не «все общие деньги». */
export const walletLabel = (w) => (w?.id === POT && (!w.name || w.name === 'Общий котёл') ? 'Старый кошелёк' : w?.name || '');
const walletList = () => cached('wallets', () => live('wallets').filter((w) => w.id !== POT || Math.abs(legacyPotLeft()) >= 0.01)
  .map((w) => (w.id === POT ? { ...w, name: walletLabel(w) } : w))
  .sort((a, b) => (a.order ?? 99) - (b.order ?? 99)));
export const wallets = () => walletList().slice();
/** Кошелёк по умолчанию для человека: его карта, иначе наличные. */
export const defaultWallet = (person) => cached('defWallet:' + person, () => walletList().find((w) => w.owner === person && w.kind === 'card')?.id || 'w_cash');
/** Общая трата или личная. Без отметки — по категории, иначе личная. */
export const scopeOf = (t) => t.scope || get('categories', t.categoryId)?.scope || 'personal';
/** Обязательный платёж (аренда, коммуналка, кредит), даже если его не записали в «Регулярные»: не «повседневная» трата и не подписка на отмену. */
export const isBillLike = (t) => !!(t.recurringId || t.loanId || scopeOf(t) === 'fixed'
  || /жиль|коммун|кредит|аренд/i.test(`${get('categories', t.categoryId)?.name || ''} ${t.note || ''}`));
const walletOf = (t) => t.wallet || defaultWallet(t.person);

/** Балансы всех кошельков за один проход по истории. */
const walletBalances = () => cached('walletBalances', () => {
  const b = new Map();
  const add = (id, v) => b.set(id, (b.get(id) || 0) + v);
  for (const t of live('transactions')) {
    if (t.type === 'income') add(walletOf(t), t.amount);
    else if (t.type === 'expense' || t.type === 'goal') add(walletOf(t), -t.amount);
    // корректировка баланса: не доход и не расход, просто сверка с реальной картой
    else if (t.type === 'adjust') { if (t.wallet) add(t.wallet, t.amount); }
    // пополнение карманных — только отметка «сколько можно тратить», деньги никуда не двигаются
    else if (t.type === 'transfer' && !t.pocket) { add(t.to, t.amount); add(t.from, -t.amount); }
  }
  return b;
});
export const walletBalance = (id) => Math.round((walletBalances().get(id) || 0) * 100) / 100;

/** Общий котёл = сумма всех наших кошельков. */
export const potBalance = () => Math.round(wallets().reduce((s, w) => s + walletBalance(w.id), 0) * 100) / 100;

/** Вклад каждого в общий котёл за месяц: переводы в котёл + общие траты, оплаченные из своих денег. */
export function potContributions(monthKey) {
  const res = Object.fromEntries(shared().people.map((p) => [p.id, 0]));
  for (const t of monthTx(monthKey)) {
    if (t.type === 'transfer' && t.to === POT && t.from !== POT) res[t.person] = (res[t.person] || 0) + t.amount;
    // пополнение карманных из котла — это не возврат взноса, а общие деньги на карманные
    if (t.type === 'transfer' && t.from === POT && t.to !== POT && !t.pocket) res[t.person] = (res[t.person] || 0) - t.amount;
    if (t.type === 'expense' && scopeOf(t) === 'shared' && walletOf(t) !== POT && t.person && t.person !== COMMON) {
      res[t.person] = (res[t.person] || 0) + t.amount;
    }
  }
  return res;
}

/** Общие траты за месяц (из котла и из личных денег). */
export const sharedSpent = (monthKey) => cached('sharedSpent:' + monthKey, () => monthTx(monthKey)
  .filter((t) => t.type === 'expense' && scopeOf(t) === 'shared').reduce((s, t) => s + t.amount, 0));

/** Личные траты человека за месяц — идут из его карманных. Сюда же — то, что он отложил на свои желания. */
export const pocketSpent = (person, mk) => cached(`pocketSpent:${person}:${mk}`, () => monthTx(mk)
  .filter((t) => t.person === person && ((t.type === 'expense' && scopeOf(t) === 'personal') || (t.type === 'goal' && t.wishId)))
  .reduce((s, t) => s + t.amount, 0));

/** Старый способ (до pocketTopupSince): каждый месяц начислялось pocket[person], остаток переходил дальше. */
function legacyCarry(person, mk) {
  const { pocket, pocketSince } = shared();
  if (!pocketSince || pocketSince >= mk) return 0;
  let carry = 0;
  for (let k = pocketSince, guard = 0; k < mk && guard < 120; k = shiftMonth(k, 1), guard++) {
    carry += (pocket[person] || 0) - pocketSpent(person, k);
  }
  return Math.round(carry * 100) / 100;
}

/** Перевод из котла на карманные человека. */
export const isPocketTopup = (t) => t.type === 'transfer' && !!t.pocket;

/** Сколько пополнили карманные человека за месяц. */
export const pocketTopups = (person, mk) => cached(`pocketTopups:${person}:${mk}`, () => monthTx(mk)
  .filter((t) => isPocketTopup(t) && t.person === person).reduce((s, t) => s + t.amount, 0));

/** Лимит трат из карманных в месяц (0 — без лимита). */
export const pocketLimit = (person) => shared().pocket[person] || 0;

/** Сколько было на карманных к началу месяца mk (перенос). */
export function pocketCarry(person, mk) {
  return cached(`pocketCarry:${person}:${mk}`, () => {
    const since = shared().pocketTopupSince;
    if (mk < since) return legacyCarry(person, mk);
    // С перехода на пополнения баланс начинается с нуля: на карманных только то, что перевели из котла.
    // (Старый перенос не берём — он считался от суммы в настройках, а она теперь означает лимит.)
    let bal = 0;
    for (let k = since, guard = 0; k < mk && guard < 120; k = shiftMonth(k, 1), guard++) {
      bal += pocketTopups(person, k) - pocketSpent(person, k);
    }
    return Math.round(bal * 100) / 100;
  });
}

/** Деньги на карманных сейчас (к концу месяца mk). */
export function pocketBalance(person, mk) {
  if (mk < shared().pocketTopupSince) return (shared().pocket[person] || 0) + legacyCarry(person, mk) - pocketSpent(person, mk);
  return Math.round((pocketCarry(person, mk) + pocketTopups(person, mk) - pocketSpent(person, mk)) * 100) / 100;
}

/** Всё о карманных за месяц: баланс, лимит, потрачено и сколько ещё можно потратить. */
export function pocketState(person, mk) {
  const spent = pocketSpent(person, mk);
  const balance = pocketBalance(person, mk);
  const old = mk < shared().pocketTopupSince;
  const limit = old ? 0 : pocketLimit(person);
  const limitLeft = limit > 0 ? limit - spent : Infinity;
  const canSpend = Math.round(Math.min(balance, limitLeft) * 100) / 100;
  return { spent, balance, limit, limitLeft, canSpend, topups: old ? 0 : pocketTopups(person, mk), carry: pocketCarry(person, mk), blockedBy: limitLeft < balance ? 'limit' : 'balance' };
}

/** Для совместимости: «доступно в месяце» = потрачено + сколько ещё можно (тогда «осталось» = доступно − потрачено). */
export const pocketAvailable = (person, mk) => { const s = pocketState(person, mk); return s.spent + s.canSpend; };

export const personIncome = (person, monthKey) => monthTx(monthKey)
  .filter((t) => t.type === 'income' && t.person === person).reduce((s, t) => s + t.amount, 0);

// ---------- Зарплаты по графику ----------

/** Зарплаты человека (операции, новые сначала). */
export const salaries = (person) => cached('salaries:' + person, () => {
  const cat = categoryId('income', 'Зарплата');
  return live('transactions').filter((t) => t.type === 'income' && t.person === person && t.categoryId === cat)
    .sort((a, b) => b.date.localeCompare(a.date));
});
/** Пришла ли зарплата человека между датами (включительно). */
export const salaryReceived = (person, from, to) => salaries(person).some((x) => x.date >= from && x.date <= to);

/** Зарплата в месяце (mo — с нуля, может выходить за 0–11): число выплаты, а если это суббота или воскресенье —
 *  пятница перед ним; 30-е в феврале — последний день месяца. Ждём с дня выплаты до двух дней после числа. */
export function payWindow(w, y, mo) {
  const dim = new Date(y, mo + 1, 0).getDate();
  const day = Math.min(Number(w.day || w.to) || 1, dim);
  const nominal = new Date(y, mo, day);
  const dow = nominal.getDay();
  const date = toISODate(new Date(y, mo, day - (dow === 6 ? 1 : dow === 0 ? 2 : 0)));
  return { date, from: date, to: addDays(toISODate(nominal), 2), nominal: toISODate(nominal), forMonth: fundsMonth(toISODate(nominal)) };
}

/** На какой месяц деньги зарплаты с этим числом: зарплата с 25-го и позже (30-е, 28-е в феврале…) —
 *  это деньги на следующий месяц, остальные — на свой. Порог — по числу, а не «за неделю до конца»:
 *  иначе зарплата 24-го была бы то на свой месяц, то на следующий — смотря сколько в нём дней. */
export const fundsMonth = (nominalIso) => (Number(nominalIso.slice(8, 10)) >= 25 ? addDays(nominalIso, 10) : nominalIso).slice(0, 7);

/** На какой месяц эти деньги (для бюджета месяца). Зарплата — по своему дню выплаты: пришедшая 30 ноября или 1 декабря
 *  за 30-е — на декабрь, 30 декабря — на январь. Остальные доходы — по дате. */
export function incomeMonth(t) {
  if (t.type !== 'income' || t.categoryId !== categoryId('income', 'Зарплата')) return t.date.slice(0, 7);
  const d = parseDate(t.date);
  let best = null;
  for (let m = -1; m <= 1; m++) {
    for (const w of shared().paydays.filter((p) => p.person === t.person)) {
      const pw = payWindow(w, d.getFullYear(), d.getMonth() + m);
      if (t.date > pw.to || t.date < addDays(pw.from, -7)) continue;
      const dist = Math.abs(parseDate(pw.date) - d);
      if (!best || dist < best.dist) best = { dist, mk: pw.forMonth };
    }
  }
  return best ? best.mk : t.date.slice(0, 7);
}

/** За какой месяц эта зарплата: по ближайшему дню выплаты человека. Зарплата за 30-е, пришедшая 1-го, — за прошлый месяц. */
export function salaryMonth(t) {
  const d = parseDate(t.date);
  let best = null;
  for (let m = -1; m <= 1; m++) {
    for (const w of shared().paydays.filter((p) => p.person === t.person)) {
      const pw = payWindow(w, d.getFullYear(), d.getMonth() + m);
      if (t.date > pw.to || t.date < addDays(pw.from, -7)) continue;
      const dist = Math.abs(parseDate(pw.date) - d);
      if (!best || dist < best.dist) best = { dist, mk: monthKey(new Date(d.getFullYear(), d.getMonth() + m, 1)) };
    }
  }
  return best ? best.mk : t.date.slice(0, 7);
}

/** Пришла ли зарплата за окно: бывает, приходит на несколько дней раньше — смотрим до 7 дней назад, но не дальше конца предыдущего окна. */
export function windowReceived(person, from, to) {
  const d = parseDate(from);
  let start = addDays(from, -7);
  for (let m = -2; m <= 0; m++) {
    for (const w of shared().paydays.filter((p) => p.person === person)) {
      const end = payWindow(w, d.getFullYear(), d.getMonth() + m).to;
      if (end < from && addDays(end, 1) > start) start = addDays(end, 1);
    }
  }
  return salaryReceived(person, start, to);
}

/** Кто сейчас ждёт зарплату (окно открыто, зарплата не внесена). */
export const salaryExpected = () => shared().people.map((p) => p.id).filter((id) => payday(id)?.now);

/** Ближайшее окно зарплаты человека и пришла ли зарплата в текущем окне. */
export function payday(person) {
  const windows = shared().paydays.filter((p) => p.person === person);
  if (!windows.length) return null;
  const t = today();
  const d0 = parseDate(t);
  const received = (from, to) => windowReceived(person, from, to);
  let best = null;
  for (let m = -1; m <= 2; m++) {
    for (const w of windows) {
      const { from, to } = payWindow(w, d0.getFullYear(), d0.getMonth() + m);
      if (from <= t && t <= to && !received(from, to)) return { from, to, now: true, daysLeft: 0 };
      if (from > t && (!best || from < best.from)) best = { from, to, now: false, daysLeft: Math.round((parseDate(from) - d0) / 864e5) };
    }
  }
  return best;
}

// ---------- Кредиты и долги ----------

export const loans = () => list('loans').sort((a, b) => (a.day || 0) - (b.day || 0));
/** Платежи по кредитам: id кредита → [операции], за один проход. */
export const loanPayments = () => cached('loanPayments', () => {
  const m = new Map();
  for (const t of live('transactions')) if (t.loanId) { if (!m.has(t.loanId)) m.set(t.loanId, []); m.get(t.loanId).push(t); }
  return m;
});
export function loanPaid(loan) {
  return (loanPayments().get(loan.id) || []).filter((t) => t.type === 'expense').reduce((s, t) => s + t.amount, 0);
}

/** Сколько осталось отдать. Без ставки — сумма минус всё отданное. Со ставкой — остаток основного долга:
 *  в каждый день платежа на него начисляются проценты за месяц, а платёж уменьшает его только на остальное.
 *  Точка отсчёта — остаток, который ввели в последний раз (base на дату baseAt; платежи, внесённые после этого),
 *  у старых записей — сумма долга на день его создания и все платежи. */
export function loanLeft(loan) {
  const pays = (loanPayments().get(loan.id) || []).filter((t) => t.type === 'expense');
  const r = loan.rate > 0 ? loan.rate / 1200 : 0;
  const cents = (n) => Math.round(n * 100) / 100;
  if (!r) return Math.max(0, cents((loan.total || 0) - (loan.paidBefore || 0) - pays.reduce((s, t) => s + t.amount, 0)));
  const hasBase = loan.base != null && !!loan.baseAt;
  let bal = hasBase ? Number(loan.base) || 0 : (loan.total || 0) - (loan.paidBefore || 0);
  const after = (hasBase ? pays.filter((t) => (t.createdAt || 0) > (loan.baseTs || 0)) : pays)
    .slice().sort((a, b) => (a.date || '').localeCompare(b.date || ''));
  const firstPay = after[0]?.date || today();
  const from = hasBase ? loan.baseAt : loan.createdAt ? toISODate(new Date(loan.createdAt)) : firstPay < today() ? addDays(firstPay, -1) : today();
  const t = today();
  let i = 0;
  // проценты — в каждое число платежа после точки отсчёта; платежи до этого числа уменьшают долг раньше
  for (let d = nextOccurrence({ freq: 'monthly', day: loan.day || 1 }, from), guard = 0; d <= t && guard < 600; d = nextOccurrence({ freq: 'monthly', day: loan.day || 1 }, d), guard++) {
    while (i < after.length && after[i].date < d) bal -= after[i++].amount;
    if (bal > 0) bal = cents(bal * (1 + r));
  }
  while (i < after.length) bal -= after[i++].amount;
  return Math.max(0, cents(bal));
}

export function loanState(loan) {
  const left = loanLeft(loan);
  // Со ставкой — с учётом процентов (остаток = основной долг), без ставки — просто остаток / платёж
  let payments = loan.monthly > 0 ? Math.ceil(left / loan.monthly) : 0;
  if (loan.rate > 0 && loan.monthly > 0) {
    const r = loan.rate / 100 / 12;
    let bal = left; payments = 0;
    while (bal > 0.005 && payments < 600 && loan.monthly > bal * r) { bal = bal * (1 + r) - loan.monthly; payments++; }
  }
  // долг без обязательного платежа (человеку, неоплаченный ремонт): ни даты платежа, ни срока
  if (!(loan.monthly > 0)) return { left, payments: null, endMonth: null, next: null, done: left <= 0 };
  const d = parseDate(today());
  // начнём отдавать позже: первый платёж — в том месяце, последний — через payments − 1 месяцев
  if (loan.payFrom && loan.payFrom > toISODate(d).slice(0, 7)) {
    const py = Number(loan.payFrom.slice(0, 4)), pm = Number(loan.payFrom.slice(5, 7)) - 1, day = loan.day || 1;
    const e = new Date(py, pm + Math.max(0, payments - 1), 1);
    return {
      left, payments, endMonth: `${e.getFullYear()}-${String(e.getMonth() + 1).padStart(2, '0')}`,
      next: toISODate(new Date(py, pm, Math.min(day, new Date(py, pm + 1, 0).getDate()))), done: left <= 0,
    };
  }
  const next = (() => {
    const day = loan.day || 1;
    const dt = new Date(d.getFullYear(), d.getMonth(), Math.min(day, new Date(d.getFullYear(), d.getMonth() + 1, 0).getDate()));
    const thisMonth = toISODate(dt).slice(0, 7);
    const paidThisMonth = (loanPayments().get(loan.id) || []).some((t) => t.date?.startsWith(thisMonth));
    if (dt < d || paidThisMonth) dt.setMonth(dt.getMonth() + 1, Math.min(day, new Date(dt.getFullYear(), dt.getMonth() + 2, 0).getDate()));
    return toISODate(dt);
  })();
  // последний платёж — через payments − 1 месяцев после ближайшего (ближайший тоже считается)
  const nd = parseDate(next);
  const end = new Date(nd.getFullYear(), nd.getMonth() + Math.max(0, payments - 1), 1);
  return { left, payments, endMonth: `${end.getFullYear()}-${String(end.getMonth() + 1).padStart(2, '0')}`, next, done: left <= 0 };
}

// ---------- Желания и реакции ----------

export const wishes = (person) => list('wishes').filter((w) => !person || w.person === person)
  .sort((a, b) => (a.done ? 1 : 0) - (b.done ? 1 : 0) || (a.priority ?? 1) - (b.priority ?? 1) || (a.createdAt || 0) - (b.createdAt || 0));

/** Реакции и комментарии к операции: по одной записи от каждого человека (id = операция_человек). */
export const reactionsFor = (txId) => list('reactions').filter((r) => r.txId === txId && (r.emoji || r.text));
export const reactionId = (txId, person) => `${txId}_${person}`;

// ---------- Без сигарет ----------

export function smokeStats() {
  const { since, perDay } = shared().smoke;
  if (!since) return null;
  const days = Math.max(0, Math.floor((parseDate(today()) - parseDate(since)) / 864e5));
  return { days, saved: Math.round(days * (perDay || 0)) };
}

// ---------- Регулярные платежи ----------

export function nextOccurrence(r, fromIso) {
  // Следующая дата строго после fromIso (или равная, если inclusive)
  const from = parseDate(fromIso);
  if (r.freq === 'biweekly') {
    // Каждые 14 дней от даты первой оплаты
    const d = parseDate(r.start || fromIso);
    while (d <= from) d.setDate(d.getDate() + 14);
    return toISODate(d);
  }
  if (r.freq === 'weekly') {
    const d = new Date(from); d.setDate(d.getDate() + 1);
    while (d.getDay() !== Number(r.weekday)) d.setDate(d.getDate() + 1);
    return toISODate(d);
  }
  if (r.freq === 'yearly') {
    let y = from.getFullYear();
    for (;;) {
      const dim = new Date(y, Number(r.month) + 1, 0).getDate();
      const d = new Date(y, Number(r.month), Math.min(Number(r.day), dim));
      if (d > from) return toISODate(d);
      y++;
    }
  }
  // monthly
  let y = from.getFullYear(), m = from.getMonth();
  for (;;) {
    const dim = new Date(y, m + 1, 0).getDate();
    const d = new Date(y, m, Math.min(Number(r.day), dim));
    if (d > from) return toISODate(d);
    m++; if (m > 11) { m = 0; y++; }
  }
}

/** Создать операции по всем наступившим регулярным платежам. Идемпотентно (id = rec + дата). */
/** Автопополнение карманных: раз в месяц, каждому с лимитом — до лимита. id одинаковый на обоих телефонах
 *  (pk_<кто>_<месяц>), поэтому два телефона не пополнят дважды; удалённое вручную не возвращается.
 *  Если в этом месяце уже пополняли вручную — не трогаем. Возвращает, сколько пополнений создано. */
export function runPocketAuto(mk = today().slice(0, 7)) {
  const s = shared();
  if (!s.pocketAuto || mk < s.pocketTopupSince) return 0;
  let n = 0;
  for (const p of s.people) {
    const limit = pocketLimit(p.id);
    const id = `pk_${p.id}_${mk}`;
    if (!(limit > 0) || data.transactions[id] || pocketTopups(p.id, mk) > 0) continue;
    const amount = Math.round(Math.max(0, limit - Math.max(0, pocketCarry(p.id, mk))) * 100) / 100;
    if (!(amount > 0)) continue;
    put('transactions', { id, type: 'transfer', pocket: true, auto: true, amount, from: POT, to: defaultWallet(p.id), person: p.id,
      date: `${mk}-01`, note: '🎈 Карманные на месяц', createdAt: now() });
    n++;
  }
  return n;
}

export function runRecurring() {
  const t = today();
  let created = 0;
  for (const r of recurring()) {
    if (!r.active || !r.nextDate) continue;
    if (r.loanId) {
      const loan = get('loans', r.loanId);
      if (!loan || loanState(loan).done) continue; // кредит удалён или выплачен — платежей больше нет
    }
    let next = r.nextDate, guard = 0;
    while (next <= t && guard++ < 60) {
      const id = `r_${r.id}_${next}`;
      // последний платёж по кредиту — не больше остатка (иначе отдали бы лишнее)
      const loan = r.loanId ? get('loans', r.loanId) : null;
      const amount = loan ? Math.min(r.amount, loanState(loan).left) : r.amount;
      if (loan && !(amount > 0.005)) break;
      if (!data.transactions[id]) {
        put('transactions', {
          id, type: r.type, amount, categoryId: r.categoryId, person: r.person,
          note: r.note || r.name, date: next, createdAt: Date.now(), recurringId: r.id,
          ...(r.loanId ? { loanId: r.loanId } : {}), ...(r.scope ? { scope: r.scope } : {}), ...(r.wallet ? { wallet: r.wallet } : {}),
        }, { silent: true });
        created++;
      }
      next = nextOccurrence(r, next);
    }
    if (next !== r.nextDate) put('recurring', { ...r, nextDate: next }, { silent: true });
  }
  if (created) notify();
  return created;
}

// ---------- Начальные данные ----------

function seedDefaults() {
  const fresh = !(categories('expense').length && categories('income').length);
  DEFAULT_CATEGORIES.forEach(([type, name, icon, color, scope], i) => {
    const id = categoryId(type, name);
    const cur = data.categories[id];
    if (!cur && (fresh || !local.seededV3)) {
      put('categories', { id, type, name, icon, color, order: i, ...(scope ? { scope } : {}) }, { silent: true, ts: 1 });
    } else if (cur && !cur.deleted && scope && !cur.scope && !local.seededV3) {
      put('categories', { ...cur, scope }, { silent: true, ts: cur.updatedAt === 1 ? 1 : undefined });
    }
  });
  for (const w of DEFAULT_WALLETS) if (!data.wallets[w.id]) put('wallets', w, { silent: true, ts: 1 });
  local.seededV3 = 1;
}

// ---------- Удаление данных старой версии ----------

// Ключи, которые оставила в памяти телефона первая версия приложения
const OLD_KEYS = ['transactions', 'goals', 'categories', 'budgets', 'templates', 'recurringTransactions', 'deletedTransactions',
  'monthlyBudget', 'familyId', 'userId', 'lastSyncTime', 'lastBackup', 'savedFilters', 'transactionSortSettings',
  'customColorScheme', 'customFontSize', 'customTheme', 'fontSize', 'welcomeShown'];

/** Один раз: стереть остатки первой версии. Записи, которые версия 2.0 перенесла из неё
 *  (у них updatedAt = 1 и потом их не меняли), удаляются и на втором телефоне — через синхронизацию. */
function purgeLegacy() {
  OLD_KEYS.forEach((k) => localStorage.removeItem(k));
  for (const k of Object.keys(local)) if (k.startsWith('legacyImported:')) delete local[k];
  const migrated = (x) => x && !x.deleted && x.updatedAt === 1;
  const defaults = new Set(DEFAULT_CATEGORIES.map(([type, name]) => categoryId(type, name)));
  for (const col of ['transactions', 'goals', 'recurring']) {
    for (const x of Object.values(data[col])) if (migrated(x) && String(x.id).startsWith('m_')) remove(col, x.id);
  }
  for (const b of Object.values(data.budgets)) if (migrated(b)) remove('budgets', b.id);
  const used = new Set([...list('transactions'), ...list('recurring'), ...list('budgets')].map((x) => x.categoryId));
  for (const c of Object.values(data.categories)) {
    if (migrated(c) && !defaults.has(c.id) && !used.has(c.id)) remove('categories', c.id);
  }
  delete local.migratedFromLegacy;
  delete local.migrationShown;
}

// ---------- Экспорт / импорт ----------

export function exportJSON() {
  return JSON.stringify({ app: 'nash-budget', version: 2, exportedAt: new Date().toISOString(), data }, null, 2);
}

export function importJSON(text) {
  const parsed = JSON.parse(text);
  if (parsed?.version === 2 && parsed.data) {
    // Импорт бэкапа новой версии: слияние по updatedAt
    applyRemote(parsed.data);
    markAllDirty();
    notify();
    return 'merged';
  }
  throw new Error('Неизвестный формат файла');
}

/** Все данные как есть (для автоматических резервных копий). */
export const snapshotData = () => JSON.parse(JSON.stringify(data));

// Сравнение записей без служебных полей (время изменения и устройство)
const sameRecord = (a, b) => {
  const strip = ({ updatedAt, by, ...rest }) => rest;
  return JSON.stringify(strip(a)) === JSON.stringify(strip(b));
};

/** Вернуть данные к резервной копии: что отличается — перезаписать, чего в копии нет — удалить.
 *  Изменения получают новое время, поэтому дойдут и до второго телефона. Возвращает число изменений. */
export function restoreSnapshot(snap) {
  let changed = 0;
  const stamp = now();
  const write = (col, rec) => { data[col][rec.id] = rec; dirty.add(`${col}/${rec.id}`); changed++; };
  for (const col of COLLECTIONS) {
    const s = snap?.[col] || {};
    const ids = new Set([...Object.keys(s), ...Object.keys(data[col])]);
    for (const id of ids) {
      if (col === 'shared' && id.startsWith('dev_')) continue; // список устройств — не данные
      const a = s[id] && !s[id].deleted ? s[id] : null;
      const b = data[col][id] && !data[col][id].deleted ? data[col][id] : null;
      if (a && (!b || !sameRecord(a, b))) write(col, { ...a, id, updatedAt: stamp, by: local.deviceId });
      else if (!a && b) write(col, { id, deleted: true, updatedAt: stamp, by: local.deviceId });
    }
  }
  touch();
  persist();
  notify();
  return changed;
}

/** Ключи «надгробий» старше N дней, которые уже ушли на сервер: их можно стереть совсем. */
export function oldTombstones(maxAgeDays = 180) {
  const cutoff = now() - maxAgeDays * 864e5;
  const keys = [];
  for (const col of COLLECTIONS) {
    for (const [id, x] of Object.entries(data[col])) {
      if (x?.deleted && (x.updatedAt || 0) < cutoff && !dirty.has(`${col}/${id}`)) keys.push(`${col}/${id}`);
    }
  }
  return keys;
}
export function dropTombstones(keys) {
  for (const k of keys) {
    const [col, id] = k.split('/');
    if (data[col]?.[id]?.deleted) delete data[col][id];
  }
  touch();
  persist();
}

