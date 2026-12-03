// Запасы дома: что есть и сколько, что должно быть всегда (заканчивается — само попадает в список покупок),
// сроки годности. Купили по списку — запас прибавляется сам. Хранится в shared с id pan_…
// Только расчёты и запись (проверяют тесты), экраны — в pantry-views.js.

import * as store from './store.js';
import { uid, today, parseDate } from './utils.js';
import { guessCat, norm, unitOf, qtyFromText, fmtQty, catOrder } from './groceries.js';

const r2 = (n) => Math.round(n * 100) / 100;
const daysTo = (a, b) => Math.round((parseDate(b) - parseDate(a)) / 864e5);
const cap = (s) => s.charAt(0).toUpperCase() + s.slice(1);

export const pantry = () => store.list('shared').filter((x) => x.kind === 'pantry')
  .sort((a, b) => catOrder(a.cat) - catOrder(b.cat) || a.name.localeCompare(b.name, 'ru'));
export const findPantry = (name) => { const n = norm(name); return store.list('shared').find((x) => x.kind === 'pantry' && norm(x.name) === n) || null; };
export const qtyText = (x) => (x.qty == null ? '' : fmtQty(x.qty, x.unit));

/** Есть ли уже в списке покупок (не купленное). */
export const inShopList = (name) => { const n = norm(name); return store.list('shared').some((x) => x.kind === 'shop' && !x.done && norm(x.name) === n); };

/** Состояние: закончилось, заканчивается (для «всегда дома»), срок годности вышел или скоро (дней до срока). */
export function pantryState(x, t = today()) {
  const days = x.expires ? daysTo(t, x.expires) : null;
  return {
    out: x.qty === 0,
    low: !!x.must && x.qty != null && x.qty <= (x.low ?? unitOf(x.unit).low),
    expired: days != null && days < 0,
    expSoon: days != null && days >= 0 && days <= 3,
    days,
  };
}

/** «Всегда дома», которые закончились или заканчиваются. */
export const needItems = () => pantry().filter((x) => pantryState(x).low);
/** Срок годности вышел или выйдет в ближайшие дни (при наличии). */
export const expiring = (within = 3, t = today()) => pantry()
  .filter((x) => x.expires && x.qty !== 0 && daysTo(t, x.expires) <= within).sort((a, b) => a.expires.localeCompare(b.expires));

export function savePantry(data) {
  const cur = data.id ? store.get('shared', data.id) : null;
  const unit = data.unit || cur?.unit || 'шт';
  const name = cap(String(data.name ?? cur?.name ?? '').trim()).slice(0, 50);
  const qty = data.qty === '' || data.qty == null || Number.isNaN(Number(data.qty)) ? null : Math.max(0, r2(Number(data.qty)));
  const low = data.low === '' || data.low == null ? unitOf(unit).low : Math.max(0, r2(Number(data.low)));
  return store.put('shared', {
    ...(cur || {}), id: cur?.id || 'pan_' + uid(), kind: 'pantry', name,
    cat: data.cat || cur?.cat || guessCat(name), qty, unit, must: !!data.must, low,
    expires: data.expires || '', where: String(data.where || '').trim().slice(0, 30), note: String(data.note || '').trim().slice(0, 200),
    pack: data.pack ?? cur?.pack ?? null, updatedAt: Date.now(), updatedBy: store.me(), createdAt: cur?.createdAt || Date.now(),
  });
}

/** В список покупок (если ещё нет): с пометкой, что заканчивается дома. Возвращает id пункта или null. */
export function addToShop(x, note = 'заканчивается дома') {
  if (inShopList(x.name)) return null;
  const id = 'shop_' + uid();
  store.put('shared', { id, kind: 'shop', name: x.name, qty: '', where: x.where || '', note, cat: x.cat, who: store.me(), urgent: false, done: false, createdAt: Date.now(), fromPantry: x.id });
  return id;
}

