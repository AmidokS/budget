// Хранилище: локальные данные + очередь изменений для синхронизации.
// Каждая запись имеет id и updatedAt. Удаление = «надгробие» { id, deleted: true }.
// Слияние с сервером — по правилу «последняя запись побеждает» (по updatedAt).

import { uid, hash, today, parseDate, toISODate } from './utils.js';

export const COLLECTIONS = ['transactions', 'categories', 'goals', 'budgets', 'recurring', 'shared'];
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

const DEFAULT_CATEGORIES = [
  ['income', 'Зарплата', '💼', '#22c55e'],
  ['income', 'Подработка', '💻', '#10b981'],
  ['income', 'Премия', '🎁', '#14b8a6'],
  ['income', 'Подарки', '🎉', '#06b6d4'],
  ['income', 'Кэшбэк и проценты', '🏦', '#0ea5e9'],
  ['income', 'Другой доход', '💰', '#84cc16'],
  ['expense', 'Продукты', '🛒', '#f97316'],
  ['expense', 'Кафе и рестораны', '🍽️', '#ef4444'],
  ['expense', 'Транспорт', '🚗', '#eab308'],
  ['expense', 'Жильё и коммуналка', '🏠', '#8b5cf6'],
  ['expense', 'Связь и интернет', '📱', '#6366f1'],
  ['expense', 'Здоровье', '💊', '#ec4899'],
  ['expense', 'Одежда', '👕', '#d946ef'],
  ['expense', 'Развлечения', '🎬', '#f43f5e'],
  ['expense', 'Подписки', '📺', '#a855f7'],
  ['expense', 'Путешествия', '✈️', '#0ea5e9'],
  ['expense', 'Подарки', '🎁', '#fb7185'],
  ['expense', 'Дом и быт', '🧹', '#14b8a6'],
  ['expense', 'Другое', '📦', '#94a3b8'],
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
  try {
    localStorage.setItem(KEY, JSON.stringify({ data, dirty: [...dirty] }));
  } catch (e) { console.error('Хранилище переполнено?', e); }
};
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

export const list = (col) => Object.values(data[col]).filter((x) => x && !x.deleted);
export const get = (col, id) => { const x = data[col][id]; return x && !x.deleted ? x : null; };

export function put(col, item, { silent = false, ts } = {}) {
  const rec = { ...item, id: item.id || uid(), updatedAt: ts ?? now(), by: local.deviceId };
  data[col][rec.id] = rec;
  dirty.add(`${col}/${rec.id}`);
  persist();
  if (!silent) notify();
  return rec;
}

export function remove(col, id) {
  if (!data[col][id]) return;
  data[col][id] = { id, deleted: true, updatedAt: now(), by: local.deviceId };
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

// ---------- Общие настройки семьи ----------

export function shared() {
  const s = get('shared', 'main') || {};
  return {
    people: s.people?.length ? s.people : DEFAULT_PEOPLE,
    currency: ['PLN', 'UAH', 'USD', 'EUR'].includes(s.currency) ? s.currency : 'PLN',
    totalLimit: s.totalLimit || 0,
  };
}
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

export function goalSaved(goal) {
  let s = goal.initial || 0;
  for (const t of list('transactions')) if (t.type === 'goal' && t.goalId === goal.id) s += t.amount;
  return Math.round(s * 100) / 100;
}

export const goals = () => list('goals').sort((a, b) => (a.done ? 1 : 0) - (b.done ? 1 : 0) || (a.createdAt || 0) - (b.createdAt || 0));
export const budgets = () => list('budgets');
export const recurring = () => list('recurring').sort((a, b) => (a.nextDate || '').localeCompare(b.nextDate || ''));

// ---------- Регулярные платежи ----------

export function nextOccurrence(r, fromIso) {
  // Следующая дата строго после fromIso (или равная, если inclusive)
  const from = parseDate(fromIso);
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
export function runRecurring() {
  const t = today();
  let created = 0;
  for (const r of recurring()) {
    if (!r.active || !r.nextDate) continue;
    let next = r.nextDate, guard = 0;
    while (next <= t && guard++ < 60) {
      const id = `r_${r.id}_${next}`;
      if (!data.transactions[id]) {
        put('transactions', {
          id, type: r.type, amount: r.amount, categoryId: r.categoryId, person: r.person,
          note: r.note || r.name, date: next, createdAt: Date.now(), recurringId: r.id,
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
  if (categories('expense').length && categories('income').length) return;
  DEFAULT_CATEGORIES.forEach(([type, name, icon, color], i) => {
    const id = categoryId(type, name);
    if (!data.categories[id]) put('categories', { id, type, name, icon, color, order: i }, { silent: true, ts: 1 });
  });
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

export function wipeLocal() {
  data = Object.fromEntries(COLLECTIONS.map((c) => [c, {}]));
  dirty = new Set();
  persist();
  notify();
}
