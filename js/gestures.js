// Жесты для телефона:
//  • свайп операции влево — удалить (с «Вернуть»), вправо — повторить сегодня;
//  • долгое нажатие на операцию — меню действий; долгое нажатие на «+» — быстрое меню;
//  • свайп по экрану влево/вправо — соседняя вкладка; свайп по названию месяца — другой месяц;
//  • потянуть вниз в самом верху — обновить данные.

import * as store from './store.js';
import { openSheet, closeSheet, haptic, toast } from './ui.js';
import * as forms from './forms.js';
import { inputValue, money } from './utils.js';
import { voiceAvailable } from './voice.js';

const TABS = ['home', 'money', 'shop', 'ops', 'analytics'];
const LONG = 480;          // мс до долгого нажатия
const ROW_ACT = 96;        // px — свайп операции срабатывает
const TAB_ACT = 80;        // px — свайп между вкладками

let suppressUntil = 0;     // после жеста гасим «клик», который браузер пришлёт следом
let refreshFn = async () => {};

const sheetOpen = () => !!document.querySelector('dialog[open]');
const page = () => location.hash.replace(/^#\/?/, '').split('/')[0] || 'home';

/** Есть ли под пальцем элемент с горизонтальной прокруткой (чипсы, графики) — тогда вкладки не листаем. */
function inHScroll(el) {
  for (let n = el; n && n !== document.body; n = n.parentElement) {
    if (n.matches?.('input, textarea, select, .seg, [data-no-swipe]')) return true;
    if (n.scrollWidth > n.clientWidth + 4 && /(auto|scroll)/.test(getComputedStyle(n).overflowX)) return true;
  }
  return false;
}

// ---------- Меню ----------

// Вид траты из меню операции: предлагаем все виды, кроме текущего (в т.ч. «обязательную» не теряем)
const SCOPE_MENU = [
  { v: 'personal', label: '🎈 Сделать личной', done: 'Теперь личная' },
  { v: 'shared', label: '🫙 Сделать общей', done: 'Теперь общая' },
  { v: 'fixed', label: '📌 Сделать обязательной', done: 'Теперь обязательная' },
];
const menuBtn = (id, label, extra = '') => `<button type="button" class="menu-btn ${extra}" data-m="${id}">${label}</button>`;

function txMenu(tx) {
  const cat = store.categoryOf(tx);
  const isExp = tx.type === 'expense';
  const scope = isExp ? store.scopeOf(tx) : null;
  openSheet({
    title: `${tx.type === 'transfer' ? '↔️ Перевод' : `${cat.icon} ${tx.note || cat.name}`} · ${money(Math.abs(tx.amount), { compact: true })}`,
    body: `<div class="menu-list">
      ${menuBtn('edit', '✏️ Изменить')}
      ${tx.type !== 'goal' && tx.type !== 'adjust' ? menuBtn('repeat', '🔁 Повторить сегодня') : ''}
      ${isExp ? SCOPE_MENU.filter((x) => x.v !== scope).map((x) => menuBtn(`scope:${x.v}`, x.label)).join('') : ''}
      ${menuBtn('delete', '🗑 Удалить', 'danger')}
    </div>`,
    onMount(body) {
      body.addEventListener('click', (e) => {
        const m = e.target.closest('[data-m]')?.dataset.m;
        if (!m) return;
        closeSheet(true);
        if (m === 'edit') forms.transactionSheet(tx);
        if (m === 'repeat') repeatTx(tx);
        if (m === 'delete') forms.deleteTransaction(tx);
        if (m.startsWith('scope:')) {
          const to = SCOPE_MENU.find((x) => x.v === m.slice(6));
          store.put('transactions', { ...tx, scope: to.v });
          toast(to.done, { type: 'success' });
        }
      });
    },
  });
}

function quickMenu() {
  openSheet({
    title: 'Быстро добавить',
    body: `<div class="menu-grid">
      ${menuBtn('expense', '<span>➖</span>Расход')}
      ${menuBtn('income', '<span>➕</span>Доход')}
      ${menuBtn('transfer', '<span>↔️</span>Перевод')}
      ${menuBtn('pocket', '<span>🎈</span>На карманные')}
      ${menuBtn('wish', '<span>🎁</span>Желание')}
      ${menuBtn('fixed', '<span>📌</span>Обязательная')}
      ${menuBtn('shop', '<span>🛒</span>В покупки')}
      ${menuBtn('shoplist', '<span>📝</span>Список покупок')}
      ${menuBtn('task', '<span>✅</span>Дело')}
      ${voiceAvailable() ? menuBtn('voice', '<span>🎙️</span>Голосом') : ''}
      ${menuBtn('canbuy', '<span>🤔</span>Можно ли купить?')}
    </div>`,
    onMount(body) {
      body.addEventListener('click', (e) => {
        const m = e.target.closest('[data-m]')?.dataset.m;
        if (!m) return;
        closeSheet(true);
        if (m === 'expense' || m === 'income') forms.transactionSheet(null, { type: m });
        if (m === 'fixed') forms.transactionSheet(null, { type: 'expense', scope: 'fixed' });
        if (m === 'transfer') forms.transferSheet();
        if (m === 'pocket') forms.pocketTopupSheet();
        if (m === 'shop') import('./shop.js').then((s) => s.quickAddSheet());
        if (m === 'shoplist') location.hash = '#/shop';
        if (m === 'task') import('./house-views.js').then((h) => h.taskSheet());
        if (m === 'wish') import('./wishes.js').then((w) => w.wishSheet());
        if (m === 'voice') forms.transactionSheet(null, { type: 'expense', voice: true });
        if (m === 'canbuy') import('./plan-views.js').then((p) => p.canBuySheet());
      });
    },
  });
}

function repeatTx(tx) {
  // пополнение карманных повторяем как пополнение карманных, а не как перевод между кошельками
  if (tx.type === 'transfer' && tx.pocket) { forms.pocketTopupSheet(tx.person, null, inputValue(tx.amount)); return; }
  if (tx.type === 'transfer') { forms.transferSheet(null, { from: tx.from, to: tx.to, amount: inputValue(tx.amount) }); return; }
  if (tx.type !== 'expense' && tx.type !== 'income') return;
  forms.transactionSheet(null, {
    type: tx.type, amount: inputValue(tx.amount), categoryId: tx.categoryId, note: tx.note || '',
    scope: tx.type === 'expense' ? store.scopeOf(tx) : undefined, wallet: tx.wallet, person: tx.person,
  });
}

// ---------- Обработка касаний ----------

let g = null;   // текущий жест

function reset() {
  if (!g) return;
  clearTimeout(g.timer);
  if (g.row) {
    g.row.style.transition = 'transform .22s var(--ease, ease)';
    g.row.style.transform = '';
    const bg = g.bg;
    setTimeout(() => bg?.remove(), 230);
    g.row.classList.remove('swiping');
  }
  const view = document.getElementById('view');
  if (view && g.tabMoved) { view.style.transition = 'transform .2s, opacity .2s'; view.style.transform = ''; view.style.opacity = ''; }
  const ptr = document.getElementById('ptr');
  if (ptr && !g.refreshing) { ptr.style.transition = 'transform .2s, opacity .2s'; ptr.style.transform = 'translate(-50%, -60px)'; ptr.style.opacity = '0'; }
  g = null;
}

function onStart(e) {
  if (e.touches.length !== 1 || sheetOpen()) { g = null; return; }
  const t = e.touches[0];
  const target = e.target;
  const row = target.closest('#view .item[data-action="editTx"]');
  const add = target.closest('.tab-add');
  g = {
    x0: t.clientX, y0: t.clientY, t0: Date.now(), axis: null, dx: 0, dy: 0, target,
    row: row || null, add: add || null, nav: target.closest('.navhead'),
    hscroll: inHScroll(target), top: (document.scrollingElement.scrollTop || 0) <= 0,
    inView: !!target.closest('#view'),
  };
  if (row || add) {
    g.timer = setTimeout(() => {
      if (!g || g.axis) return;
      haptic(); suppressUntil = Date.now() + 700;
      const id = g.row?.dataset.id;
      const isAdd = !!g.add;
      reset();
      if (isAdd) quickMenu();
      else { const tx = store.get('transactions', id); if (tx) txMenu(tx); }
    }, LONG);
  }
}

function onMove(e) {
  if (!g) return;
  const t = e.touches[0];
  g.dx = t.clientX - g.x0; g.dy = t.clientY - g.y0;
  if (!g.axis && (Math.abs(g.dx) > 10 || Math.abs(g.dy) > 10)) {
    clearTimeout(g.timer);
    g.axis = Math.abs(g.dx) > Math.abs(g.dy) * 1.2 ? 'x' : 'y';
  }
  if (g.axis === 'x' && g.row) {
    e.preventDefault();
    if (!g.bg) {
      const row = g.row;
      row.classList.add('swiping');
      row.style.transition = 'none';
      const bg = document.createElement('div');
      bg.className = 'swipe-bg';
      bg.style.top = `${row.offsetTop}px`; bg.style.height = `${row.offsetHeight}px`;
      bg.innerHTML = '<span class="l">🔁 Повторить</span><span class="r">Удалить 🗑</span>';
      if (getComputedStyle(row.parentElement).position === 'static') row.parentElement.style.position = 'relative';
      row.parentElement.insertBefore(bg, row);
      g.bg = bg;
    }
    const dx = Math.sign(g.dx) * Math.min(Math.abs(g.dx), 160);
    g.row.style.transform = `translateX(${dx}px)`;
    g.bg.dataset.dir = g.dx < 0 ? 'del' : 'rep';
    const ready = Math.abs(g.dx) >= ROW_ACT;
    if (ready !== g.ready) { g.ready = ready; if (ready) haptic(); g.bg.classList.toggle('ready', ready); }
    return;
  }
  if (g.axis === 'x' && g.inView && !g.hscroll && !g.nav && TABS.includes(page())) {
    const view = document.getElementById('view');
    g.tabMoved = true;
    view.style.transition = 'none';
    view.style.transform = `translateX(${g.dx * 0.25}px)`;
    view.style.opacity = String(1 - Math.min(0.35, Math.abs(g.dx) / 600));
    return;
  }
  if (g.axis === 'y' && g.top && g.dy > 0 && g.inView) {
    const ptr = document.getElementById('ptr');
    const pull = Math.min(90, g.dy * 0.45);
    ptr.style.transition = 'none';
    ptr.style.opacity = String(Math.min(1, pull / 60));
    ptr.style.transform = `translate(-50%, ${pull - 50}px) rotate(${pull * 4}deg)`;
    ptr.classList.toggle('ready', pull >= 60);
    g.pull = pull;
  }
}

async function onEnd() {
  if (!g) return;
  clearTimeout(g.timer);
  const { axis, dx, dy } = g;

  if (axis === 'x' && g.row && Math.abs(dx) >= ROW_ACT) {
    suppressUntil = Date.now() + 500;
    const tx = store.get('transactions', g.row.dataset.id);
    const row = g.row;
    if (dx < 0 && tx) {
      row.style.transition = 'transform .2s'; row.style.transform = 'translateX(-110%)';
      g.bg?.remove(); g = null;
      setTimeout(() => forms.deleteTransaction(tx), 180);
      return;
    }
    reset();
    if (tx) repeatTx(tx);
    return;
  }
  if (axis === 'x' && g.nav && Math.abs(dx) > 50) {
    const btn = g.nav.querySelector(`[data-action="month"][data-d="${dx < 0 ? 1 : -1}"]`);
    reset();
    if (btn && !btn.disabled) { haptic(); btn.click(); }
    suppressUntil = Date.now() + 400;
    return;
  }
  if (axis === 'x' && g.tabMoved && Math.abs(dx) > TAB_ACT && Math.abs(dy) < 60) {
    const i = TABS.indexOf(page());
    const next = TABS[i + (dx < 0 ? 1 : -1)];
    reset();
    if (next) { suppressUntil = Date.now() + 400; haptic(); location.hash = '#/' + next; }
    return;
  }
  if (axis === 'y' && g.pull >= 60) {
    g.refreshing = true;
    const ptr = document.getElementById('ptr');
    ptr.classList.add('spin');
    reset();
    try { await refreshFn(); toast('Обновлено', { type: 'success', timeout: 1500 }); } catch { toast('Не получилось обновить', { type: 'error' }); }
    ptr.classList.remove('spin', 'ready');
    ptr.style.transition = 'transform .2s, opacity .2s'; ptr.style.transform = 'translate(-50%, -60px)'; ptr.style.opacity = '0';
    return;
  }
  reset();
}

export function initGestures({ refresh }) {
  refreshFn = refresh;
  const ptr = document.createElement('div');
  ptr.id = 'ptr'; ptr.textContent = '↻';
  document.body.appendChild(ptr);
  document.addEventListener('click', (e) => { if (Date.now() < suppressUntil) { e.stopPropagation(); e.preventDefault(); } }, true);
  document.addEventListener('contextmenu', (e) => { if (e.target.closest('#view .item[data-action="editTx"], .tab-add')) e.preventDefault(); });
  document.addEventListener('touchstart', onStart, { passive: true });
  document.addEventListener('touchmove', onMove, { passive: false });
  document.addEventListener('touchend', onEnd, { passive: true });
  document.addEventListener('touchcancel', reset, { passive: true });
}

