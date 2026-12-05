// Общий список покупок: один добавил — второй видит у себя и покупает по дороге.
// Пункты хранятся в коллекции shared с id «shop_…» (синхронизируются как всё остальное, правила базы менять не нужно).
// Товары разложены по отделам магазина; купили — запас дома прибавляется сам (pantry.js).

import * as store from './store.js';
import { openSheet, closeSheet, toast, haptic } from './ui.js';
import { transactionSheet } from './forms.js';
import { card, houseTabs } from './view-kit.js';
import { CATS, catOf, catOrder, guessCat, norm, parseQty, splitItems } from './groceries.js';
import { findPantry, needItems, inShopList, addToShop, restock, unrestock, qtyText } from './pantry.js';
import { esc, uid, plural, today } from './utils.js';
import { usualShop } from './extras.js';

const PREFIX = 'shop_';

export const shopItems = () => store.list('shared').filter((x) => x.kind === 'shop');
export const shopTodo = () => shopItems().filter((x) => !x.done)
  .sort((a, b) => (b.urgent ? 1 : 0) - (a.urgent ? 1 : 0) || (a.createdAt || 0) - (b.createdAt || 0));
const shopDone = () => shopItems().filter((x) => x.done).sort((a, b) => (b.doneAt || 0) - (a.doneAt || 0));
const catKey = (x) => x.cat || guessCat(x.name);

/** Что покупали раньше (для подсказок), без того, что уже в списке. */
function frequent() {
  const now = new Set(shopTodo().map((x) => norm(x.name)));
  const hist = store.getLocal('shopHistory') || {};
  return Object.entries(hist).filter(([k]) => !now.has(norm(k))).sort((a, b) => b[1].n - a[1].n).slice(0, 10).map(([, v]) => v.name);
}
function remember(name) {
  const hist = { ...(store.getLocal('shopHistory') || {}) };
  const k = name.toLowerCase();
  hist[k] = { name, n: (hist[k]?.n || 0) + 1 };
  const keys = Object.keys(hist);
  if (keys.length > 80) delete hist[keys.sort((a, b) => hist[a].n - hist[b].n)[0]];
  store.setLocal('shopHistory', hist);
}

/** Добавить один или несколько пунктов: «молоко 2 л, хлеб, яйца 10» — количество отдельно от названия. */
export function addItems(text, { urgent = false } = {}) {
  const have = new Set(shopTodo().map((x) => norm(x.name)));
  let added = 0;
  for (const raw of splitItems(text)) {
    const p = parseQty(raw);
    if (!p.name || have.has(norm(p.name))) continue;
    have.add(norm(p.name));
    const home = findPantry(p.name);
    store.put('shared', { id: PREFIX + uid(), kind: 'shop', name: p.name.slice(0, 60), qty: p.text, where: home?.where || '', cat: home?.cat || '', who: store.me(), urgent, done: false, createdAt: Date.now() });
    remember(p.name); added++;
  }
  return added;
}

/** Продукты из меню: [{ name, note }] — каждый со своей заметкой («для: плов, борщ»), без тех, что уже в списке. */
export function addProducts(items) {
  const have = new Set(shopTodo().map((x) => norm(x.name)));
  let added = 0;
  for (const it of items) {
    const name = String(it.name || '').trim();
    if (!name || have.has(norm(name))) continue;
    have.add(norm(name));
    store.put('shared', { id: PREFIX + uid(), kind: 'shop', name: name.slice(0, 60), note: String(it.note || '').slice(0, 100), who: store.me(), urgent: false, done: false, createdAt: Date.now() });
    remember(name); added++;
  }
  return added;
}

/** Купленное старше недели убираем само — список не разрастается. */
function pruneDone() {
  const old = Date.now() - 7 * 864e5;
  for (const x of shopDone()) if ((x.doneAt || 0) < old) store.remove('shared', x.id);
}

const ago = (ts) => {
  if (!ts) return '';
  const min = Math.round((Date.now() - ts) / 60000);
  if (min < 1) return 'только что';
  if (min < 60) return `${min} мин назад`;
  const h = Math.round(min / 60);
  if (h < 24) return `${h} ${plural(h, 'час', 'часа', 'часов')} назад`;
  const d = Math.round(h / 24);
  return d === 1 ? 'вчера' : `${d} ${plural(d, 'день', 'дня', 'дней')} назад`;
};

// ---------- Экран ----------

let whereFilter = ''; // показывать только этот магазин

export const setShopWhere = (v) => { whereFilter = whereFilter === v ? '' : v; };

