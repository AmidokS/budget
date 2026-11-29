// Точка входа: маршрутизация, отрисовка, обработчики действий.

import * as store from './store.js';
import * as sync from './sync.js';
import { ui, registerActions, toast, confirmDialog, icon, closeSheet } from './ui.js';
import * as forms from './forms.js';
import { homeView, opsView, analyticsView, goalsView, settingsView, syncStatusText } from './views.js';
import { shiftMonth, monthKey, setCurrency, download, today, addDays, debounce } from './utils.js';

store.load();
setCurrency(store.shared().currency);

let syncState = { status: 'off', pending: 0 };
const TABS = ['home', 'ops', 'analytics', 'goals'];
const TITLES = { home: 'Наш бюджет', ops: 'Операции', analytics: 'Аналитика', goals: 'Цели', settings: 'Настройки' };

const route = () => {
  const [page = 'home', sub = ''] = location.hash.replace(/^#\/?/, '').split('/');
  return { page: TITLES[page] ? page : 'home', sub };
};

// ---------- Отрисовка ----------

function render() {
  const { page, sub } = route();
  const view = document.getElementById('view');
  const active = document.activeElement;
  const focusId = active?.id && view.contains(active) ? active.id : null;
  const caret = focusId ? active.selectionStart : null;

  let html;
  switch (page) {
    case 'ops': html = opsView(); break;
    case 'analytics': html = analyticsView(); break;
    case 'goals': html = goalsView(); break;
    case 'settings': html = settingsView(sub, syncState); break;
    default: html = homeView();
  }
  view.innerHTML = html;
  document.title = page === 'home' ? 'Наш бюджет' : `${TITLES[page]} · Наш бюджет`;
  document.getElementById('pageTitle').textContent = TITLES[page];

  document.querySelectorAll('.tabbar [data-tab]').forEach((b) => {
    const on = b.dataset.tab === page;
    b.classList.toggle('on', on);
    if (on) b.setAttribute('aria-current', 'page'); else b.removeAttribute('aria-current');
  });

  if (focusId) {
    const el = document.getElementById(focusId);
    if (el) { el.focus(); try { el.setSelectionRange(caret, caret); } catch { /* не текст */ } }
  }
  bindViewInputs(view);
}

function renderSyncPill() {
  const pill = document.getElementById('syncPill');
  const st = syncStatusText(syncState);
  pill.className = `sync-pill ${st.cls}`;
  pill.title = st.text;
  pill.innerHTML = `${icon(st.cls === 'off' || st.cls === 'err' ? 'cloudOff' : 'cloud', 18)}<span class="status-dot ${st.cls}"></span>`;
}

function bindViewInputs(view) {
  view.querySelector('#searchInput')?.addEventListener('input', debounce((e) => { ui.filters.q = e.target.value; render(); }, 200));

  view.querySelectorAll('[data-person-name]').forEach((inp) => inp.addEventListener('change', () => {
    const people = store.shared().people.map((p) => ({ ...p }));
    const i = Number(inp.dataset.personName);
    people[i].name = inp.value.trim() || people[i].name;
    store.setShared({ people });
    toast('Имя сохранено', { type: 'success' });
  }));
  view.querySelectorAll('[data-person-color]').forEach((inp) => inp.addEventListener('change', () => {
    const people = store.shared().people.map((p) => ({ ...p }));
    people[Number(inp.dataset.personColor)].color = inp.value;
    store.setShared({ people });
  }));
  view.querySelector('#currencySelect')?.addEventListener('change', (e) => {
    store.setShared({ currency: e.target.value });
  });
  view.querySelector('#importFile')?.addEventListener('change', async (e) => {
    const file = e.target.files[0];
    if (!file) return;
    try {
      const res = store.importJSON(await file.text());
      toast(res.startsWith('legacy') ? `Импортировано записей: ${res.split(':')[1]}` : 'Данные восстановлены', { type: 'success' });
    } catch (err) {
      toast('Не удалось прочитать файл: ' + err.message, { type: 'error' });
    }
    e.target.value = '';
  });
  view.querySelectorAll('[data-rec-toggle]').forEach((inp) => inp.addEventListener('change', () => {
    const r = store.get('recurring', inp.dataset.recToggle);
    if (!r) return;
    const patch = { ...r, active: inp.checked };
    if (inp.checked && r.nextDate < today()) patch.nextDate = store.nextOccurrence(r, addDays(today(), -1));
    store.put('recurring', patch);
  }));
  view.querySelector('#joinForm')?.addEventListener('submit', (e) => {
    e.preventDefault();
    joinFamily(e.target.code.value.trim());
  });
}


// ---------- Семья ----------

async function joinFamily(code) {
  code = (code || '').trim();
  if (!/^[A-Za-z0-9_-]{6,80}$/.test(code)) { toast('Код выглядит неправильно', { type: 'error' }); return; }
  if (code === sync.familyId()) { toast('Вы уже в этой семье'); return; }
  const hasData = store.list('transactions').length > 0;
  const ok = await confirmDialog(hasData
    ? 'Ваши данные с этого телефона объединятся с данными семьи. Продолжить?'
    : 'Подключиться к семье с этим кодом?', { ok: 'Подключиться', danger: false, title: 'Подключение к семье' });
  if (!ok) return;
  await sync.setFamily(code);
  toast('Подключено! Данные синхронизируются', { type: 'success' });
  location.hash = '#/home';
}

function handleJoinLink() {
  if (location.hash === '#/add') {
    history.replaceState(null, '', location.pathname + location.search + '#/home');
    render();
    forms.transactionSheet();
    return;
  }
  const m = location.hash.match(/join=([A-Za-z0-9_-]+)/);
  if (!m) return;
  history.replaceState(null, '', location.pathname + location.search + '#/home');
  joinFamily(m[1]);
}

// ---------- Действия ----------

registerActions({
  go: ({ to }) => { location.hash = '#/' + to; },
  tab: ({ tab }) => { location.hash = '#/' + tab; },
  month: ({ d }) => { const next = shiftMonth(ui.month, Number(d)); if (next <= monthKey()) { ui.month = next; render(); } },
  monthNow: () => { ui.month = monthKey(); render(); },
  setMonth: ({ k }) => { ui.month = k; render(); window.scrollTo({ top: 0, behavior: 'smooth' }); },
  addTx: () => forms.transactionSheet(),
  editTx: ({ id }) => { const t = store.get('transactions', id); if (t) forms.transactionSheet(t); },
  setFilter: ({ group, value }) => { ui.filters[group] = value; render(); },
  clearCat: () => { ui.filters.categoryId = ''; render(); },
  filterCat: ({ id, type }) => {
    ui.filters = { ...ui.filters, categoryId: id, type: type || 'expense', person: 'all', q: '' };
    location.hash = '#/ops';
  },
  filterType: ({ type }) => { ui.filters = { ...ui.filters, type, categoryId: '', q: '' }; location.hash = '#/ops'; },
  filterPerson: ({ id }) => { ui.filters = { ...ui.filters, person: id, categoryId: '', q: '' }; location.hash = '#/ops'; },
  analyticsType: ({ type }) => { ui.analyticsType = type; render(); },

  newGoal: () => forms.goalSheet(),
  editGoal: ({ id }) => forms.goalSheet(store.get('goals', id)),
  goalIn: ({ id }) => forms.goalTransferSheet(store.get('goals', id), null, 'in'),
  goalOut: ({ id }) => forms.goalTransferSheet(store.get('goals', id), null, 'out'),

  newCat: ({ type }) => forms.categorySheet(null, type),
  editCat: ({ id }) => forms.categorySheet(store.get('categories', id)),
  newBudget: () => {
    if (store.budgets().length >= store.categories('expense').length) { toast('Лимиты уже заданы для всех категорий'); return; }
    forms.budgetSheet();
  },
  editBudget: ({ id }) => forms.budgetSheet(store.get('budgets', id)),
  editTotalLimit: () => forms.budgetSheet({ id: 'total', limit: store.shared().totalLimit }),
  newRec: () => forms.recurringSheet(),
  editRec: ({ id }) => forms.recurringSheet(store.get('recurring', id)),

  theme: ({ v }) => { store.setLocal('theme', v); applyTheme(); },
  createFamily: async () => { await sync.setFamily(sync.newFamilyId()); toast('Семья создана. Теперь подключите второй телефон', { type: 'success' }); },
  copyFamily: async () => {
    try { await navigator.clipboard.writeText(sync.familyId()); toast('Код скопирован', { type: 'success' }); } catch { toast('Не удалось скопировать', { type: 'error' }); }
  },
  shareFamily: async () => {
    const url = `${location.origin}${location.pathname}#join=${sync.familyId()}`;
    if (navigator.share) {
      try { await navigator.share({ title: 'Наш бюджет', text: 'Подключайся к нашему общему бюджету', url }); } catch { /* отмена */ }
    } else {
      try { await navigator.clipboard.writeText(url); toast('Ссылка скопирована', { type: 'success' }); } catch { toast(url); }
    }
  },
  leaveFamily: async () => {
    const ok = await confirmDialog('Данные останутся на этом телефоне, но перестанут синхронизироваться.', { ok: 'Отключить', title: 'Отключить синхронизацию?' });
    if (ok) { sync.leaveFamily(); render(); }
  },
  exportJson: () => download(`budget-backup-${today()}.json`, store.exportJSON()),
  exportCsv: () => {
    const rows = [['Дата', 'Тип', 'Сумма', 'Категория', 'Кто', 'Комментарий']];
    const typeName = { income: 'Доход', expense: 'Расход', goal: 'Копилка' };
    for (const t of store.transactions()) {
      rows.push([t.date, typeName[t.type], String(t.type === 'income' ? t.amount : -t.amount).replace('.', ','), store.categoryOf(t).name, store.personName(t.person), t.note || '']);
    }
    const csv = '﻿' + rows.map((r) => r.map((c) => `"${String(c).replace(/"/g, '""')}"`).join(';')).join('\r\n');
    download(`budget-${today()}.csv`, csv, 'text/csv;charset=utf-8');
  },
});

// ---------- Тема ----------

function applyTheme() {
  const t = store.getLocal('theme') || 'auto';
  const dark = t === 'dark' || (t === 'auto' && matchMedia('(prefers-color-scheme: dark)').matches);
  document.documentElement.dataset.theme = dark ? 'dark' : 'light';
  document.querySelector('meta[name=theme-color]').content = dark ? '#0f1020' : '#f5f5fa';
}
matchMedia('(prefers-color-scheme: dark)').addEventListener('change', applyTheme);

// ---------- Запуск ----------

store.subscribe(() => { setCurrency(store.shared().currency); render(); });
sync.onStatus((s) => {
  const prev = syncState.status + syncState.pending;
  syncState = s;
  renderSyncPill();
  if (route().page === 'settings' && prev !== s.status + s.pending) render();
});

window.addEventListener('hashchange', () => { closeSheet(true); handleJoinLink(); render(); window.scrollTo(0, 0); });

document.addEventListener('keydown', (e) => {
  if (e.key === 'n' && !e.ctrlKey && !e.metaKey && !/INPUT|TEXTAREA|SELECT/.test(document.activeElement.tagName) && !document.getElementById('sheet').open) {
    e.preventDefault(); forms.transactionSheet();
  }
});

applyTheme();
render();
renderSyncPill();
handleJoinLink();

const created = store.runRecurring();
if (created) toast(`Добавлено регулярных операций: ${created}`, { type: 'success' });
if (store.getLocal('migratedFromLegacy') && !store.getLocal('migrationShown')) {
  store.setLocal('migrationShown', 1);
  toast(`Данные из старой версии перенесены (${store.getLocal('migratedFromLegacy')} записей)`, { type: 'success', timeout: 6000 });
}
sync.start();

// Проверять регулярные операции при возвращении в приложение (новый день)
document.addEventListener('visibilitychange', () => { if (!document.hidden) store.runRecurring(); });

if ('serviceWorker' in navigator && location.protocol !== 'file:') {
  navigator.serviceWorker.register('./sw.js').then((reg) => {
    reg.addEventListener('updatefound', () => {
      const w = reg.installing;
      w?.addEventListener('statechange', () => {
        if (w.state === 'installed' && navigator.serviceWorker.controller) {
          toast('Доступна новая версия', { action: 'Обновить', onAction: () => location.reload(), timeout: 10000 });
        }
      });
    });
  }).catch((e) => console.warn('SW не зарегистрирован', e));
}
