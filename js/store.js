// Хранилище: локальные данные + очередь изменений для синхронизации.
// Каждая запись имеет id и updatedAt. Удаление = «надгробие» { id, deleted: true }.
// Слияние с сервером — по правилу «последняя запись побеждает» (по updatedAt).

import { uid, hash, today, parseDate, toISODate, addDays } from './utils.js';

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

  if (!local.initialized) {
    migrateLegacyLocal();
    seedDefaults();
    local.initialized = Date.now();
    saveLocal();
  }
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

// ---------- Базовые операции ----------

export const list = (col) => Object.values(data[col]).filter((x) => x && !x.deleted);
export const get = (col, id) => { const x = data[col][id]; return x && !x.deleted ? x : null; };

export function put(col, item, { silent = false, ts } = {}) {
  const rec = { ...item, id: item.id || uid(), updatedAt: ts ?? Date.now(), by: local.deviceId };
  data[col][rec.id] = rec;
  dirty.add(`${col}/${rec.id}`);
  persist();
  if (!silent) notify();
  return rec;
}

export function remove(col, id) {
  if (!data[col][id]) return;
  data[col][id] = { id, deleted: true, updatedAt: Date.now(), by: local.deviceId };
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
    currency: s.currency || 'PLN',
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
  return get('categories', tx.categoryId) || data.categories[tx.categoryId] || UNKNOWN_CAT;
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
  if (list('categories').length) return;
  DEFAULT_CATEGORIES.forEach(([type, name, icon, color], i) => {
    const id = categoryId(type, name);
    if (!data.categories[id]) put('categories', { id, type, name, icon, color, order: i }, { silent: true, ts: 1 });
  });
}

// ---------- Миграция со старой версии приложения ----------

const readOld = (k) => { try { return JSON.parse(localStorage.getItem(k) || 'null'); } catch { return null; } };

function migrateLegacyLocal() {
  const old = {
    transactions: readOld('transactions'),
    goals: readOld('goals'),
    categories: readOld('categories'),
    budgets: readOld('budgets'),
    recurring: readOld('recurringTransactions'),
    deleted: readOld('deletedTransactions'),
  };
  if (old.familyId === undefined) old.familyId = localStorage.getItem('familyId');
  if (old.familyId && !local.familyId) local.familyId = old.familyId;
  const n = importLegacy(old);
  if (n) local.migratedFromLegacy = n;
}

const SYSTEM_GOAL_CATS = ['Перевод в цель', 'Возврат из цели'];
const DEMO_TEMPLATE_IDS = /_template$/;

/** Импорт данных старого формата (из localStorage или из старой ветки Firebase).
 *  Записи получают детерминированные id и updatedAt=1, поэтому повторный импорт
 *  с другого устройства не создаёт дублей и не перетирает новые правки. */
export function importLegacy(old) {
  let count = 0;
  const toArr = (x) => (Array.isArray(x) ? x : x && typeof x === 'object' ? Object.values(x) : []);
  const deleted = new Set(toArr(old.deleted).concat(Object.keys(old.deletedMap || {})));
  const ensureCat = (type, name, icon, color) => {
    const nm = (name || '').trim() || (type === 'income' ? 'Другой доход' : 'Другое');
    const id = categoryId(type, nm);
    if (!data.categories[id]) {
      put('categories', { id, type, name: nm, icon: icon || (type === 'income' ? '💰' : '📦'), color: color && !['#10b981', '#ef4444'].includes(color) ? color : colorFor(nm) }, { silent: true, ts: 1 });
    }
    return id;
  };

  for (const c of toArr(old.categories)) {
    if (!c?.name || SYSTEM_GOAL_CATS.includes(c.name)) continue;
    ensureCat(c.type === 'income' ? 'income' : 'expense', c.name, c.icon, c.color);
  }

  const goalByName = new Map();
  for (const g of toArr(old.goals)) {
    if (!g?.name) continue;
    const id = 'm_' + (g.id || hash(g.name));
    goalByName.set(g.name, id);
    if (data.goals[id]) continue;
    put('goals', {
      id, name: g.name, icon: '🎯', target: Number(g.targetAmount) || 0,
      initial: Number(g.currentAmount) || 0, deadline: g.date || '',
      createdAt: Number(g.id) || Date.now(),
    }, { silent: true, ts: 1 });
    count++;
  }

  for (const t of toArr(old.transactions)) {
    if (!t || !t.amount || !t.id) continue;
    if (deleted.has(t.id) || (t.firebaseId && deleted.has(t.firebaseId))) continue;
    const id = 'm_' + String(t.id).replace(/[.#$/[\]]/g, '_');
    if (data.transactions[id]) continue;
    const amount = Math.abs(Number(t.amount));
    const person = t.person === 'system' || !t.person ? COMMON : t.person;
    const base = {
      id, amount, person, note: t.description || '', date: (t.date || '').slice(0, 10) || today(),
      createdAt: Date.parse(t.createdAt) || Number(String(t.id).slice(0, 13)) || Date.now(),
    };
    if (SYSTEM_GOAL_CATS.includes(t.category)) {
      // Старые переводы в цели: учитываем только в балансе, сумма цели уже в goal.initial
      put('transactions', { ...base, type: 'goal', goalId: null, amount: t.category === 'Перевод в цель' ? amount : -amount, legacy: true }, { silent: true, ts: 1 });
    } else {
      const type = t.type === 'income' ? 'income' : 'expense';
      put('transactions', { ...base, type, categoryId: ensureCat(type, t.category) }, { silent: true, ts: 1 });
    }
    count++;
  }

  for (const b of toArr(old.budgets)) {
    if (!b?.category || !(b.limit > 0)) continue;
    const cid = ensureCat('expense', b.category);
    const id = 'b_' + cid;
    if (!data.budgets[id]) put('budgets', { id, categoryId: cid, limit: Number(b.limit) }, { silent: true, ts: 1 });
  }

  for (const r of toArr(old.recurring)) {
    if (!r?.amount || !r.id) continue;
    const id = 'm_' + r.id;
    if (data.recurring[id]) continue;
    const type = r.type === 'income' ? 'income' : 'expense';
    const freq = ['weekly', 'yearly'].includes(r.frequency) ? r.frequency : 'monthly';
    put('recurring', {
      id, name: r.name || r.description || 'Платёж', type, amount: Number(r.amount),
      categoryId: ensureCat(type, r.category), person: r.person || COMMON, note: r.description || '',
      freq, day: Number(r.dayOfMonth) || 1, weekday: Number(r.dayOfWeek) || 1, month: Number(r.monthOfYear) || 0,
      nextDate: r.nextDate || addDays(today(), 1), active: r.isActive !== false,
    }, { silent: true, ts: 1 });
  }

  if (count) notify();
  return count;
}

export function hasLegacyTemplates() {
  const t = readOld('templates');
  return Array.isArray(t) && t.some((x) => !DEMO_TEMPLATE_IDS.test(x.id));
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
  // Бэкап старой версии
  if (parsed?.transactions || parsed?.goals) {
    const n = importLegacy({
      transactions: parsed.transactions, goals: parsed.goals, categories: parsed.categories,
      budgets: parsed.budgets, recurring: parsed.recurringTransactions,
    });
    return `legacy:${n}`;
  }
  throw new Error('Неизвестный формат файла');
}

export function wipeLocal() {
  data = Object.fromEntries(COLLECTIONS.map((c) => [c, {}]));
  dirty = new Set();
  persist();
  notify();
}