export function shopView() {
  pruneDone();
  const all = shopTodo();
  const done = shopDone();
  const meId = store.me();
  const lastSeen = store.getLocal('shopSeen') || 0;
  store.setLocalQuiet('shopSeen', Date.now());   // всё, что добавил второй человек, теперь «просмотрено» (без перерисовки)
  // магазины: фильтр, если товары разнесены хотя бы по одному магазину
  const shops = [...new Map(all.filter((x) => x.where).map((x) => [norm(x.where), x.where])).values()];
  if (whereFilter && !shops.some((w) => norm(w) === norm(whereFilter))) whereFilter = '';
  const todo = whereFilter ? all.filter((x) => !x.where || norm(x.where) === norm(whereFilter)) : all;
  const need = needItems().filter((x) => !inShopList(x.name));
  const freq = frequent().filter((n) => !need.some((x) => norm(x.name) === norm(n)));

  const row = (x) => {
    const fresh = x.who !== meId && x.createdAt > lastSeen;
    const home = !x.done && findPantry(x.name);
    const meta = [x.where && !whereFilter ? `📍 ${esc(x.where)}` : '', home && home.qty != null ? `дома: ${esc(qtyText(home))}` : '', x.note ? esc(x.note) : '',
      x.who !== meId && !x.done ? `${esc(store.personName(x.who))}, ${ago(x.createdAt)}` : ''].filter(Boolean).join(' · ');
    const pend = pending.has(x.id);
    return `<div class="shop-row ${x.done ? 'done' : ''} ${pend ? 'pending' : ''} ${fresh ? 'fresh' : ''}">
      <button class="shop-check" data-action="shopToggle" data-id="${x.id}" aria-label="${x.done ? 'Вернуть в список' : 'Куплено'}: ${esc(x.name)}">${x.done || pend ? '✓' : ''}</button>
      <button class="shop-name" data-action="shopEdit" data-id="${x.id}"><b>${x.urgent && !x.done ? '⚡ ' : ''}${esc(x.name)}${x.qty ? ` <span class="shop-qty">${esc(x.qty)}</span>` : ''}</b>${meta ? `<small>${meta}</small>` : ''}</button>
    </div>`;
  };
  // по отделам: как идёшь по магазину; срочное — сверху своего отдела
  const groups = new Map();
  for (const x of todo) { const k = catKey(x); if (!groups.has(k)) groups.set(k, []); groups.get(k).push(x); }
  const sections = [...groups.entries()].sort((a, b) => catOrder(a[0]) - catOrder(b[0]))
    .map(([k, xs]) => `${groups.size > 1 ? `<div class="shop-sec">${catOf(k).icon} ${catOf(k).name}</div>` : ''}${xs.map(row).join('')}`).join('');
  const doneToday = done.filter((x) => (x.doneAt || 0) > Date.now() - 12 * 3600e3).length;

  return `<div class="view">
    ${houseTabs('')}
    <form class="shop-add" id="shopAdd" autocomplete="off">
      <input class="input" name="item" id="shopInput" placeholder="Что купить? молоко 2 л, хлеб" enterkeyhint="done" maxlength="200">
      <button class="btn primary" type="submit" aria-label="Добавить">+</button>
    </form>
    ${need.length ? `<div class="shop-need"><span class="small">🏠 Заканчивается дома</span><div class="chips scroll">
      ${need.length > 1 ? `<button class="chip on" data-action="pantryAllToShop">+ Всё (${need.length})</button>` : ''}${need.map((x) => `<button class="chip warn" data-action="pantryToShop" data-id="${x.id}"><span class="dot"></span>${esc(x.name)}</button>`).join('')}</div></div>` : ''}
    ${freq.length ? `<div class="chips scroll">${freq.map((n) => `<button class="chip" data-action="shopQuick" data-name="${esc(n)}">+ ${esc(n)}</button>`).join('')}</div>` : ''}
    ${shops.length ? `<div class="chips scroll">${shops.map((w) => `<button class="chip ${norm(w) === norm(whereFilter) ? 'on' : ''}" data-action="shopWhere" data-v="${esc(w)}">📍 ${esc(w)} · ${all.filter((x) => norm(x.where || '') === norm(w)).length}</button>`).join('')}</div>` : ''}
    ${todo.length
      ? card(`Купить · ${todo.length}${whereFilter ? ` в ${esc(whereFilter)}` : ''}`, doneToday ? `<span class="small dim">куплено ${doneToday}</span>` : '', sections, { tight: true })
      : all.length ? `<p class="hint center">В «${esc(whereFilter)}» больше ничего — снимите фильтр, чтобы увидеть остальное.</p>`
      // всё куплено — следующий шаг один: записать трату. Кнопка сверху, а не под списком купленного
      : done.length ? `<div class="card center" style="padding:18px"><b>Всё куплено 🎉</b>
          <button class="btn primary full" style="margin-top:12px" data-action="shopToExpense">🧾 Записать покупку в расходы</button></div>`
      : `<div class="empty"><span class="em">🛒</span><b>Список пуст</b><p>Добавьте, что нужно купить — ${esc(store.personName(store.partner()))} увидит это у себя в приложении. Можно сразу с количеством: «яйца 10», «молоко 2 л».</p></div>`}
    ${done.length ? card(`Куплено · ${done.length}`, `<button class="link" data-action="shopClear">Очистить</button>`, done.slice(0, 30).map(row).join('')
      + (todo.length || all.length ? `<div style="padding:6px 18px 14px"><button class="btn ghost full sm" data-action="shopToExpense">🧾 Записать покупку в расходы</button></div>` : ''), { tight: true }) : ''}
    ${all.length || done.length ? '<p class="hint">💡 Товары разложены по отделам магазина. Купили — отметьте кружок: если товар есть в «Запасах», дома его станет больше само.</p>' : ''}
  </div>`;
}

