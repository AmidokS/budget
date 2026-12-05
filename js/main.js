// Точка входа: маршрутизация, отрисовка, обработчики действий.

import * as store from './store.js';
import * as sync from './sync.js';
import { ui, registerActions, toast, confirmDialog, closeSheet } from './ui.js';
import * as forms from './forms.js';
import { homeView, opsView, analyticsView, moneyView, settingsView, syncStatusText, topbar, weekView } from './views.js';
import { forecastView } from './views-more.js';
import { wishesView, wishSheet, hydratePhotos } from './wishes.js';
import { initGestures } from './gestures.js';
import { openRecap, openYearRecap } from './recap.js';
import * as shop from './shop.js';
import * as fx from './fx.js';
import { refreshRates, onRates } from './rates.js';
import { requestReview, requestWeekReview } from './ai.js';
import * as planViews from './plan-views.js';
import { pathView, debtsView, budgetView, fixedView } from './path-views.js';
import { incomeView } from './income-views.js';
import * as tools from './tools-views.js';
import * as houseViews from './house-views.js';
import * as pantryViews from './pantry-views.js';
import { moveDebt } from './debts.js';
import { weekStart, weekStreak } from './plan.js';
import { bindImport } from './import-view.js';
import { autoBackup, makeBackup, restoreBackup, downloadBackup } from './backup.js';
import { scheduleReminders, scheduleSoon, setNotifySettings, enableNotifications } from './notify.js';
import { fetchPayout, refreshWork } from './work.js';
import { shiftMonth, monthKey, setCurrency, download, today, addDays, debounce, parseAmount, toBase, inputValue } from './utils.js';

// Память телефона переполнена — изменения не сохраняются локально, только уходят на сервер.
// Слушатель ставим до загрузки, чтобы не пропустить ошибку при первом сохранении.
window.addEventListener('budget:storage-full', () => setTimeout(() => toast(
  sync.familyId() ? 'Память приложения заполнена: новые изменения сохраняются только на сервере. Не закрывайте приложение без интернета.'
    : 'Память приложения заполнена — изменения могут потеряться. Сохраните резервную копию в настройках.',
  { type: 'error', timeout: 10000 })));
store.load();
// Попросить браузер не очищать данные приложения при нехватке места на телефоне
navigator.storage?.persist?.().catch(() => {});
setCurrency(store.getLocal('currency') || 'PLN');

let syncState = { status: 'off', pending: 0 };
const TITLES = { home: 'Главная', ops: 'История', wishes: 'Желания', shop: 'Дом', money: 'Деньги', analytics: 'Анализ', settings: 'Настройки' };

