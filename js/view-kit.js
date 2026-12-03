// Общие куски экранов: шапка, карточки, полоски, строки операций, кредитов и целей.

import * as store from './store.js';
import { ui, icon } from './ui.js';
import { esc, money, moneyIn, getCurrency, currencySign, toDisplay, monthTitle, monthKey, monthGen } from './utils.js';

// ---------- Общие куски ----------

export const WEEKDAYS_SHORT = ['Вс', 'Пн', 'Вт', 'Ср', 'Чт', 'Пт', 'Сб'];

export function topbar(page, syncCls) {
  const meP = store.shared().people.find((p) => p.id === store.me());
  const avatar = `<button class="avatar-btn" data-action="go" data-to="settings" aria-label="Настройки">${esc(meP?.name?.[0] || '?')}<span class="sdot ${syncCls}"></span></button>`;
  if (page === 'home') {
    const d = new Date();
    return `<div class="hello">${WEEKDAYS_SHORT[d.getDay()]}, ${d.getDate()} ${monthGen(d.getMonth())}<b>Привет, ${esc(meP?.name || '')}</b></div>${avatar}`;
  }
  const titles = { ops: 'История', wishes: 'Деньги', shop: 'Дом', money: 'Деньги', analytics: 'Анализ', settings: 'Настройки' };
  return `<h1 class="topbar-title">${titles[page] || ''}</h1>${avatar}`;
}

/** Полоса прогресса. */
export function bar(value, max, { warnAt = 0.85, thin = false, color = '' } = {}) {
  const p = max > 0 ? value / max : 0;
  const cls = p > 1 ? 'over' : p >= warnAt ? 'warn' : '';
  return `<div class="bar ${cls} ${thin ? 'thin' : ''}"><i style="width:${Math.max(0, Math.min(100, p * 100))}%;${color && !cls ? `background:${color}` : ''}"></i></div>`;
}

/** Большая цифра: «420 zł» со знаком валюты помельче. */
export function heroNum(pln, cls = '') {
  const s = money(pln, { compact: Math.abs(toDisplay(pln)) >= 1000 });
  const sign = currencySign();
  const numPart = s.replace(` ${sign}`, '');
  return `<div class="hero-num ${cls}" data-count="${pln}" data-hero="1">${numPart}<span class="cur"> ${sign}</span></div>`;
}

export function card(title, trailing, body, { tight = false } = {}) {
  return `<section class="card ${tight ? 'tight' : ''}">${title ? `<div class="card-head"><h4>${title}</h4>${trailing || ''}</div>` : ''}${body}</section>`;
}

export function monthNav(sub) {
  const isCurrent = ui.month === monthKey();
  return `<div class="navhead">
    <button class="icon-btn" data-action="month" data-d="-1" aria-label="Предыдущий месяц">${icon('left')}</button>
    <div class="label"><b>${monthTitle(ui.month)}</b>${isCurrent ? `<small>${sub || 'текущий месяц'}</small>` : `<button class="link small" data-action="monthNow">к текущему</button>`}</div>
    <button class="icon-btn" data-action="month" data-d="1" aria-label="Следующий месяц" ${isCurrent ? 'disabled' : ''}>${icon('right')}</button>
  </div>`;
}