export function bindShop(view) {
  const form = view.querySelector('#shopAdd');
  if (!form) return;
  form.addEventListener('submit', (e) => {
    e.preventDefault();
    const n = addItems(form.item.value);
    if (n) { haptic(); form.item.value = ''; } else if (form.item.value.trim()) toast('Уже есть в списке');
    setTimeout(() => view.querySelector('#shopInput')?.focus(), 50);
  });
}

// ---------- Действия ----------

// Отметили «куплено» — строка зачёркивается на месте и уходит вниз через 2,5 с: список не прыгает под пальцем.
// Нажали ещё раз за это время — отметка снимается.
const pending = new Map();
const PENDING_MS = 2500;
function markRow(id, on) {
  const b = document.querySelector(`#view .shop-check[data-id="${id}"]`);
  b?.closest('.shop-row')?.classList.toggle('pending', on);
  if (b) b.textContent = on ? '✓' : '';
}

export function toggleItem(id) {
  const x = store.get('shared', id);
  if (!x) return;
  haptic();
  if (pending.has(id)) { clearTimeout(pending.get(id)); pending.delete(id); markRow(id, false); return; }
  if (!x.done) {
    pending.set(id, setTimeout(() => { pending.delete(id); buy(id); }, PENDING_MS));
    markRow(id, true);
    return;
  }
  if (x.restocked) unrestock(x.restocked);
  store.put('shared', { ...x, done: false, doneBy: null, doneAt: null, restocked: null });
}

function buy(id) {
  const x = store.get('shared', id);
  if (!x || x.done) return;
  // купили — прибавить к запасу дома
  const was = restock(x);
  store.put('shared', { ...x, done: true, doneBy: store.me(), doneAt: Date.now(), restocked: was });
  const home = was && store.get('shared', was.id);
  if (!shopTodo().length) toast('Всё куплено 🎉', { type: 'success' });
  else if (home) toast(`${home.name}: дома теперь ${qtyText(home)}`, { timeout: 2500 });
}

export function clearDone() {
  const done = shopDone();
  done.forEach((x) => store.remove('shared', x.id));
  toast(`Убрано: ${done.length}`, { action: 'Вернуть', onAction: () => done.forEach((x) => store.put('shared', { ...x })), timeout: 5000 });
}

/** «Заканчивается дома» → в список. */
export function pantryToShop(id) {
  const p = store.get('shared', id);
  if (p && addToShop(p)) { haptic(); toast(`${p.name} — в списке`, { timeout: 2000 }); }
}
export function pantryAllToShop() {
  const n = needItems().filter((x) => addToShop(x)).length;
  if (n) { haptic(); toast(`В список +${n}`, { type: 'success' }); }
}

/** Купленное → одна трата из общих денег: «Biedronka: молоко, хлеб…». Только бытовое и гигиена — «Дом и быт», иначе «Продукты».
 *  Записали — эти пункты убираются из «Куплено» (можно вернуть). */
export function doneToExpense() {
  const recent = shopDone().filter((x) => (x.doneAt || 0) > Date.now() - 3 * 864e5);
  const done = recent.length ? recent : shopDone();
  const names = done.map((x) => x.name);
  const list = names.length > 4 ? `${names.slice(0, 3).join(', ')} и ещё ${names.length - 3}` : names.join(', ');
  const note = `${usualShop()}: ${list}`;
  const household = done.length && done.every((x) => ['home', 'care'].includes(catKey(x)));
  const categoryId = (household && store.categoryId('expense', 'Дом и быт')) || store.categoryId('expense', 'Продукты');
  transactionSheet(null, { type: 'expense', scope: 'shared', wallet: store.defaultWallet(store.me()), note, date: today(), categoryId,
    onSaved: () => {
      done.forEach((x) => store.remove('shared', x.id));
      setTimeout(() => toast('Купленное убрано из списка', { action: 'Вернуть', onAction: () => done.forEach((x) => store.put('shared', { ...x })), timeout: 5000 }), 600);
    } });
}

