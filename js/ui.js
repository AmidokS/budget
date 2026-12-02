// UI-примитивы: шторка (bottom sheet), уведомления, подтверждения, общее состояние экрана.

import { esc, monthKey } from './utils.js';

export const ui = {
  month: monthKey(),
  filters: { type: 'all', person: 'all', q: '', categoryId: '' },
};

// ---------- Действия по data-action (делегирование событий) ----------

const actions = {};
export const registerActions = (map) => Object.assign(actions, map);

document.addEventListener('click', (e) => {
  const el = e.target.closest('[data-action]');
  if (!el || el.disabled) return;
  const fn = actions[el.dataset.action];
  if (!fn) return;
  e.preventDefault();
  fn(el.dataset, el, e);
});

// ---------- Шторка ----------

const sheet = () => document.getElementById('sheet');
let onCloseCb = null;
// Что делать с каждой открытой шторкой (например, своя клавиатура для поля суммы) — регистрируют другие модули
const mountHooks = [];
export const onSheetMount = (fn) => { mountHooks.push(fn); };

export function openSheet({ title, body, onMount, onClose, wide = false }) {
  const dlg = sheet();
  if (dlg.open) closeSheet(true);
  onCloseCb = onClose || null;
  dlg.classList.toggle('wide', wide);
  dlg.innerHTML = `
    <div class="sheet-inner">
      <div class="sheet-grip" aria-hidden="true"></div>
      <header class="sheet-head">
        <h2>${esc(title)}</h2>
        <button class="icon-btn" data-action="closeSheet" aria-label="Закрыть">${icon('x')}</button>
      </header>
      <div class="sheet-body">${body}</div>
    </div>`;
  dlg.showModal();
  requestAnimationFrame(() => dlg.classList.add('in'));
  onMount?.(dlg.querySelector('.sheet-body'), dlg);
  for (const h of mountHooks) { try { h(dlg.querySelector('.sheet-body'), dlg); } catch (e) { console.error(e); } }
  return dlg;
}

export function closeSheet(immediate = false) {
  const dlg = sheet();
  if (!dlg.open) return;
  const done = () => { dlg.close(); dlg.innerHTML = ''; const cb = onCloseCb; onCloseCb = null; cb?.(); };
  dlg.classList.remove('in');
  if (immediate || matchMedia('(prefers-reduced-motion: reduce)').matches) done();
  else setTimeout(done, 180);
}

registerActions({ closeSheet: () => closeSheet() });

document.addEventListener('DOMContentLoaded', () => {
  const dlg = sheet();
  // клик по фону закрывает
  dlg.addEventListener('click', (e) => { if (e.target === dlg) closeSheet(); });
  dlg.addEventListener('cancel', (e) => { e.preventDefault(); closeSheet(); });
  // свайп вниз за «ручку»
  let startY = null;
  dlg.addEventListener('touchstart', (e) => {
    if (e.target.closest('.sheet-grip, .sheet-head')) startY = e.touches[0].clientY;
  }, { passive: true });
  dlg.addEventListener('touchmove', (e) => {
    if (startY === null) return;
    const dy = Math.max(0, e.touches[0].clientY - startY);
    dlg.querySelector('.sheet-inner').style.transform = `translateY(${dy}px)`;
  }, { passive: true });
  dlg.addEventListener('touchend', (e) => {
    if (startY === null) return;
    const dy = e.changedTouches[0].clientY - startY;
    startY = null;
    const inner = dlg.querySelector('.sheet-inner');
    if (inner) inner.style.transform = '';
    if (dy > 90) closeSheet();
  });
});

// ---------- Подтверждение ----------

export function confirmDialog(text, { ok = 'Удалить', danger = true, title = 'Вы уверены?' } = {}) {
  return new Promise((resolve) => {
    let result = false;
    openSheet({
      title,
      body: `<p class="muted">${esc(text)}</p>
        <div class="row gap mt">
          <button class="btn ghost grow" data-action="closeSheet">Отмена</button>
          <button class="btn ${danger ? 'danger' : 'primary'} grow" id="confirmOk">${esc(ok)}</button>
        </div>`,
      onMount: (b) => b.querySelector('#confirmOk').addEventListener('click', () => { result = true; closeSheet(); }),
      onClose: () => resolve(result),
    });
  });
}