/** Фон значка — цвет категории, приглушённый. */
export const tint = (hex) => (/^#[0-9a-f]{6}$/i.test(hex || '') ? `background:${hex}24;box-shadow:inset 0 0 0 1px ${hex}30` : '');

export const walletName = (id) => store.get('wallets', id)?.name || '';

/** Кто сделал операцию: буква в цвете человека в углу значка. */
export function whoBadge(id) {
  if (!id || id === store.COMMON) return '';
  const c = store.personColor(id);
  return `<i class="who" style="--pc:${/^#[0-9a-f]{6}$/i.test(c) ? c : '#94a3b8'}" title="${esc(store.personName(id))}">${esc(store.personName(id).slice(0, 1).toUpperCase())}</i>`;
}

export function txRow(t) {
  const who = t.person && t.person !== store.COMMON ? esc(store.personName(t.person)) : '';
  if (t.type === 'transfer') {
    const toPot = t.to === store.POT;
    if (t.pocket) return `<button class="item" data-action="editTx" data-id="${esc(t.id)}">
      <span class="em">🎈</span>
      <span class="t"><b>На карманные · ${esc(store.personName(t.person))}</b><small>из общего котла</small></span>
      <span class="v num">${money(t.amount)}</span>
    </button>`;
    return `<button class="item" data-action="editTx" data-id="${esc(t.id)}">
      <span class="em">${toPot ? '🫙' : '↔️'}${whoBadge(t.person)}</span>
      <span class="t"><b>${toPot ? 'В общий котёл' : 'Перевод'}</b><small>${who ? `${who} · ` : ''}${esc(walletName(t.from))} → ${esc(walletName(t.to))}</small></span>
      <span class="v num">${money(t.amount)}</span>
    </button>`;
  }
  if (t.type === 'adjust') return `<button class="item" data-action="editTx" data-id="${esc(t.id)}">
      <span class="em">⚖️</span>
      <span class="t"><b>${esc(t.note || 'Корректировка баланса')}</b><small>${esc(walletName(t.wallet))} · не доход и не расход</small></span>
      <span class="v num dim">${money(t.amount, { sign: true })}</span>
    </button>`;
  const cat = store.categoryOf(t);
  const shared = t.type === 'expense' && store.scopeOf(t) === 'shared';
  const sign = t.type === 'income' ? 1 : -1;
  const shown = t.type === 'goal' ? -t.amount : sign * t.amount;
  const orig = t.orig && t.orig.currency !== getCurrency() ? moneyIn(t.orig.amount, t.orig.currency) : '';
  const sub = [
    who,
    shared ? '<span class="tag shared" title="общее">🫙</span>' : t.type === 'expense' && store.scopeOf(t) === 'fixed' ? '<span class="tag shared" title="обязательная">📌</span>' : '',
    t.note ? esc(cat.name) : '',
    walletName(t.wallet) && t.wallet !== store.defaultWallet(t.person) ? esc(walletName(t.wallet)) : '',
    orig,
  ].filter(Boolean).join(' · ');
  const reacts = store.reactionsFor(t.id);
  const reactLine = reacts.length ? `<span class="reacts">${reacts.map((r) => `${r.emoji ? `<span>${esc(r.emoji)}</span>` : ''}${r.text ? `<span class="bubble">${esc(store.personName(r.person)[0])}: ${esc(r.text)}</span>` : ''}`).join('')}</span>` : '';
  return `<button class="item" data-action="editTx" data-id="${esc(t.id)}">
    <span class="em" style="${tint(cat.color)}">${esc(cat.icon)}${whoBadge(t.person)}</span>
    <span class="t"><b>${esc(t.note || cat.name)}${t.recurringId ? ` <span class="dim">${icon('repeat', 12)}</span>` : ''}</b>${sub ? `<small>${sub}</small>` : ''}${reactLine}</span>
    <span class="v num ${t.type === 'income' ? 'pos' : ''}">${money(shown, { sign: t.type === 'income' })}</span>
  </button>`;
}

export function groupByDay(txs) {
  const m = new Map();
  for (const t of txs) { if (!m.has(t.date)) m.set(t.date, []); m.get(t.date).push(t); }
  return [...m.entries()];
}

/** Переключатель раздела «Дом»: покупки, запасы, меню на неделю, дела. */
export const houseTabs = (sub = '') => `<div class="seg full house-tabs" role="tablist">${[['', 'Покупки'], ['pantry', 'Запасы'], ['menu', 'Меню'], ['tasks', 'Дела']]
  .map(([v, label]) => `<button data-action="houseTab" data-v="${v}" class="${sub === v ? 'on' : ''}" ${sub === v ? 'aria-current="page"' : ''}>${label}</button>`).join('')}</div>`;

/** Вкладки раздела «Деньги»: ряд ярлыков (значок + подпись), листается; переход — без новой записи в истории. */
const SVG = (d) => `<svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${d}</svg>`;
export const MONEY_TABS = [
  ['money', 'Счета', '<path d="M19 7V5a2 2 0 0 0-2-2H5a2 2 0 0 0 0 4h14a2 2 0 0 1 2 2v3h-4a2 2 0 0 0 0 4h4v3a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5"/>'],
  ['money/budget', 'Бюджет', '<path d="M21 12A9 9 0 1 1 12 3v9z"/><path d="M15 3.4A9 9 0 0 1 20.6 9H15z"/>'],
  ['money/plans', 'Планы', '<path d="m3 17 6-6 4 4 8-8"/><path d="M14 7h7v7"/>'],
  ['money/debts', 'Долги', '<rect x="2.5" y="5" width="19" height="14" rx="2.5"/><path d="M2.5 10h19M6.5 15h4"/>'],
  ['money/income', 'Доходы', '<rect x="2.5" y="6" width="19" height="12" rx="2.5"/><circle cx="12" cy="12" r="2.5"/><path d="M6 12h.01M18 12h.01"/>'],
  ['money/fixed', 'Платежи', '<path d="M6 3h12v18l-3-2-3 2-3-2-3 2z"/><path d="M9.5 8h5M9.5 12h5"/>'],
  ['wishes', 'Желания', '<rect x="3" y="8" width="18" height="4" rx="1"/><path d="M12 8v13M19 12v9H5v-9"/><path d="M7.5 8a2.5 2.5 0 0 1 0-5C11 3 12 8 12 8s1-5 4.5-5a2.5 2.5 0 0 1 0 5"/>'],
  ['money/path', 'Наш путь', '<circle cx="12" cy="12" r="9"/><path d="m15.5 8.5-2.2 4.8-4.8 2.2 2.2-4.8z"/>'],
  ['money/whatif', 'Что если', '<path d="M4 7h9M17 7h3M4 12h3M11 12h9M4 17h11M19 17h1"/><circle cx="15" cy="7" r="2"/><circle cx="9" cy="12" r="2"/><circle cx="17" cy="17" r="2"/>'],
  ['money/week', 'Свидание', '<path d="M4 9h13v4.5a5.5 5.5 0 0 1-5.5 5.5h-2A5.5 5.5 0 0 1 4 13.5z"/><path d="M17 10.5h1.5a2.5 2.5 0 0 1 0 5H17M8 3.5v2.5M12 3.5v2.5"/>'],
];
export const moneyTabs = (cur = 'money') => `<nav class="subnav" aria-label="Разделы денег">${MONEY_TABS
  .map(([to, label, d]) => `<button data-action="subTab" data-to="${to}" class="${cur === to ? 'on' : ''}" ${cur === to ? 'aria-current="page"' : ''}><span class="sn-ic">${SVG(d)}</span><span class="sn-l">${label}</span></button>`).join('')}</nav>`;

export const empty = (emoji, title, text, btn = '') => `<div class="empty"><span class="em">${emoji}</span><h3>${title}</h3><p>${text}</p>${btn}</div>`;

export function insightCard(ins, action = 'go', to = 'analytics') {
  if (!ins) return '';
  return `<button class="insight ${ins.tone === 'good' ? '' : ins.tone}" data-action="${action}" data-to="${to}">
    <span class="spark">${ins.icon || '✦'}</span>
    <p>${esc(ins.text)}${ins.sub ? `<small>${esc(ins.sub)}</small>` : ''}</p>
  </button>`;
}