export function itemSheet(id) {
  const x = store.get('shared', id);
  if (!x) return;
  const home = findPantry(x.name);
  const cat = catKey(x);
  openSheet({
    title: x.done ? 'Куплено' : 'Купить',
    body: `<form autocomplete="off">
      <label class="field"><span class="label">Что</span><input class="input" name="name" maxlength="60" value="${esc(x.name)}"></label>
      <div class="row gap">
        <label class="field grow"><span class="label">Сколько</span><input class="input" name="qty" maxlength="20" value="${esc(x.qty || '')}" placeholder="2 шт, 1 кг"></label>
        <label class="field grow"><span class="label">Где</span><input class="input" name="where" maxlength="30" value="${esc(x.where || '')}" placeholder="Biedronka, Rossmann"></label>
      </div>
      <label class="field"><span class="label">Отдел</span><select class="input" name="cat">${CATS.map((c) => `<option value="${c.k}" ${c.k === cat ? 'selected' : ''}>${c.icon} ${c.name}</option>`).join('')}</select></label>
      <label class="field"><span class="label">Заметка</span><input class="input" name="note" maxlength="100" value="${esc(x.note || '')}" placeholder="бренд, вкус, что важно"></label>
      <label class="switch-row"><input type="checkbox" name="urgent" ${x.urgent ? 'checked' : ''}><span>⚡ Срочно — сверху своего отдела</span></label>
      <p class="hint">${home ? `🏠 Дома: ${home.qty == null ? 'сколько — не указано' : esc(qtyText(home))}. ` : ''}Добавил(а) ${esc(store.personName(x.who))} ${ago(x.createdAt)}${x.done ? ` · купил(а) ${esc(store.personName(x.doneBy))} ${ago(x.doneAt)}` : ''}</p>
      ${home ? '' : '<button type="button" class="btn ghost full sm" id="shopTrack">🏠 Следить, сколько осталось дома</button>'}
      <div class="form-actions">
        <button type="button" class="btn danger" id="shopDel" aria-label="Удалить">🗑</button>
        <button class="btn primary grow" type="submit">Сохранить</button>
      </div>
    </form>`,
    onMount(body) {
      const form = body.querySelector('form');
      const save = () => {
        const name = form.name.value.trim();
        if (!name) return null;
        return store.put('shared', { ...x, name, qty: form.qty.value.trim(), where: form.where.value.trim(), cat: form.cat.value === guessCat(name) ? '' : form.cat.value, note: form.note.value.trim(), urgent: form.urgent.checked });
      };
      form.addEventListener('submit', (e) => { e.preventDefault(); if (save()) closeSheet(); });
      body.querySelector('#shopTrack')?.addEventListener('click', () => {
        const s = save() || x;
        closeSheet(true);
        import('./pantry-views.js').then((p) => p.pantrySheet(null, { name: s.name, where: s.where, cat: s.cat || guessCat(s.name), must: true }));
      });
      body.querySelector('#shopDel').addEventListener('click', () => {
        store.remove('shared', x.id); closeSheet(true);
        toast('Удалено', { action: 'Вернуть', onAction: () => store.put('shared', { ...x }), timeout: 5000 });
      });
    },
  });
}

/** Быстро добавить из любого места (меню «+»). */
export function quickAddSheet() {
  openSheet({
    title: '🛒 В список покупок',
    body: `<form autocomplete="off">
      <input class="input" name="item" placeholder="Молоко 2 л, хлеб, яйца 10" maxlength="200" enterkeyhint="done">
      <label class="switch-row"><input type="checkbox" name="urgent"><span>⚡ Срочно</span></label>
      <div class="form-actions"><button class="btn primary grow" type="submit">Добавить</button></div>
    </form>`,
    onMount(body) {
      const form = body.querySelector('form');
      setTimeout(() => form.item.focus(), 280);
      form.addEventListener('submit', (e) => {
        e.preventDefault();
        const n = addItems(form.item.value, { urgent: form.urgent.checked });
        closeSheet();
        if (n) toast(`В списке +${n}`, { type: 'success', action: 'Открыть', onAction: () => { location.hash = '#/shop'; } });
      });
    },
  });
}

/** Сколько покупок добавил второй человек с последнего захода в список — точка на кнопке «Дом». */
export function freshFromPartner() {
  const lastSeen = store.getLocal('shopSeen') || 0;
  return shopTodo().filter((x) => x.who !== store.me() && x.createdAt > lastSeen).length;
}