/** Поменять количество. «Всегда дома» стало «заканчивается» — само в список покупок: { item, shopId }. */
export function setQty(id, qty) {
  const x = store.get('shared', id);
  if (!x) return null;
  const before = pantryState(x);
  const item = store.put('shared', { ...x, qty: qty == null ? null : Math.max(0, r2(qty)), updatedAt: Date.now(), updatedBy: store.me() });
  const shopId = !before.low && pantryState(item).low ? addToShop(item) : null;
  return { item, shopId };
}

/** Кнопки − и +: на шаг единицы (1 шт, 0,5 кг, 100 г). Неизвестное количество с «−» становится нулём. */
export function stepPantry(id, dir) {
  const x = store.get('shared', id);
  if (!x) return null;
  const step = unitOf(x.unit).step;
  return setQty(id, x.qty == null ? (dir > 0 ? step : 0) : x.qty + dir * step);
}

/** Сколько прибавить, когда купили: из поля «Сколько» в списке (если та же единица), иначе как обычно покупаем. */
const PACK = { шт: 1, пачка: 1, упаковка: 1, бутылка: 1, банка: 1, рулон: 4, кг: 1, г: 500, л: 1, мл: 500 };

/** Купили по списку — прибавить к запасу. Возвращает, что было (чтобы вернуть, если отметили по ошибке), или null. */
export function restock(shopItem) {
  const p = findPantry(shopItem.name);
  if (!p) return null;
  const q = qtyFromText(shopItem.qty);
  const exact = q && (!q.unit || q.unit === p.unit);
  const add = exact ? q.qty : p.pack || PACK[p.unit] || 1;
  const st = pantryState(p);
  const was = { id: p.id, qty: p.qty, expires: p.expires || '' };
  // старый срок годности к новой покупке не относится, если запас кончился или срок вышел
  const expires = p.qty === 0 || p.qty == null || st.expired ? '' : p.expires || '';
  store.put('shared', { ...p, qty: r2((p.qty || 0) + add), expires, pack: exact ? q.qty : p.pack ?? null, updatedAt: Date.now(), updatedBy: store.me() });
  return was;
}

/** Отметку «куплено» сняли — вернуть запас как был. */
export function unrestock(was) {
  const p = was && store.get('shared', was.id);
  if (p) store.put('shared', { ...p, qty: was.qty, expires: was.expires, updatedAt: Date.now() });
}

/** Базовые запасы для начала: всё «всегда дома», количество — укажете сами. */
export const STARTER_PANTRY = [
  { name: 'Соль', unit: 'пачка' }, { name: 'Сахар', unit: 'пачка' }, { name: 'Мука', unit: 'пачка' },
  { name: 'Подсолнечное масло', unit: 'бутылка' }, { name: 'Рис', unit: 'пачка' }, { name: 'Гречка', unit: 'пачка' },
  { name: 'Макароны', unit: 'пачка' }, { name: 'Яйца', unit: 'шт', low: 4, pack: 10 }, { name: 'Молоко', unit: 'л', low: 1 },
  { name: 'Чай', unit: 'пачка' }, { name: 'Кофе', unit: 'пачка' },
  { name: 'Туалетная бумага', unit: 'рулон', low: 2, pack: 8 }, { name: 'Бумажные полотенца', unit: 'рулон', low: 1, pack: 2 },
  { name: 'Средство для посуды', unit: 'бутылка' }, { name: 'Стиральный порошок', unit: 'упаковка' },
  { name: 'Мусорные пакеты', unit: 'упаковка' }, { name: 'Мыло', unit: 'шт' }, { name: 'Зубная паста', unit: 'шт' }, { name: 'Шампунь', unit: 'бутылка' },
];
export function addStarterPantry(names) {
  const want = new Set(names.map(norm));
  let n = 0;
  for (const x of STARTER_PANTRY) {
    if (!want.has(norm(x.name)) || findPantry(x.name)) continue;
    savePantry({ ...x, qty: null, must: true });
    n++;
  }
  return n;
}