const route = () => {
  const [page = 'home', sub = ''] = location.hash.replace(/^#\/?/, '').split('/');
  return { page: TITLES[page] ? page : 'home', sub };
};

// ---------- Отрисовка ----------

let renderPending = false;
function render() {
  // Свёрнутое приложение не перерисовываем (синхронизация может прислать много изменений) — один раз при возврате
  if (document.hidden) { renderPending = true; return; }
  renderPending = false;
  const { page, sub } = route();
  if (!(page === 'money' && sub === 'whatif')) tools.whatIfLeave();
  const view = document.getElementById('view');
  const active = document.activeElement;
  const focusId = active?.id && view.contains(active) ? active.id : null;
  const caret = focusId ? active.selectionStart : null;

  let html;
  switch (page) {
    case 'ops': html = opsView(); break;
    case 'analytics': html = analyticsView(); break;
    case 'wishes': html = wishesView(); break;
    case 'shop': html = sub === 'menu' ? houseViews.menuView() : sub === 'tasks' ? houseViews.tasksView() : sub === 'pantry' ? pantryViews.pantryView() : shop.shopView(); break;
    case 'money': html = sub === 'forecast' ? forecastView() : sub === 'week' ? weekView() : sub === 'path' ? pathView()
      : sub === 'debts' ? debtsView() : sub === 'budget' ? budgetView() : sub === 'fixed' ? fixedView() : sub === 'income' ? incomeView() : sub === 'whatif' ? tools.whatIfView() : moneyView(sub); break;
    case 'settings': html = settingsView(sub, syncState); break;
    default: html = homeView();
  }
  view.innerHTML = html;
  view.dataset.page = page;
  view.dataset.sub = sub;
  hydratePhotos(view);
  tidyTips(view, page);
  shop.bindShop(view);
  pantryViews.bindPantry(view, render);
  fx.afterRender(view, `${page}/${sub}/${ui.month}/${ui.analyticsType || ''}/${ui.homeScope || ''}/${ui.moneyTab || ''}/${ui.analyticsScope || ''}/${ui.analyticsMode || ''}/${ui.year || ''}/${ui.fc?.days || ''}`);
  document.title = page === 'home' ? 'Наш бюджет' : `${TITLES[page]} · Наш бюджет`;
  renderTopbar();

  // «Анализ» — вкладка «Истории», «Желания» — вкладка «Денег» (на компьютере у «Анализа» свой пункт меню)
  const parent = { analytics: 'ops', wishes: 'money' }[page];
  document.querySelectorAll('.tabbar [data-tab]').forEach((b) => {
    const exact = b.dataset.tab === page, alias = b.dataset.tab === parent;
    b.classList.toggle('on', exact || alias);
    b.classList.toggle('alias', alias);
    if (exact) b.setAttribute('aria-current', 'page'); else b.removeAttribute('aria-current');
  });
  // второй человек добавил покупки — точка на «Доме», пока не заглянули в список
  const fresh = page === 'shop' && !sub ? 0 : shop.freshFromPartner();
  document.querySelector('.tabbar [data-tab="shop"]')?.classList.toggle('has-new', fresh > 0);

  if (focusId) {
    const el = document.getElementById(focusId);
    if (el) { el.focus(); try { el.setSelectionRange(caret, caret); } catch { /* не текст */ } }
  }
  bindViewInputs(view);
  bindImport(view);
}

/** Подсказки «💡»: прочитали — ✕, и больше на этом экране не показываем (вернуть — Настройки → Общее). */
function tidyTips(view, page) {
  const seen = store.getLocal('tipsSeen') || {};
  view.querySelectorAll('p.hint, p.small').forEach((p) => {
    const text = p.textContent.trim();
    if (!text.startsWith('💡')) return;
    const key = page + ':' + text.replace(/[\d\s.,]+/g, '').slice(0, 40);
    if (seen[key]) { p.remove(); return; }
    p.classList.add('tip');
    const x = document.createElement('button');
    x.className = 'tip-x'; x.type = 'button'; x.setAttribute('aria-label', 'Понятно, скрыть'); x.textContent = '✕';
    x.addEventListener('click', (e) => {
      e.stopPropagation();
      store.setLocalQuiet('tipsSeen', { ...(store.getLocal('tipsSeen') || {}), [key]: Date.now() });
      p.remove();
    });
    p.append(x);
  });
}

function renderTopbar() {
  document.getElementById('topbar').innerHTML = topbar(route().page, syncStatusText(syncState).cls);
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
  // Карманные и взносы в котёл (вводятся в выбранной валюте, хранятся в злотых)
  view.querySelectorAll('[data-setting]').forEach((inp) => inp.addEventListener('change', () => {
    const key = inp.dataset.setting, pid = inp.dataset.person;
    const v = parseAmount(inp.value);
    if (!(v >= 0)) { toast('Введите сумму', { type: 'error' }); return; }
    store.setShared({ [key]: { ...store.shared()[key], [pid]: toBase(v) } });
    toast('Сохранено', { type: 'success' });
  }));
  view.querySelectorAll('[data-plan]').forEach((inp) => inp.addEventListener('change', () => {
    const k = inp.dataset.plan;
    const v = parseAmount(inp.value || '0');
    if (!(v >= 0)) { toast('Введите число', { type: 'error' }); return; }
    store.setShared({ [k]: k === 'cushionPct' ? Math.min(100, Math.round(v)) : toBase(v) });
    toast('Сохранено', { type: 'success' });
  }));
  view.querySelectorAll('[data-hourly]').forEach((inp) => inp.addEventListener('change', () => {
    const v = inp.value.trim() ? parseAmount(inp.value) : 0;
    if (!(v >= 0)) { toast('Введите сумму', { type: 'error' }); return; }
    store.setShared({ hourly: { ...store.shared().hourly, [inp.dataset.hourly]: toBase(v) } });
    toast('Сохранено', { type: 'success' });
  }));
  view.querySelector('[data-notify-on]')?.addEventListener('change', (e) => {
    if (e.target.checked) { const n = enableNotifications(); toast(n ? `Напоминаний на месяц вперёд: ${n}` : 'Включено', { type: 'success' }); } else { setNotifySettings({ on: false }); scheduleReminders(); }
  });
  view.querySelectorAll('[data-notify-type]').forEach((inp) => inp.addEventListener('change', () => {
    setNotifySettings({ types: { [inp.dataset.notifyType]: inp.checked } });
    scheduleReminders();
  }));
  view.querySelectorAll('[data-payday]').forEach((inp) => inp.addEventListener('change', () => {
    const k = inp.dataset.k;
    if (k === 'amount' || k === 'rate' || k === 'hours') {
      const a = inp.value.trim() ? parseAmount(inp.value) : 0;
      if (!(a >= 0) || (k === 'hours' && a > 24)) { toast(k === 'hours' ? 'Часов в день — от 1 до 24' : 'Введите сумму', { type: 'error' }); return; }
      const paydays = store.shared().paydays.map((w) => ({ ...w }));
      const w = paydays[Number(inp.dataset.payday)];
      w[k] = k === 'hours' ? a : toBase(a);
      const s = store.shared();
      // вписали сумму или ставку — доход этого человека считается по ним, а не по истории всех доходов
      const offAuto = k !== 'hours' && a > 0 && s.incomeAuto?.[w.person];
      store.setShared(offAuto ? { paydays, incomeAuto: { ...s.incomeAuto, [w.person]: false } } : { paydays });
      toast(offAuto ? 'Сохранено — доход теперь по этой сумме' : 'Сохранено', { type: 'success' });
      return;
    }
    const v = Math.round(Number(inp.value));
    if (!(v >= 1 && v <= 31)) { toast('Число от 1 до 31', { type: 'error' }); return; }
    const paydays = store.shared().paydays.map((w) => ({ ...w }));
    // старые версии приложения читают окно «с … по …» — держим его на том же числе
    Object.assign(paydays[Number(inp.dataset.payday)], { day: v, from: v, to: v });
    store.setShared({ paydays });
    toast('Сохранено', { type: 'success' });
  }));
  view.querySelectorAll('[data-smoke]').forEach((inp) => inp.addEventListener('change', () => {
    const k = inp.dataset.smoke;
    const v = k === 'since' ? inp.value : toBase(parseAmount(inp.value) || 0);
    store.setShared({ smoke: { ...store.shared().smoke, [k]: v } });
  }));
  view.querySelector('#importFile')?.addEventListener('change', async (e) => {
    const file = e.target.files[0];
    if (!file) return;
    try {
      store.importJSON(await file.text());
      toast('Данные восстановлены', { type: 'success' });
    } catch (err) {
      toast('Не удалось прочитать файл: ' + err.message, { type: 'error' });
    }
    e.target.value = '';
  });
  view.querySelectorAll('[data-wi]').forEach((inp) => inp.addEventListener('input', () => tools.whatIfInput(view, inp)));
  view.querySelectorAll('[data-income-auto]').forEach((inp) => inp.addEventListener('change', () => {
    const p = inp.dataset.incomeAuto;
    store.setShared({ incomeAuto: { ...store.shared().incomeAuto, [p]: inp.checked } });
    toast(inp.checked ? `Доход: ${store.personName(p)} — теперь по истории` : 'Доход — снова по суммам зарплат в настройках', { type: 'success' });
  }));
  view.querySelectorAll('[data-rec-toggle]').forEach((inp) => inp.addEventListener('change', () => {
    const r = store.get('recurring', inp.dataset.recToggle);
    if (!r) return;
    const patch = { ...r, active: inp.checked };
    if (inp.checked && r.nextDate < today()) patch.nextDate = store.nextOccurrence(r, addDays(today(), -1));
    store.put('recurring', patch);
  }));
  view.querySelector('#workForm')?.addEventListener('submit', async (e) => {
    e.preventDefault();
    const code = e.target.code.value.trim();
    if (!code) return;
    try {
      await fetchPayout(code);
      store.setLocal('workCode', code);
      toast('Учёт работы подключён', { type: 'success' });
    } catch (err) { toast(err.message, { type: 'error', timeout: 6000 }); }
  });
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
  // На предыдущий экран; если пришли не из приложения (открыли ссылку, обновили страницу) — в раздел по умолчанию
  monthClose: ({ mk }) => tools.monthCloseSheet(mk),
  whatIfSave: () => tools.whatIfSave(),
  whatIfReset: () => { tools.whatIfReset(); render(); },
  back: ({ to }) => { if (nav.stack.length && nav.stack[nav.stack.length - 1]) history.back(); else location.hash = '#/' + to; },
  tab: ({ tab }, el) => { location.hash = '#/' + tab; fx.bounceTab(el); },
  month: ({ d }) => { const next = shiftMonth(ui.month, Number(d)); if (next <= monthKey()) { ui.month = next; render(); } },
  monthNow: () => { ui.month = monthKey(); render(); },
  addTx: () => forms.transactionSheet(),
  editTx: ({ id }) => { const t = store.get('transactions', id); if (t) forms.transactionSheet(t); },
  setFilter: ({ group, value }) => { ui.filters[group] = value; render(); },
  clearCat: () => { ui.filters.categoryId = ''; render(); },
  filterCat: ({ id }) => {
    ui.filters = { ...ui.filters, categoryId: id, type: 'all', q: '' };
    location.hash = '#/ops';
  },
  filterPerson: ({ id }) => { ui.filters = { ...ui.filters, person: id, categoryId: '', q: '' }; location.hash = '#/ops'; },
  analyticsType: ({ type }) => { ui.analyticsType = type; render(); },

  newGoal: () => forms.goalSheet(),
  editGoal: ({ id }) => forms.goalSheet(store.get('goals', id)),
  goalIn: ({ id }) => forms.goalTransferSheet(store.get('goals', id), null, 'in'),

  newCat: ({ type }) => forms.categorySheet(null, type),
  editCat: ({ id }) => forms.categorySheet(store.get('categories', id)),
  newBudget: () => {
    if (store.budgets().length >= store.categories('expense').length) { toast('Лимиты уже заданы для всех категорий'); return; }
    forms.budgetSheet();
  },
  editBudget: ({ id }) => forms.budgetSheet(store.get('budgets', id)),
  newRec: () => forms.recurringSheet(),
  editRec: ({ id }) => forms.recurringSheet(store.get('recurring', id)),

  currency: ({ c }) => { setCurrency(c); store.setLocal('currency', c); refreshRates(); },
  personColor: ({ i, c }) => { const people = store.shared().people.map((p) => ({ ...p })); people[Number(i)].color = c; store.setShared({ people }); },
  tipsReset: () => { store.setLocal('tipsSeen', {}); toast('Подсказки снова видны', { type: 'success' }); },
  setMe: ({ id }) => { store.setLocal('me', id); toast(`Этот телефон — ${store.personName(id)}`, { type: 'success' }); },
  homeScope: ({ v }) => { ui.homeScope = v; render(); },
  homeMore: ({ v }) => { ui.homeMore = { ...(ui.homeMore || {}), [v]: !ui.homeMore?.[v] }; render(); },
  moneyTab: ({ v }) => { nav.replace = true; location.replace(v === 'plans' ? '#/money/plans' : '#/money'); },
  analyticsScope: ({ v }) => { ui.analyticsScope = v; render(); },
  noop: () => {},
  analyticsMode: ({ v }) => { ui.analyticsMode = v; render(); },
  analyticsModeGo: ({ v }) => { ui.analyticsMode = v; ui.month = monthKey(); location.hash = '#/analytics'; render(); },
  setYear: ({ v }) => { ui.year = v; render(); },
  calDay: ({ date }) => { ui.calDay = ui.calDay === date ? '' : date; render(); },
  fcDays: ({ v }) => { ui.fc = { ...(ui.fc || {}), days: Number(v) }; render(); },
  newWish: () => wishSheet(),
  editWish: ({ id }) => wishSheet(store.get('wishes', id)),
  openRecap: ({ mk }) => openRecap(mk),
  openYearRecap: ({ y }) => openYearRecap(y),
  pocketTopup: ({ person }) => forms.pocketTopupSheet(person || store.me()),
  shopToggle: ({ id }) => shop.toggleItem(id),
  shopEdit: ({ id }) => shop.itemSheet(id),
  shopQuick: ({ name }) => { shop.addItems(name); },
  shopClear: () => shop.clearDone(),
  shopToExpense: () => shop.doneToExpense(),
  // Дом: покупки / меню / дела — переключатель не копит историю («Назад» ведёт туда, откуда пришли в раздел)
  subTab: ({ to }) => { nav.replace = true; location.replace('#/' + to); },
  houseTab: ({ v }) => { nav.replace = true; location.replace('#/shop' + (v ? '/' + v : '')); },
  menuWeek: ({ d }) => { houseViews.menuWeek(d); render(); },
  menuPast: () => { ui.menuPast = !ui.menuPast; render(); },
  mealAdd: ({ date }) => houseViews.mealAddSheet(date),
  mealOpen: ({ date, id }) => houseViews.mealSheet(date, id),
  dishEdit: ({ id }) => houseViews.dishSheet(id),
  dishStarter: () => houseViews.addStarter(),
  menuToShop: ({ start, from }) => houseViews.menuToShopSheet(start, from),
  taskEdit: ({ id }) => houseViews.taskSheet(id),
  taskTemplates: () => houseViews.templatesSheet(),
  taskDone: ({ id }) => houseViews.taskDone(id),
  taskUndo: ({ id }) => houseViews.taskUndo(id),
  shopWhere: ({ v }) => { shop.setShopWhere(v); render(); },
  pantryEdit: ({ id, name }) => pantryViews.pantrySheet(id, name ? { name } : {}),
  pantryStep: ({ id, d }) => pantryViews.pantryStep(id, d),
  pantryToShop: ({ id }) => shop.pantryToShop(id),
  pantryAllToShop: () => shop.pantryAllToShop(),
  pantryStarter: () => pantryViews.starterSheet(),
  pantryFilter: ({ v }) => { pantryViews.setPantryFilter(v); render(); },
  wishTab: ({ v }) => { ui.wishTab = v; render(); },
  aiReview: async ({ k }) => {
    if (!navigator.onLine) { toast('Нужен интернет', { type: 'error' }); return; }
    ui.aiLoading = true; render();
    try { await requestReview(k); } catch (e) { toast('Не получилось: ' + e.message, { type: 'error' }); }
    ui.aiLoading = false; render();
  },
  addSalary: ({ amount }) => forms.salaryArrivedSheet(amount ? inputValue(Number(amount)) : ''),
  workRefresh: async () => {
    try { await fetchPayout(); toast('Обновлено', { type: 'success' }); } catch (e) { toast(e.message, { type: 'error' }); }
  },
  workDisconnect: async () => {
    if (!await confirmDialog('Бюджет перестанет получать суммы из «Учёта работы». Код с этого телефона удалится.', { ok: 'Отключить', title: 'Отключить Учёт работы?' })) return;
    store.setLocal('workCode', '');
    store.remove('shared', 'work_' + store.me());
  },
  transfer: () => forms.transferSheet(),
  newWallet: () => forms.walletSheet(),
  walletOrder: () => forms.walletOrderSheet(),
  editWallet: ({ id }) => forms.walletSheet(store.get('wallets', id)),
  newLoan: () => forms.debtSheet(),
  editLoan: ({ id }) => forms.debtSheet(store.get('loans', id)),
  debtPay: ({ id }) => forms.debtPaySheet(store.get('loans', id)),
  debtMove: ({ id, d }) => moveDebt(id, Number(d)),
  debtStrategy: ({ v }) => store.setShared({ debtStrategy: v }),
  debtStrats: () => { ui.debtStrats = !ui.debtStrats; render(); },
  debtExtra: () => forms.debtExtraSheet(),
  starterBuffer: () => forms.starterBufferSheet(),
  sharedLimit: () => forms.sharedLimitSheet(),
  addPayday: () => store.setShared({ paydays: [...store.shared().paydays, { person: store.me(), day: 10, from: 10, to: 10 }] }),
  delPayday: ({ i }) => store.setShared({ paydays: store.shared().paydays.filter((_, k) => k !== Number(i)) }),
  createFamily: async () => { await sync.setFamily(sync.newFamilyId()); toast('Семья создана. Теперь подключите второй телефон', { type: 'success' }); },
  copyFamily: async () => {
    try { await navigator.clipboard.writeText(sync.familyId()); toast('Код скопирован', { type: 'success' }); } catch { toast('Не удалось скопировать', { type: 'error' }); }
  },
  shareFamily: async () => {
    const url = `${location.origin}${location.pathname}#join=${sync.familyId()}`;
    if (window.AndroidApp?.share) { window.AndroidApp.share('Наш бюджет', `Подключайся к нашему общему бюджету: ${url}`); return; }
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

  // ---------- Планирование ----------
  canBuy: () => planViews.canBuySheet(),
  salaryPlan: ({ id }) => planViews.salaryPlanSheet(id),
  salaryMoves: ({ id }) => planViews.salaryMovesSheet(id),
  // «Куда утекло» → все покупки в этом месте за все месяцы
  searchNote: ({ q }) => { ui.filters = { ...ui.filters, q, type: 'all', categoryId: '' }; if (location.hash === '#/ops') render(); else location.hash = '#/ops'; },
  splitInfo: () => planViews.splitInfoSheet(),
  potModeInfo: () => planViews.potModeSheet(),
  potMode: ({ v }) => store.setShared({ potMode: v }),
  newCushion: () => forms.goalSheet(null, { kind: 'cushion' }),
  newEnvelope: () => forms.goalSheet(null, { kind: 'sinking' }),
  envelopePay: ({ id }) => planViews.envelopePaySheet(store.get('goals', id)),
  weekShift: ({ d }) => {
    const next = addDays(ui.week || planViews.dateWeek(), Number(d));
    if (next <= weekStart()) { ui.week = next; render(); }
  },
  weekDone: ({ k }) => {
    store.put('shared', { id: 'week_' + k, kind: 'week', at: Date.now(), by: store.me() });
    fx.celebrate(true);
    const n = weekStreak(k);
    toast(n > 1 ? `Итоги подведены — ${n} недели подряд 🔥` : 'Итоги подведены 👏 До следующего воскресенья!', { type: 'success', timeout: 5000 });
  },
  aiWeek: async ({ k }) => {
    if (!navigator.onLine) { toast('Нужен интернет', { type: 'error' }); return; }
    ui.aiLoading = true; render();
    try { await requestWeekReview(k); } catch (e) { toast('Не получилось: ' + e.message, { type: 'error' }); }
    ui.aiLoading = false; render();
  },

  // ---------- Резервные копии ----------
  backupNow: async () => {
    try { const b = await makeBackup('manual'); toast(`Копия сохранена: ${b.count} операций`, { type: 'success' }); render(); } catch (e) { toast('Не получилось: ' + e.message, { type: 'error' }); }
  },
  backupRestore: async ({ id }) => {
    if (!await confirmDialog('Данные вернутся к состоянию этой копии — на обоих телефонах. Текущие данные сначала сохранятся отдельной копией, так что можно будет передумать.', { ok: 'Вернуть', danger: false, title: 'Вернуть копию?' })) return;
    try { const n = await restoreBackup(id); toast(n ? `Готово, изменений: ${n}` : 'Данные и так совпадают с копией', { type: 'success' }); } catch (e) { toast(e.message, { type: 'error' }); }
  },
  backupDownload: async ({ id }) => { try { await downloadBackup(id); } catch (e) { toast(e.message, { type: 'error' }); } },

  // ---------- Напоминания ----------
  notifyTest: () => {
    try {
      window.AndroidApp.testReminder?.('🔔 Проверка', 'Напоминания работают. Так будут приходить платежи, зарплата и поводы.');
      toast('Через 5 секунд придёт уведомление');
    } catch { toast('Обновите приложение для Android', { type: 'error' }); }
  },

  // ---------- Семья: устройства и смена кода ----------
  forgetDevice: async ({ id }) => {
    if (!await confirmDialog('Устройство пропадёт из списка, но доступ у него останется, пока у него есть код семьи. Чтобы закрыть доступ — смените код.', { ok: 'Убрать', title: 'Убрать из списка?' })) return;
    store.remove('shared', id);
  },
  rotateFamily: async () => {
    if (!await confirmDialog('Данные переедут под новый код, старый перестанет работать. Второй телефон отключится — его нужно будет подключить заново по новой ссылке. Перед этим сохранится резервная копия.', { ok: 'Сменить код', danger: false, title: 'Сменить код семьи?' })) return;
    try {
      await makeBackup('manual');
      toast('Переносим данные…', { timeout: 8000 });
      await sync.rotateFamily();
      sync.registerDevice();
      toast('Код сменён. Отправьте приглашение второму телефону', { type: 'success', timeout: 8000, action: 'Пригласить', onAction: () => document.querySelector('[data-action="shareFamily"]')?.click() });
      render();
    } catch (e) { toast('Не получилось: ' + e.message, { type: 'error', timeout: 6000 }); }
  },
});

// ---------- Запуск ----------

store.subscribe(() => { setCurrency(store.getLocal('currency') || 'PLN'); render(); scheduleSoon(); });
// Экранам, которые подгружают данные сами (резервные копии, импорт), нужна перерисовка
window.addEventListener('budget:rerender', () => render());
sync.onStatus((s) => {
  const prev = syncState.status + syncState.pending;
  syncState = s;
  renderTopbar();
  if (route().page === 'settings' && prev !== s.status + s.pending) render();
});

// Откуда пришли: «Назад» возвращает на предыдущий экран (бюджет → карманные → назад = бюджет), а не в раздел по умолчанию.
// Стек повторяет историю браузера: переход на экран с вершины стека — это шаг назад (кнопкой или системной «Назад»).
const nav = { stack: [], last: location.hash, replace: false };
function trackNav() {
  const h = location.hash;
  if (h === nav.last) return;
  if (nav.replace) { nav.replace = false; nav.last = h; return; } // переход внутри раздела без новой записи в истории
  if (nav.stack[nav.stack.length - 1] === h) nav.stack.pop();
  else { nav.stack.push(nav.last); if (nav.stack.length > 40) nav.stack.shift(); }
  nav.last = h;
}
window.addEventListener('hashchange', () => { closeSheet(true); handleJoinLink(); trackNav(); render(); window.scrollTo(0, 0); });

document.addEventListener('keydown', (e) => {
  // N — новая операция (в русской раскладке та же клавиша — «т»)
  if ((e.key === 'n' || e.key === 'т') && !e.ctrlKey && !e.metaKey && !/INPUT|TEXTAREA|SELECT/.test(document.activeElement.tagName) && !document.getElementById('sheet').open) {
    e.preventDefault(); forms.transactionSheet();
  }
});

render();
renderTopbar();
handleJoinLink();

const created = store.runRecurring();
if (created) toast(`Добавлено регулярных операций: ${created}`, { type: 'success' });
sync.start();

// Проверять регулярные операции при возвращении в приложение (новый день)
document.addEventListener('visibilitychange', () => {
  if (document.hidden) return;
  if (renderPending) render();
  store.runRecurring(); refreshRates(); refreshWork(); sync.registerDevice();
});
// Раз в неделю — резервная копия в памяти телефона; отметиться в списке устройств; поставить напоминания
setTimeout(() => { autoBackup(); sync.registerDevice(); scheduleReminders(); }, 2500);
// новые курсы — суммы в другой валюте сразу пересчитываются на экране
onRates(() => render());
refreshRates();
refreshWork();
initGestures({
  refresh: async () => {
    await Promise.allSettled([sync.flush(), refreshRates({ force: true }), refreshWork()]);
    store.runRecurring();
    render();
  },
});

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
