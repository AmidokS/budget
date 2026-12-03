// Общий список покупок: один добавил — второй видит у себя и покупает по дороге.
// Пункты хранятся в коллекции shared с id «shop_…» (синхронизируются как всё остальное, правила базы менять не нужно).

import * as store from './store.js';
import { openSheet, closeSheet, toast, haptic } from './ui.js';
import { transactionSheet } from './forms.js';
import { card, houseTabs } from './view-kit.js';
import { esc, uid, plural, today } from './utils.js';

const PREFIX = 'shop_';

export const shopItems = () => store.list('shared').filter((x) => x.kind === 'shop');
export const shopTodo = () => shopItems().filter((x) => !x.done)
  .sort((a, b) => (b.urgent ? 1 : 0) - (a.urgent ? 1 : 0) || (a.createdAt || 0) - (b.createdAt || 0));
const shopDone = () => shopItems().filter((x) => x.done).sort((a, b) => (b.doneAt || 0) - (a.doneAt || 0));

/** Что покупали раньше (для подсказок), без того, что уже в списке. */
function frequent() {
  const now = new Set(shopTodo().map((x) => x.name.toLowerCase()));
  const hist = store.getLocal('shopHistory') || {};
  return Object.entries(hist).filter(([k]) => !now.has(k)).sort((a, b) => b[1].n - a[1].n).slice(0, 10).map(([, v]) => v.name);
}
function remember(name) {
  const hist = { ...(store.getLocal('shopHistory') || {}) };
  const k = name.toLowerCase();
  hist[k] = { name, n: (hist[k]?.n || 0) + 1 };
  const keys = Object.keys(hist);
  if (keys.length > 80) delete hist[keys.sort((a, b) => hist[a].n - hist[b].n)[0]];
  store.setLocal('shopHistory', hist);
}

/** Добавить один или несколько пунктов: «молоко, хлеб, яйца 10». */
export function addItems(text, { urgent = false } = {}) {
  const names = String(text || '').split(/[,;\n]+/).map((s) => s.trim()).filter(Boolean).slice(0, 30);
  const have = new Map(shopTodo().map((x) => [x.name.toLowerCase(), x]));
  let added = 0;
  for (const raw of names) {
    const name = raw.charAt(0).toUpperCase() + raw.slice(1);
    if (have.has(name.toLowerCase())) continue;
    store.put('shared', { id: PREFIX + uid(), kind: 'shop', name: name.slice(0, 60), who: store.me(), urgent, done: false, createdAt: Date.now() });
    remember(name); added++;
  }
  return added;
}