// ---------- Тосты ----------

export function toast(text, { type = 'info', action, onAction, timeout = 3500 } = {}) {
  let box = document.getElementById('toasts');
  const dlg = sheet();
  if (dlg.open) {
    // модальное окно в верхнем слое — показываем уведомление внутри него
    box = dlg.querySelector('.toasts') || dlg.appendChild(Object.assign(document.createElement('div'), { className: 'toasts' }));
  }
  const el = document.createElement('div');
  el.className = `toast ${type}`;
  el.setAttribute('role', 'status');
  el.innerHTML = `<span>${esc(text)}</span>${action ? `<button class="toast-btn">${esc(action)}</button>` : ''}`;
  box.append(el);
  requestAnimationFrame(() => el.classList.add('in'));
  const kill = () => { el.classList.remove('in'); setTimeout(() => el.remove(), 250); };
  el.querySelector('.toast-btn')?.addEventListener('click', () => { onAction?.(); kill(); });
  setTimeout(kill, timeout);
}

export function haptic(ms = 8) { try { if (window.AndroidApp?.vibrate) window.AndroidApp.vibrate(ms); else navigator.vibrate?.(ms); } catch { /* нет */ } }

// ---------- Иконки (линейные, в стиле Lucide) ----------

const ICONS = {
  home: '<path d="M3 10.5 12 3l9 7.5"/><path d="M5 9.5V21h14V9.5"/><path d="M9.5 21v-6h5v6"/>',
  list: '<path d="M8 6h13M8 12h13M8 18h13"/><circle cx="3.5" cy="6" r="1"/><circle cx="3.5" cy="12" r="1"/><circle cx="3.5" cy="18" r="1"/>',
  chart: '<path d="M3 20h18M6 16v-5M11 16V6M16 16v-8"/>',
  target: '<circle cx="12" cy="12" r="9"/><circle cx="12" cy="12" r="5"/><circle cx="12" cy="12" r="1.5"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
  x: '<path d="M18 6 6 18M6 6l12 12"/>',
  gear: '<circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z"/>',
  left: '<path d="m15 18-6-6 6-6"/>',
  right: '<path d="m9 18 6-6-6-6"/>',
  search: '<circle cx="11" cy="11" r="7"/><path d="m21 21-4.3-4.3"/>',
  cloud: '<path d="M17.5 19H7a5 5 0 1 1 .9-9.9A6 6 0 0 1 19.5 11 4 4 0 0 1 17.5 19z"/>',
  cloudOff: '<path d="m2 2 20 20"/><path d="M5.8 5.8A5 5 0 0 0 7 19h10.5c.5 0 1-.1 1.4-.3M21.5 15.6A4 4 0 0 0 19.5 11a6 6 0 0 0-8.7-5.3"/>',
  trash: '<path d="M3 6h18M8 6V4h8v2M19 6l-1 14H6L5 6"/>',
  edit: '<path d="M12 20h9"/><path d="M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4z"/>',
  repeat: '<path d="m17 2 4 4-4 4"/><path d="M3 11v-1a4 4 0 0 1 4-4h14"/><path d="m7 22-4-4 4-4"/><path d="M21 13v1a4 4 0 0 1-4 4H3"/>',
  wallet: '<path d="M19 7V5a2 2 0 0 0-2-2H5a2 2 0 0 0 0 4h14a2 2 0 0 1 2 2v3h-4a2 2 0 0 0 0 4h4v3a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5"/>',
  tag: '<path d="M20.6 13.4 13.4 20.6a2 2 0 0 1-2.8 0L3 13V3h10l7.6 7.6a2 2 0 0 1 0 2.8z"/><circle cx="7.5" cy="7.5" r="1.5"/>',
  users: '<circle cx="9" cy="8" r="4"/><path d="M2 21v-1a6 6 0 0 1 12 0v1"/><path d="M16 3.1a4 4 0 0 1 0 7.8M22 21v-1a6 6 0 0 0-4-5.7"/>',
  download: '<path d="M12 3v12m0 0-4-4m4 4 4-4"/><path d="M4 17v3h16v-3"/>',
  upload: '<path d="M12 15V3m0 0L8 7m4-4 4 4"/><path d="M4 17v3h16v-3"/>',
  moon: '<path d="M21 12.8A9 9 0 1 1 11.2 3 7 7 0 0 0 21 12.8z"/>',
  copy: '<rect x="9" y="9" width="12" height="12" rx="2"/><path d="M5 15H4a1 1 0 0 1-1-1V4a1 1 0 0 1 1-1h10a1 1 0 0 1 1 1v1"/>',
  link: '<path d="M10 13a5 5 0 0 0 7.5.5l3-3a5 5 0 0 0-7-7l-1.7 1.7"/><path d="M14 11a5 5 0 0 0-7.5-.5l-3 3a5 5 0 0 0 7 7l1.7-1.7"/>',
  coins: '<circle cx="8" cy="8" r="6"/><path d="M18.1 10.4A6 6 0 1 1 10.3 18"/><path d="M7 6h1v4"/>',
  piggy: '<path d="M19 9c1.1 0 2 .9 2 2v2h-2l-1 3h-2v2h-3v-2H9v2H6v-2.5A6.5 6.5 0 0 1 9.5 5H14a5 5 0 0 1 5 4z"/><circle cx="15" cy="10" r=".8"/>',
  info: '<circle cx="12" cy="12" r="9"/><path d="M12 16v-4M12 8h.01"/>',
  arrowUp: '<path d="M7 17 17 7M8 7h9v9"/>',
  arrowDown: '<path d="M17 7 7 17M16 17H7V8"/>',
  check: '<path d="M20 6 9 17l-5-5"/>',
  backspace: '<path d="M21 5H9l-7 7 7 7h12a1 1 0 0 0 1-1V6a1 1 0 0 0-1-1z"/><path d="m17 9-6 6M11 9l6 6"/>',
  down: '<path d="m6 9 6 6 6-6"/>',
  palette: '<path d="M12 3a9 9 0 1 0 0 18c1.1 0 1.7-.8 1.7-1.7 0-.5-.2-.9-.5-1.2-.3-.3-.5-.7-.5-1.2 0-.9.8-1.7 1.7-1.7H16a5 5 0 0 0 5-5C21 6.6 17 3 12 3z"/><circle cx="7.5" cy="11" r="1"/><circle cx="10.5" cy="7" r="1"/><circle cx="15" cy="7.5" r="1"/>',
  table: '<rect x="3" y="4" width="18" height="16" rx="2"/><path d="M3 10h18M3 15h18M9 4v16"/>',
  share: '<path d="M12 15V3M7 8l5-5 5 5"/><path d="M5 12v7a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2v-7"/>',
  sliders: '<path d="M4 7h9M17 7h3M4 12h3M11 12h9M4 17h11M19 17h1"/><circle cx="15" cy="7" r="2"/><circle cx="9" cy="12" r="2"/><circle cx="17" cy="17" r="2"/>',
  calendar: '<rect x="3" y="4" width="18" height="18" rx="2"/><path d="M16 2v4M8 2v4M3 10h18"/>',
  mic: '<rect x="9" y="2" width="6" height="12" rx="3"/><path d="M5 10v1a7 7 0 0 0 14 0v-1M12 18v4M8 22h8"/>',
  bell: '<path d="M6 8a6 6 0 0 1 12 0c0 7 3 9 3 9H3s3-2 3-9"/><path d="M10.3 21a1.9 1.9 0 0 0 3.4 0"/>',
};

export const icon = (name, size = 20) =>
  `<svg class="ic" width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${ICONS[name] || ''}</svg>`;