/** Продукты из меню: [{ name, note }] — каждый со своей заметкой («для: плов, борщ»), без тех, что уже в списке. */
export function addProducts(items) {
  const have = new Set(shopTodo().map((x) => x.name.toLowerCase()));
  let added = 0;
  for (const it of items) {
    const name = String(it.name || '').trim();
    if (!name || have.has(name.toLowerCase())) continue;
    have.add(name.toLowerCase());
    store.put('shared', { id: PREFIX + uid(), kind: 'shop', name: name.slice(0, 60), note: String(it.note || '').slice(0, 100), who: store.me(), urgent: false, done: false, createdAt: Date.now() });
    remember(name); added++;
  }
  return added;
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

export function shopView() {
  const todo = shopTodo();
  const done = shopDone();
  const meId = store.me();
  const lastSeen = store.getLocal('shopSeen') || 0;
  store.setLocalQuiet('shopSeen', Date.now());   // всё, что добавил второй человек, теперь «просмотрено» (без перерисовки)
  const freq = frequent();
  const row = (x) => {
    const fresh = x.who !== meId && x.createdAt > lastSeen;
    const meta = [x.qty ? esc(x.qty) : '', x.where ? `📍 ${esc(x.where)}` : '', x.note ? esc(x.note) : '', x.who !== meId ? `добавил(а) ${esc(store.personName(x.who))}` : '', ago(x.createdAt)].filter(Boolean).join(' · ');
    return `<div class="shop-row ${x.done ? 'done' : ''} ${fresh ? 'fresh' : ''}">
      <button class="shop-check" data-action="shopToggle" data-id="${x.id}" aria-label="${x.done ? 'Вернуть в список' : 'Куплено'}">${x.done ? '✓' : ''}</button>
      <button class="shop-name" data-action="shopEdit" data-id="${x.id}"><b>${x.urgent && !x.done ? '⚡ ' : ''}${esc(x.name)}</b>${meta ? `<small>${meta}</small>` : ''}</button>
    </div>`;
  };
  return `<div class="view">
    ${houseTabs('')}
    <form class="shop-add" id="shopAdd" autocomplete="off">
      <input class="input" name="item" id="shopInput" placeholder="Что купить? Можно через запятую" enterkeyhint="done" maxlength="200">
      <button class="btn primary" type="submit" aria-label="Добавить">+</button>
    </form>
    ${freq.length ? `<div class="chips scroll">${freq.map((n) => `<button class="chip" data-action="shopQuick" data-name="${esc(n)}">+ ${esc(n)}</button>`).join('')}</div>` : ''}
    ${todo.length
      ? card(`Купить · ${todo.length}`, '', todo.map(row).join(''), { tight: true })
      : `<div class="empty"><span class="em">🛒</span><b>Список пуст</b><p>Добавьте, что нужно купить — ${esc(store.personName(store.partner()))} увидит это у себя в приложении.</p></div>`}
    ${done.length ? card(`Куплено · ${done.length}`, `<button class="link" data-action="shopClear">Очистить</button>`, done.slice(0, 30).map(row).join('')
      + `<div style="padding:6px 18px 14px"><button class="btn ghost full sm" data-action="shopToExpense">🧾 Записать покупку</button></div>`, { tight: true }) : ''}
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

export function toggleItem(id) {
  const x = store.get('shared', id);
  if (!x) return;
  haptic();
  store.put('shared', { ...x, done: !x.done, doneBy: x.done ? null : store.me(), doneAt: x.done ? null : Date.now() });
  if (!x.done && !shopTodo().length) toast('Всё куплено 🎉', { type: 'success' });
}

export function clearDone() {
  const done = shopDone();
  done.forEach((x) => store.remove('shared', x.id));
  toast(`Убрано: ${done.length}`, { action: 'Вернуть', onAction: () => done.forEach((x) => store.put('shared', { ...x })), timeout: 5000 });
}

/** Купленное → одна трата из общего котла (Продукты). Сам список купленного очищается кнопкой «Очистить». */
export function doneToExpense() {
  const done = shopDone().filter((x) => (x.doneAt || 0) > Date.now() - 3 * 864e5);
  const names = (done.length ? done : shopDone()).map((x) => x.name);
  const note = names.length > 4 ? `${names.slice(0, 3).join(', ')} и ещё ${names.length - 3}` : names.join(', ');
  transactionSheet(null, { type: 'expense', scope: 'shared', wallet: store.defaultWallet(store.me()), note, date: today(), categoryId: store.categoryId('expense', 'Продукты') });
}

export function itemSheet(id) {
  const x = store.get('shared', id);
  if (!x) return;
  openSheet({
    title: x.done ? 'Куплено' : 'Купить',
    body: `<form autocomplete="off">
      <label class="field"><span class="label">Что</span><input class="input" name="name" maxlength="60" value="${esc(x.name)}"></label>
      <div class="row gap">
        <label class="field grow"><span class="label">Сколько</span><input class="input" name="qty" maxlength="20" value="${esc(x.qty || '')}" placeholder="2 шт, 1 кг"></label>
        <label class="field grow"><span class="label">Где</span><input class="input" name="where" maxlength="30" value="${esc(x.where || '')}" placeholder="Lidl, Rossmann"></label>
      </div>
      <label class="field"><span class="label">Заметка</span><input class="input" name="note" maxlength="100" value="${esc(x.note || '')}" placeholder="бренд, вкус, что важно"></label>
      <label class="switch-row"><input type="checkbox" name="urgent" ${x.urgent ? 'checked' : ''}><span>⚡ Срочно — сверху списка</span></label>
      <p class="hint">Добавил(а) ${esc(store.personName(x.who))} ${ago(x.createdAt)}${x.done ? ` · купил(а) ${esc(store.personName(x.doneBy))} ${ago(x.doneAt)}` : ''}</p>
      <div class="form-actions">
        <button type="button" class="btn danger" id="shopDel" aria-label="Удалить">🗑</button>
        <button class="btn primary grow" type="submit">Сохранить</button>
      </div>
    </form>`,
    onMount(body) {
      const form = body.querySelector('form');
      form.addEventListener('submit', (e) => {
        e.preventDefault();
        const name = form.name.value.trim();
        if (!name) return;
        store.put('shared', { ...x, name, qty: form.qty.value.trim(), where: form.where.value.trim(), note: form.note.value.trim(), urgent: form.urgent.checked });
        closeSheet();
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
      <input class="input" name="item" placeholder="Молоко, хлеб, яйца" maxlength="200" enterkeyhint="done">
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

/** Карточка на главной: что купить, и сколько нового от второго человека. */
export function shopCard() {
  const todo = shopTodo();
  if (!todo.length) return '';
  const lastSeen = store.getLocal('shopSeen') || 0;
  const fresh = todo.filter((x) => x.who !== store.me() && x.createdAt > lastSeen).length;
  const names = todo.slice(0, 4).map((x) => `${x.urgent ? '⚡' : ''}${esc(x.name)}`).join(', ') + (todo.length > 4 ? ` и ещё ${todo.length - 4}` : '');
  return `<button class="shop-card" data-action="go" data-to="shop">
    <span class="em">🛒</span>
    <span class="t"><b>Купить · ${todo.length}${fresh ? ` <span class="badge">+${fresh} от ${esc(store.personName(store.partner()))}</span>` : ''}</b><small>${names}</small></span>
    <span class="rc-go">›</span></button>`;
}
