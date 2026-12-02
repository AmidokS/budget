// Экраны приложения (тёмный стиль «A»). Каждый возвращает HTML-строку; события — через data-action.

import * as store from './store.js';
import * as sync from './sync.js';
import { ui, icon } from './ui.js';
import { insights } from './insights.js';
import { savedReview } from './ai.js';
import { workCode, workData, expectedForWindow } from './work.js';
import { forecastCard, subscriptionsCard, calendarView, yearView } from './views-more.js';
import { recapCard, hasRecap } from './recap.js';
import { upcomingEvents } from './extras.js';
import { shopCard } from './shop.js';
import { donut, bars, dayBars, lineChart } from './charts.js';
import { rate, ratesInfo } from './rates.js';
import { salaryPlanCard, moneyDateCard, splitCard, cushionCard, envelopesCard, fairShareCard, goalHint, weekView } from './plan-views.js';
import { goalKind, hourlyRate, categoryKind, netWorthSeries } from './plan.js';
import { importView } from './import-view.js';
import { backupsList, REASONS } from './backup.js';
import { NOTIFY_TYPES, notifyAvailable, notifySettings, nextReminderText, notificationsAllowed } from './notify.js';
import {
  esc, money, moneyIn, CURRENCIES, getCurrency, currencySign, toDisplay, monthTitle, monthKey, shiftMonth, daysInMonth,
  dayTitle, shortDate, pct, plural, monthShort, parseDate, monthGen, weekdayName, today, addDays,
} from './utils.js';

// ---------- Общие куски ----------

const WEEKDAYS_SHORT = ['Вс', 'Пн', 'Вт', 'Ср', 'Чт', 'Пт', 'Сб'];

export function topbar(page, syncCls) {
  const meP = store.shared().people.find((p) => p.id === store.me());
  const avatar = `<button class="avatar-btn" data-action="go" data-to="settings" aria-label="Настройки">${esc(meP?.name?.[0] || '?')}<span class="sdot ${syncCls}"></span></button>`;
  if (page === 'home') {
    const d = new Date();
    return `<div class="hello">${WEEKDAYS_SHORT[d.getDay()]}, ${d.getDate()} ${monthGen(d.getMonth())}<b>Привет, ${esc(meP?.name || '')}</b></div>${avatar}`;
  }
  const titles = { ops: 'История', wishes: 'Желания', shop: 'Покупки', money: 'Деньги', analytics: 'Анализ', settings: 'Настройки' };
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
const tint = (hex) => (/^#[0-9a-f]{6}$/i.test(hex || '') ? `background:${hex}24;box-shadow:inset 0 0 0 1px ${hex}30` : '');

const walletName = (id) => store.get('wallets', id)?.name || '';

export function txRow(t) {
  const meId = store.me();
  if (t.type === 'transfer') {
    const toPot = t.to === store.POT;
    if (t.pocket) return `<button class="item" data-action="editTx" data-id="${esc(t.id)}">
      <span class="em">🎈</span>
      <span class="t"><b>На карманные · ${esc(store.personName(t.person))}</b><small>из общего котла</small></span>
      <span class="v num">${money(t.amount)}</span>
    </button>`;
    return `<button class="item" data-action="editTx" data-id="${esc(t.id)}">
      <span class="em">${toPot ? '🫙' : '↔️'}</span>
      <span class="t"><b>${toPot ? 'В общий котёл' : 'Перевод'}</b><small>${esc(walletName(t.from))} → ${esc(walletName(t.to))}${t.person !== meId ? ` · ${esc(store.personName(t.person))}` : ''}</small></span>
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
    shared ? '<span class="tag shared" title="общее">🫙</span>' : t.type === 'expense' && store.scopeOf(t) === 'fixed' ? '<span class="tag shared" title="обязательная">📌</span>' : '',
    t.note ? esc(cat.name) : '',
    t.person && t.person !== meId && t.person !== store.COMMON ? esc(store.personName(t.person)) : '',
    walletName(t.wallet) && t.wallet !== store.defaultWallet(t.person) ? esc(walletName(t.wallet)) : '',
    orig,
  ].filter(Boolean).join(' · ');
  const reacts = store.reactionsFor(t.id);
  const reactLine = reacts.length ? `<span class="reacts">${reacts.map((r) => `${r.emoji ? `<span>${esc(r.emoji)}</span>` : ''}${r.text ? `<span class="bubble">${esc(store.personName(r.person)[0])}: ${esc(r.text)}</span>` : ''}`).join('')}</span>` : '';
  return `<button class="item" data-action="editTx" data-id="${esc(t.id)}">
    <span class="em" style="${tint(cat.color)}">${esc(cat.icon)}</span>
    <span class="t"><b>${esc(t.note || cat.name)}${t.recurringId ? ` <span class="dim">${icon('repeat', 12)}</span>` : ''}</b>${sub ? `<small>${sub}</small>` : ''}${reactLine}</span>
    <span class="v num ${t.type === 'income' ? 'pos' : ''}">${money(shown, { sign: t.type === 'income' })}</span>
  </button>`;
}

function groupByDay(txs) {
  const m = new Map();
  for (const t of txs) { if (!m.has(t.date)) m.set(t.date, []); m.get(t.date).push(t); }
  return [...m.entries()];
}

const empty = (emoji, title, text, btn = '') => `<div class="empty"><span class="em">${emoji}</span><h3>${title}</h3><p>${text}</p>${btn}</div>`;

function insightCard(ins, action = 'go', to = 'analytics') {
  if (!ins) return '';
  return `<button class="insight ${ins.tone === 'good' ? '' : ins.tone}" data-action="${action}" data-to="${to}">
    <span class="spark">${ins.icon || '✦'}</span>
    <p>${esc(ins.text)}${ins.sub ? `<small>${esc(ins.sub)}</small>` : ''}</p>
  </button>`;
}

// ---------- Главная ----------

export function homeView() {
  const meId = store.me();
  const scope = ui.homeScope || 'me';
  const seg = `<div class="seg" role="tablist" style="align-self:flex-start">
    <button data-action="homeScope" data-v="me" class="${scope === 'me' ? 'on' : ''}">Я</button>
    <button data-action="homeScope" data-v="common" class="${scope === 'common' ? 'on' : ''}">Общее</button>
  </div>`;
  return `<div class="view">${seg}${scope === 'me' ? homeMe(meId) : homeCommon()}</div>`;
}

function homeMe(meId) {
  const mk = monthKey();
  const ps = store.pocketState(meId, mk);
  const d = new Date();
  const daysLeft = daysInMonth(mk) - d.getDate() + 1;
  const pd = store.payday(meId);
  const pdSum = pd ? expectedForWindow(meId, pd.from) : null;
  const sm = store.smokeStats();
  // повод уже виден в ленте «Ближайшее» — подсказку о нём здесь не повторяем
  const ins = insights(meId).find((x) => !['🫙', '🏦', '🎁'].includes(x.icon)) || null;
  const myWallets = store.wallets().filter((w) => w.owner === meId);

  return `
    <div class="hero">
      <div class="hero-lbl">Мои карманные</div>
      ${heroNum(ps.balance, ps.balance < 0 ? 'neg' : '')}
      <div class="hero-sub">${ps.limit
        ? `потрачено ${money(ps.spent, { compact: true })} из лимита ${money(ps.limit, { compact: true })}${ps.canSpend > 0 ? ` · можно ещё ${money(ps.canSpend, { compact: true })} (≈ ${money(ps.canSpend / daysLeft, { compact: true })} в день)` : ''}`
        : `потрачено за месяц ${money(ps.spent, { compact: true })} · лимит не задан`}</div>
      ${ps.limit && ps.spent > ps.limit ? `<div class="small neg" style="margin-top:4px">лимит превышен на ${money(ps.spent - ps.limit, { compact: true })}</div>`
        : ps.balance <= 0 ? `<div class="small warn-t" style="margin-top:4px">${ps.balance < 0 ? `на карманных минус ${money(-ps.balance, { compact: true })} — ` : 'карманные пустые — '}пополните из котла</div>`
        : ps.limit && ps.blockedBy === 'balance' && ps.limitLeft > ps.balance ? `<div class="small dim" style="margin-top:4px">до лимита не хватает ${money(ps.limitLeft - ps.balance, { compact: true })} на карманных</div>` : ''}
      ${ps.limit ? bar(ps.spent, ps.limit) : ''}
    </div>
    <div class="chips scroll">
      <button class="chip ${ps.balance <= 0 ? 'warn' : ''}" data-action="pocketTopup"><span class="dot"></span>🎈 Пополнить из котла</button>
      ${shopCard() ? '' : '<button class="chip" data-action="go" data-to="shop">🛒 Список покупок</button>'}
      ${pd?.now ? `<button class="chip warn" data-action="addSalary" data-amount="${pdSum ? pdSum.amount : ''}"><span class="dot"></span>Зарплата ожидается${pdSum ? ` · ≈ ${money(pdSum.amount, { compact: true })}` : ''} — пришла?</button>` : ''}
      <button class="chip" data-action="canBuy">🤔 Можно ли купить?</button>
      ${sm ? `<span class="chip">🚭 Без сигарет ${sm.days} ${plural(sm.days, 'день', 'дня', 'дней')} · +${money(sm.saved, { compact: true })}</span>` : `<button class="chip" data-action="go" data-to="settings">🚭 Счётчик «без сигарет»</button>`}
    </div>
    ${salaryPlanCard(meId)}
    ${moneyDateCard()}
    ${recapCard()}
    ${shopCard()}
    ${upcomingCard(meId)}
    ${insightCard(ins)}
    ${myWallets.length ? card('Мои деньги', `<button class="link" data-action="tab" data-tab="money">Все</button>`, myWallets.map((w) => `
      <button class="item" data-action="editWallet" data-id="${w.id}"><span class="em sm">${esc(w.icon)}</span><span class="t"><b>${esc(w.name)}</b>${w.kind === 'restricted' ? '<small>только покупки</small>' : ''}</span><span class="v num">${money(store.walletBalance(w.id))}</span></button>`).join(''), { tight: true }) : ''}`;
}

/** Лента «Ближайшее»: зарплаты, регулярные платежи, кредиты и поводы второго человека на 3 недели вперёд. */
function upcomingCard(meId) {
  const t = today();
  const end = addDays(t, 21);
  const ev = upcomingEvents(21).filter((e) => e.kind !== 'salary' || e.person === meId)
    .map((e) => ({ ...e, icon: e.kind === 'salary' ? '💼' : e.kind === 'loan' ? '🏦' : e.scope === 'shared' ? '🫙' : e.scope === 'fixed' ? '📌' : '🔁' }));
  // поводы из списка желаний второго человека (ежегодные — на этот/следующий год)
  for (const w of store.wishes(store.partner())) {
    if (w.done || !w.occasionDate) continue;
    let d = w.occasionDate;
    if (w.occasion && w.occasion !== 'other') { d = `${t.slice(0, 4)}${d.slice(4)}`; if (d < t) d = `${Number(t.slice(0, 4)) + 1}${d.slice(4)}`; }
    if (d >= t && d <= end) ev.push({ date: d, icon: '🎁', label: `${store.personName(w.person)} · ${w.name}`, amount: null, gift: true });
  }
  ev.sort((a, b) => a.date.localeCompare(b.date));
  if (!ev.length) return '';
  const when = (d) => {
    const n = Math.round((parseDate(d) - parseDate(t)) / 864e5);
    return n === 0 ? 'сегодня' : n === 1 ? 'завтра' : `через ${n} ${plural(n, 'день', 'дня', 'дней')}`;
  };
  return card('Ближайшее', '<button class="link" data-action="analyticsModeGo" data-v="calendar">Календарь</button>', ev.slice(0, 4).map((e) => {
    const dt = parseDate(e.date);
    // ожидаемая зарплата — по касанию «пришла?»: внести или отметить уже внесённую
    const tag = e.kind === 'salary' ? `button data-action="addSalary" data-amount="${e.amount || ''}"` : 'div';
    return `<${tag} class="item up-row${e.gift ? ' gift' : ''}">
      <span class="up-date"><b>${dt.getDate()}</b><small>${WEEKDAYS_SHORT[dt.getDay()]}</small></span>
      <span class="t"><b>${e.icon} ${esc(e.label)}</b><small>${e.gift ? 'повод · ' : ''}${when(e.date)}${e.estimate ? ' · примерно' : ''}</small></span>
      ${e.amount ? `<span class="v num ${e.amount > 0 ? 'pos' : ''}">${money(e.amount, { sign: e.amount > 0, compact: true })}</span>` : ''}
    </${tag.split(' ')[0]}>`;
  }).join(''), { tight: true });
}

const MONTH_PREP = ['январе', 'феврале', 'марте', 'апреле', 'мае', 'июне', 'июле', 'августе', 'сентябре', 'октябре', 'ноябре', 'декабре'];

function homeCommon() {
  const mk = monthKey();
  const potBal = store.potBalance();
  const spentShared = store.sharedSpent(mk);
  // к этому же дню прошлого месяца — честное сравнение, пока месяц не закончился
  const prevK = shiftMonth(mk, -1);
  const upTo = Math.min(Number(today().slice(8, 10)), daysInMonth(prevK));
  const prevShared = store.inMonth(store.transactions(), prevK)
    .filter((t) => t.type === 'expense' && store.scopeOf(t) === 'shared' && Number(t.date.slice(8, 10)) <= upTo).reduce((x, t) => x + t.amount, 0);
  // Подсказку «в котле минус» не дублируем — это и так видно крупно сверху
  const ins = insights(store.me()).find((x) => ['🫙', '🏦', '📅'].includes(x.icon) && !x.text.startsWith('В общем котле минус')) || null;
  const loans = store.loans().filter((l) => !store.loanState(l).done);
  const nextLoan = loans.map((l) => ({ l, st: store.loanState(l) })).sort((a, b) => a.st.next.localeCompare(b.st.next))[0];
  const sharedTx = store.inMonth(store.list('transactions'), mk).filter((t) => t.type === 'expense' && store.scopeOf(t) === 'shared');
  const top = store.byCategory(sharedTx, 'expense').slice(0, 4);
  const topMax = top[0]?.total || 1;
  const goals = store.goals().filter((g) => !g.done && store.goalSaved(g) < g.target);
  const perDay = spentShared / Math.max(1, new Date().getDate());
  const potDays = potBal > 0 && perDay > 0 ? Math.round(potBal / perDay) : null;

  return `
    <div class="hero">
      <div class="hero-lbl">${potBal >= 0 ? 'В общем котле сейчас' : 'Общий котёл в минусе'}</div>
      ${heroNum(Math.abs(potBal), potBal < 0 ? 'warn' : '')}
      <div class="hero-sub">${potBal < 0
        ? 'на всех кошельках вместе меньше нуля'
        : potDays != null ? `при таком темпе хватит примерно на ${potDays} ${plural(potDays, 'день', 'дня', 'дней')}` : 'общих трат в этом месяце пока нет'}</div>
      <div class="hero-sub small">потрачено на общее в ${MONTH_PREP[new Date().getMonth()]}: ${money(spentShared, { compact: true })}${prevShared ? ` · к ${upTo} ${monthGen(new Date().getMonth() ? new Date().getMonth() - 1 : 11)} было ${money(prevShared, { compact: true })}` : ''}</div>
    </div>
    <div class="chips">
      <button class="chip" data-action="pocketTopup">🎈 На карманные</button>
      ${nextLoan ? `<span class="chip">🏦 ${esc(nextLoan.l.name)} · ${shortDate(nextLoan.st.next)}</span>` : ''}
      ${shopCard() ? '' : '<button class="chip" data-action="go" data-to="shop">🛒 Список покупок</button>'}
    </div>
    ${shopCard()}
    ${insightCard(ins)}
    ${sharedTx.length ? fairShareCard(mk) : ''}
    ${top.length ? card('Общие траты', `<button class="link" data-action="tab" data-tab="analytics">Анализ</button>`, top.map((c) => `
      <div><div class="row between small" style="margin-bottom:6px"><span>${esc(c.cat.icon)} ${esc(c.cat.name)}</span><b class="num">${money(c.total, { compact: true })}</b></div>${bar(c.total, topMax, { warnAt: 2, thin: true })}</div>`).join('')) : ''}
    ${loans.length ? card('Кредиты', `<button class="link" data-action="tab" data-tab="money">Все</button>`, loans.map(loanRow).join(''), { tight: true }) : ''}
    ${goals.length ? card('Цели', `<button class="link" data-action="tab" data-tab="money">Все</button>`, goals.slice(0, 3).map(goalRow).join(''), { tight: true }) : ''}`;
}

function loanRow(l) {
  const st = store.loanState(l);
  return `<button class="item" data-action="editLoan" data-id="${l.id}"><span class="em sm">🏦</span>
    <span class="t"><b>${esc(l.name)}</b><small>${st.done ? 'выплачен 🎉' : `${money(l.monthly, { compact: true })} · ${shortDate(st.next)} · ещё ${st.payments} ${plural(st.payments, 'платёж', 'платежа', 'платежей')}`}</small></span>
    <span class="v num">${money(st.left, { compact: true })}<small>осталось</small></span></button>`;
}

function goalRow(g) {
  const s = store.goalSaved(g);
  const hint = goalHint(g);
  return `<button class="item" data-action="goalIn" data-id="${g.id}"><span class="em sm">${esc(g.icon || '🎯')}</span>
    <span class="t"><b>${esc(g.name)}</b>${bar(s, g.target, { warnAt: 2, thin: true })}${hint ? `<small>${esc(hint)}</small>` : ''}</span>
    <span class="v num">${pct(s, g.target)}%<small>${money(s, { compact: true })}</small></span></button>`;
}

// ---------- История ----------

/** «История» = операции + анализ (одна вкладка внизу, переключатель сверху). */
const pageSeg = (cur) => `<div class="seg full">
  <button data-action="go" data-to="ops" class="${cur === 'ops' ? 'on' : ''}">Операции</button>
  <button data-action="go" data-to="analytics" class="${cur === 'analytics' ? 'on' : ''}">Анализ</button></div>`;

export function opsView() {
  const f = ui.filters;
  const meId = store.me();
  const q = f.q.trim().toLowerCase();
  let txs = store.transactions();
  if (!q) txs = store.inMonth(txs, ui.month);
  if (f.type === 'mine') txs = txs.filter((t) => t.person === meId && !(t.type === 'expense' && store.scopeOf(t) === 'shared'));
  else if (f.type === 'shared') txs = txs.filter((t) => (t.type === 'expense' && store.scopeOf(t) === 'shared') || (t.type === 'transfer' && (t.to === store.POT || t.from === store.POT)));
  else if (f.type === 'partner') txs = txs.filter((t) => t.person === store.partner());
  else if (f.type !== 'all') txs = txs.filter((t) => t.type === f.type);
  if (f.categoryId) txs = txs.filter((t) => t.categoryId === f.categoryId);
  if (q) txs = txs.filter((t) => (t.note || '').toLowerCase().includes(q) || store.categoryOf(t).name.toLowerCase().includes(q));
  const t = store.totals(txs);
  const cat = f.categoryId && store.get('categories', f.categoryId);
  const chip = (v, label) => `<button class="chip ${f.type === v ? 'on' : ''}" data-action="setFilter" data-group="type" data-value="${v}">${label}</button>`;

  return `<div class="view">
    ${pageSeg('ops')}
    <label class="search">${icon('search', 20)}<input type="search" id="searchInput" placeholder="Поиск" value="${esc(f.q)}" enterkeyhint="search"></label>
    <div class="chips scroll">
      ${chip('all', 'Все')}${chip('mine', 'Мои')}${chip('shared', 'Общие')}${chip('partner', esc(store.personName(store.partner())))}${chip('income', 'Доходы')}${chip('expense', 'Расходы')}${chip('transfer', 'Переводы')}
    </div>
    ${cat ? `<div class="chips"><button class="chip on" data-action="clearCat">${esc(cat.icon)} ${esc(cat.name)} ${icon('x', 16)}</button></div>` : ''}
    ${q ? `<p class="lead">Найдено по всем месяцам: ${txs.length}</p>` : monthNav()}
    ${txs.length ? `<div class="tiles">
      <div class="tile"><span class="l">Доходы</span><span class="v pos">${money(t.income, { compact: true })}</span></div>
      <div class="tile"><span class="l">Расходы</span><span class="v">${money(t.expense, { compact: true })}</span></div>
    </div>` : ''}
    ${txs.length ? groupByDay(txs).map(([date, items]) => `<div class="day-head"><span>${dayTitle(date)}</span></div>${card('', '', items.map(txRow).join(''), { tight: true })}`).join('')
      : empty('🔍', 'Ничего нет', q || f.type !== 'all' || f.categoryId ? 'Попробуйте другой фильтр' : 'В этом месяце операций нет')}
  </div>`;
}

// ---------- Деньги: кошельки, кредиты, цели ----------

export { weekView };

export function moneyView() {
  const tab = ui.moneyTab || 'accounts';
  const seg = `<div class="seg full" role="tablist">
    <button data-action="moneyTab" data-v="accounts" class="${tab === 'accounts' ? 'on' : ''}">Счета</button>
    <button data-action="moneyTab" data-v="plans" class="${tab === 'plans' ? 'on' : ''}">Планы</button></div>`;
  return `<div class="view">${seg}${tab === 'plans' ? moneyPlans() : moneyAccounts()}</div>`;
}

/** «Счета»: капитал, кошельки, карманные, кредиты, подписки. */
function moneyAccounts() {
  const ws = store.wallets();
  const total = ws.reduce((s, w) => s + store.walletBalance(w.id), 0);
  const loans = store.loans();
  // Капитал — не то же, что «котёл» на главной: плюс отложенное в цели, минус долги
  const nw = netWorthSeries(12);
  const last = nw[nw.length - 1];
  const capital = last ? last.value : total;
  const debt = last ? last.debt : 0;
  const saved = Math.max(0, Math.round((capital - total + debt) * 100) / 100);
  const parts = [`в кошельках ${money(total, { compact: true })}`, saved ? `в целях ${money(saved, { compact: true })}` : '', debt ? `долг −${money(debt, { compact: true })}` : ''].filter(Boolean);
  const d = nw.length >= 2 ? capital - nw[nw.length - 2].value : null;
  return `
    <div class="hero">
      <div class="hero-lbl">Капитал · всё, что у вас есть</div>
      ${heroNum(capital, capital < 0 ? 'neg' : '')}
      <div class="hero-sub">${parts.join(' · ')}${d != null && Math.abs(d) >= 1 ? ` · <span class="${d >= 0 ? 'pos' : 'neg'}">${d >= 0 ? '+' : '−'}${money(Math.abs(d), { compact: true })} за месяц</span>` : ''}</div>
      ${nw.length >= 3 ? `<div class="hero-chart">${lineChart(nw.map((x) => ({ date: x.mk + '-01', value: x.value })), { height: 70, label: (pt) => monthShort(pt.date.slice(0, 7)), tip: (pt) => monthTitle(pt.date.slice(0, 7)) })}</div>` : ''}
    </div>
    <div class="chips scroll">
      <button class="chip" data-action="transfer">↔️ Перевод</button>
      <button class="chip" data-action="pocketTopup">🎈 На карманные</button>
    </div>
    ${card('Кошельки', `<span class="row gap"><button class="link" data-action="walletOrder">Порядок</button><button class="link" data-action="newWallet">+ Добавить</button></span>`, ws.map((w) => `
      <button class="item" data-action="editWallet" data-id="${w.id}"><span class="em sm">${esc(w.icon)}</span>
        <span class="t"><b>${esc(w.name)}</b><small>${w.owner === 'common' ? 'общий' : esc(store.personName(w.owner))}${w.kind === 'restricted' ? ' · только покупки' : ''}</small></span>
        <span class="v num ${store.walletBalance(w.id) < 0 ? 'neg' : ''}">${money(store.walletBalance(w.id))}</span></button>`).join(''), { tight: true })}
    ${card('🎈 Карманные', '<button class="link" data-action="pocketTopup">Пополнить</button>', store.shared().people.map((p) => {
      const ps = store.pocketState(p.id, monthKey());
      return `<button class="item" data-action="pocketTopup" data-person="${p.id}"><span class="em sm">🎈</span>
        <span class="t"><b>${esc(p.name)}</b><small>потрачено ${money(ps.spent, { compact: true })}${ps.limit ? ` из ${money(ps.limit, { compact: true })}` : ''}</small></span>
        <span class="v num ${ps.balance < 0 ? 'neg' : ''}">${money(ps.balance)}</span></button>`;
    }).join(''), { tight: true })}
    ${card('Кредиты', `<button class="link" data-action="newLoan">+ Добавить</button>`, loans.length ? loans.map(loanRow).join('') : `<p class="lead" style="padding:4px 18px 12px">Добавьте кредит — приложение будет помнить о платежах и покажет, когда он закончится.</p>`, { tight: true })}
    ${subscriptionsCard()}`;
}

/** «Планы»: прогноз, подушка, редкие траты, цели — то, что про будущее. */
function moneyPlans() {
  const goals = store.goals().filter((g) => goalKind(g) === 'goal');
  return `
    <div class="chips scroll">
      <button class="chip" data-action="go" data-to="money/week">☕ Денежное свидание</button>
      <button class="chip" data-action="canBuy">🤔 Можно ли купить?</button>
    </div>
    ${forecastCard()}
    ${cushionCard()}
    ${envelopesCard()}
    ${card('🎯 Цели', `<button class="link" data-action="newGoal">+ Добавить</button>`, goals.length ? goals.map(goalRow).join('') : `<p class="lead" style="padding:4px 18px 12px">Отпуск, ноутбук, ремонт — укажите срок, и приложение посчитает, сколько откладывать в месяц.</p>`, { tight: true })}`;
}

// ---------- Анализ ----------

export function analyticsView() {
  const mode = ui.analyticsMode || 'month';
  // Вид — маленькими «таблетками» в одном ряду с фильтрами, а не отдельным большим переключателем
  const modeChips = [['calendar', '📅 Календарь'], ['year', 'Год']].map(([v, l]) => `<button class="chip ${mode === v ? 'on' : ''}" data-action="analyticsMode" data-v="${mode === v ? 'month' : v}">${l}</button>`).join('');
  if (mode === 'calendar') return `<div class="view">${pageSeg('analytics')}${monthNav('календарь трат')}<div class="chips scroll">${modeChips}</div>${calendarView()}</div>`;
  if (mode === 'year') return `<div class="view">${pageSeg('analytics')}<div class="chips scroll">${modeChips}</div>${yearView()}</div>`;
  return analyticsMonth(modeChips);
}

function analyticsMonth(modeChips) {
  const type = ui.analyticsType || 'expense';
  const scopeF = ui.analyticsScope || 'all';
  const meId = store.me();
  const all = store.transactions();
  const filt = (txs) => txs.filter((t) => t.type === type && (scopeF === 'all'
    || (scopeF === 'shared' ? store.scopeOf(t) === 'shared' : t.person === meId && (type === 'income' || store.scopeOf(t) !== 'shared'))));
  const month = filt(store.inMonth(all, ui.month));
  const prevKey = shiftMonth(ui.month, -1);
  const isCurrent = ui.month === monthKey();
  // Текущий месяц ещё не закончился — сравниваем с теми же днями прошлого, иначе 2 декабря «−70% к ноябрю»
  const upTo = isCurrent ? Math.min(Number(today().slice(8, 10)), daysInMonth(prevKey)) : 31;
  const prevMonth = store.inMonth(all, prevKey).filter((t) => Number(t.date.slice(8, 10)) <= upTo);
  const prevLabel = isCurrent ? `${upTo === 1 ? '1' : `1–${upTo}`} ${monthShort(prevKey)}` : monthShort(prevKey);
  const cats = store.byCategory(month, type);
  const prevCats = new Map(store.byCategory(filt(prevMonth), type).map((c) => [c.id, c.total]));
  const total = cats.reduce((s, c) => s + c.total, 0);
  const prevTotal = [...prevCats.values()].reduce((s, v) => s + v, 0);
  const diff = prevTotal ? Math.round(((total - prevTotal) / prevTotal) * 100) : null;
  const bad = (x) => (type === 'expense' ? x > 0 : x < 0);
  const series = Array.from({ length: 6 }, (_, i) => shiftMonth(ui.month, i - 5)).map((k) => ({ k, ...store.totals(store.inMonth(all, k)) }));
  const dim = daysInMonth(ui.month);
  const days = Array(dim).fill(0);
  for (const t of month) days[parseDate(t.date).getDate() - 1] += t.amount;
  const ins = isCurrent ? insights(meId) : [];
  const chip = (v, label) => `<button class="chip ${scopeF === v ? 'on' : ''}" data-action="analyticsScope" data-v="${v}">${label}</button>`;
  const center = `<span class="small muted">${type === 'expense' ? 'расходы' : 'доходы'}</span><b data-count="${total}" data-compact="1">${money(total, { compact: true })}</b>${diff !== null ? `<span class="small ${bad(diff) ? 'neg' : 'pos'}">${diff > 0 ? '+' : ''}${diff}% к ${prevLabel}</span>` : ''}`;

  const recapBtn = hasRecap(ui.month) ? `<button class="recap-card" data-action="openRecap" data-mk="${ui.month}"><span class="rc-ring"><span>✨</span></span><span class="t"><b>${isCurrent ? 'Месяц пока что' : `Итоги: ${monthTitle(ui.month).toLowerCase()}`}</b><small>в стиле сторис — для двоих</small></span><span class="rc-go">›</span></button>` : '';
  const typeChip = (v, l) => `<button class="chip ${type === v ? 'on' : ''}" data-action="analyticsType" data-type="${v}">${l}</button>`;

  return `<div class="view">
    ${pageSeg('analytics')}
    ${monthNav('итоги месяца')}
    <div class="chips scroll">${typeChip('expense', 'Расходы')}${typeChip('income', 'Доходы')}<span class="chip-sep"></span>${chip('all', 'Всё')}${chip('shared', 'Общее')}${chip('mine', 'Моё')}<span class="chip-sep"></span>${modeChips}</div>
    ${cats.length ? card('', '', `
      <div class="donut-wrap">${donut(cats.map((c) => ({ value: c.total, color: c.cat.color, label: c.cat.name })), { center, size: 210, stroke: 20 })}</div>
      <div>${cats.map((c) => {
        const pv = prevCats.get(c.id);
        const ch = pv ? Math.round(((c.total - pv) / pv) * 100) : null;
        return `<button class="item" style="padding:9px 0" data-action="filterCat" data-id="${esc(c.id)}">
          <span class="em sm">${esc(c.cat.icon)}</span>
          <span class="t"><b>${esc(c.cat.name)}</b><small>${pct(c.total, total)}%${ch !== null && Math.abs(ch) >= 5 ? ` · <span class="${bad(ch) ? 'neg' : 'pos'}">${ch > 0 ? '↑' : '↓'}${Math.abs(ch)}%</span>` : ''}</small></span>
          <span class="v num">${money(c.total, { compact: true })}</span></button>`;
      }).join('')}</div>`) : empty('📊', 'Нет данных', `За ${monthTitle(ui.month).toLowerCase()} ничего нет`)}
    ${type === 'expense' && scopeF === 'all' ? splitCard(ui.month) : ''}
    ${recapBtn}
    ${aiCard()}
    ${ins.length ? `<div class="section-title"><span>Подсказки</span></div><div class="insight-list">${ins.slice(0, 5).map((x) => insightCard(x, 'noop')).join('')}</div>` : ''}
    ${cats.length ? card('По дням', '', dayBars(days, { color: type === 'expense' ? 'var(--expense)' : 'var(--income)', todayIndex: isCurrent ? new Date().getDate() - 1 : -1, mk: ui.month })) : ''}
    ${card('Полгода', '', `
      ${bars(series.map((s) => ({ label: monthShort(s.k), values: [s.income, s.expense] })), [{ color: 'var(--income)', name: 'Доходы' }, { color: 'var(--accent)', name: 'Расходы' }], { active: 5 })}
      <div class="row gap" style="justify-content:center"><span class="legend-dot"><i class="dot" style="background:var(--income)"></i>доходы</span><span class="legend-dot"><i class="dot" style="background:var(--accent)"></i>расходы</span></div>`)}
  </div>`;
}

function aiCard() {
  const r = savedReview(ui.month);
  const when = r ? new Date(r.at).toLocaleString('ru-RU', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }) : '';
  const btn = ui.aiLoading
    ? `<button class="btn ghost full" disabled>✦ ИИ думает…</button>`
    : `<button class="btn ${r ? 'ghost' : 'primary'} full" data-action="aiReview" data-k="${ui.month}">✦ ${r ? 'Обновить разбор' : 'Разбор месяца от ИИ'}</button>`;
  return card('✦ Разбор от ИИ', r ? `<span class="small dim">${when}</span>` : '', `
    ${r ? `<div class="ai-text">${esc(r.text).split(/\r?\n/).filter((l) => l.trim()).map((l) => `<p>${l}</p>`).join('')}</div>`
      : `<p class="lead">ИИ посмотрит на траты, карманные и котёл, сравнит с прошлыми месяцами и скажет, что получается хорошо, а что стоит поправить.</p>`}
    ${btn}`);
}

// ---------- Настройки ----------

export function syncStatusText(s) {
  const fid = sync.familyId();
  if (!fid) return { cls: '', text: 'Синхронизация выключена' };
  switch (s.status) {
    case 'online': return { cls: 'ok', text: s.pending ? `Отправка изменений (${s.pending})…` : 'Синхронизировано' };
    case 'connecting': return { cls: 'wait', text: 'Подключение…' };
    case 'offline': return { cls: 'wait', text: `Нет сети${s.pending ? ` · ${s.pending} ${plural(s.pending, 'изменение ждёт', 'изменения ждут', 'изменений ждут')} отправки` : ''}` };
    case 'error': return { cls: 'err', text: s.error || 'Ошибка синхронизации' };
    default: return { cls: '', text: 'Выключено' };
  }
}

const navRow = (to, em, title, sub = '') => `<button class="item" data-action="go" data-to="${to}"><span class="em sm">${em}</span><span class="t"><b>${title}</b>${sub ? `<small>${sub}</small>` : ''}</span><span class="chev">${icon('right', 18)}</span></button>`;

function ratesLine() {
  const { date, approx } = ratesInfo();
  const d = date ? date.split('-').reverse().slice(0, 2).join('.') : '';
  const num = (v) => v.toFixed(2).replace('.', ',');
  return `Всё хранится в злотых и пересчитывается по ${approx ? 'примерному курсу' : `курсу НБП на ${d}`}: 1 € = ${num(rate('EUR'))} zł · 1 $ = ${num(rate('USD'))} zł · 100 ₴ = ${num(rate('UAH') * 100)} zł.`;
}

export function settingsView(sub, syncState) {
  if (sub === 'categories') return categoriesView();
  if (sub === 'budgets') return budgetsView();
  if (sub === 'recurring') return recurringView();
  if (sub === 'family') return familyView(syncState);
  if (sub === 'import') return importView();
  if (sub === 'backups') return backupsView();
  if (sub === 'notify') return notifyView();
  if (sub === 'money') return moneySettingsView();
  if (sub === 'general') return generalSettingsView();

  // Главная страница настроек — короткий список, подробности на своих страницах
  const s = store.shared();
  const st = syncStatusText(syncState);
  const meId = store.me();
  const n = store.list('transactions').length;
  const limits = s.people.map((p) => `${esc(p.name)} ${s.pocket[p.id] ? money(s.pocket[p.id], { compact: true }) : 'без лимита'}`).join(' · ');
  return `<div class="view">
    ${card('Этот телефон', '', `<div class="seg full">${s.people.map((p) => `<button data-action="setMe" data-id="${p.id}" class="${p.id === meId ? 'on' : ''}">${esc(p.name)}</button>`).join('')}</div>
      <p class="small dim">Чьи карманные на главной и чьи траты по умолчанию.</p>`)}
    ${card('', '', `
      ${navRow('settings/family', '🔗', 'Семья и синхронизация', esc(st.text))}
      ${notifyAvailable() ? navRow('settings/notify', '🔔', 'Напоминания', notifySettings().on ? 'включены' : 'выключены') : ''}`, { tight: true })}
    ${card('', '', `
      ${navRow('settings/money', '💰', 'Деньги и зарплата', `карманные: ${limits}`)}
      ${navRow('settings/categories', '🏷️', 'Категории', `${store.categories().length} шт.`)}
      ${navRow('settings/budgets', '📏', 'Лимиты по категориям', store.budgets().length ? `${store.budgets().length} шт.` : 'не заданы')}
      ${navRow('settings/recurring', '🔁', 'Регулярные операции', `${store.recurring().length} шт.`)}`, { tight: true })}
    ${card('', '', `
      ${navRow('settings/import', '📥', 'Импорт выписки из банка', 'CSV из mBank, PKO, ING, Revolut…')}
      ${navRow('settings/backups', '🗂️', 'Резервные копии и файлы', backupSub())}
      ${navRow('settings/general', '🌐', 'Валюта, имена, «без сигарет»', `${esc(currencySign())} · ${s.people.map((p) => esc(p.name)).join(' и ')}`)}`, { tight: true })}
    ${window.AndroidApp && !window.AndroidApp.version ? card('', '', `<a class="item" href="${APK_URL}"><span class="em sm">🤖</span><span class="t"><b>Обновите приложение для Android</b><small>Появятся напоминания и ввод голосом</small></span><span class="chev">${icon('download', 18)}</span></a>`, { tight: true }) : ''}
    ${/Android/i.test(navigator.userAgent) && !window.AndroidApp ? card('', '', `<a class="item" href="nash-budget.apk?v=4" download="nash-budget.apk"><span class="em sm">🤖</span><span class="t"><b>Приложение для Android</b><small>Скачать APK — откроется во весь экран</small></span></a>`, { tight: true }) : ''}
    <div class="footer">Наш бюджет 3.13 · ${n} ${plural(n, 'операция', 'операции', 'операций')}</div>
  </div>`;
}

/** Карманные, окна зарплат, планирование, «Учёт работы». */
function moneySettingsView() {
  const s = store.shared();
  const numIn = (key, pid, val) => `<input class="mini-input num" inputmode="decimal" data-setting="${key}" data-person="${pid}" value="${Math.round(toDisplay(val) * 100) / 100}">`;
  return `<div class="view">${backBar('Деньги и зарплата')}
    ${card(`Лимит карманных в месяц, ${currencySign()}`, '', `
      ${s.people.map((p) => `<div class="set-row"><span>${esc(p.name)}</span>${numIn('pocket', p.id, s.pocket[p.id] || 0)}</div>`).join('')}
      <p class="small dim">Сколько можно потратить из карманных за месяц, 0 — без лимита. Карманные пополняются из котла (🎈 на главной), остаток переходит на следующий месяц.</p>`)}
    ${card('Зарплаты', `<button class="link" data-action="addPayday">+ Окно</button>`, `
      ${s.paydays.map((w, i) => `<div class="set-row"><span>${esc(store.personName(w.person))}</span><div class="row gap small muted">с <input class="mini-input day num" inputmode="numeric" data-payday="${i}" data-k="from" value="${w.from}"> по <input class="mini-input day num" inputmode="numeric" data-payday="${i}" data-k="to" value="${w.to}"> <button class="icon-btn" style="width:40px;height:40px" data-action="delPayday" data-i="${i}" aria-label="Удалить">${icon('x', 16)}</button></div></div>`).join('')}
      <p class="small dim">Числа месяца, когда обычно приходит зарплата: для прогноза и напоминаний.</p>`)}
    ${planCard(s)}
    ${workCard()}
  </div>`;
}

/** Валюта, имена участников, «без сигарет». */
function generalSettingsView() {
  const s = store.shared();
  const cur = getCurrency();
  return `<div class="view">${backBar('Валюта, имена, «без сигарет»')}
    ${card('Валюта', '', `<div class="seg full">${CURRENCIES.map((c) => `<button data-action="currency" data-c="${c.code}" class="${c.code === cur ? 'on' : ''}">${c.sign}</button>`).join('')}</div><p class="small dim">${ratesLine()}</p>`)}
    ${card('Участники', '', s.people.map((p, i) => `<input class="input" value="${esc(p.name)}" data-person-name="${i}" maxlength="20" aria-label="Имя">`).join(''))}
    ${card('🚭 Без сигарет', '', `
      <div class="set-row"><span>Бросили</span><input class="mini-input" type="date" style="width:160px;color-scheme:dark" data-smoke="since" value="${s.smoke.since || ''}"></div>
      <div class="set-row"><span>Уходило в день, ${currencySign()}</span><input class="mini-input num" inputmode="decimal" data-smoke="perDay" value="${s.smoke.perDay ? Math.round(toDisplay(s.smoke.perDay) * 100) / 100 : ''}" placeholder="0"></div>`)}
  </div>`;
}

const APK_URL = 'https://github.com/AmidokS/budget/releases/latest/download/nash-budget.apk';

function planCard(s) {
  const num = (v) => (v ? Math.round(toDisplay(v) * 100) / 100 : '');
  return card('Планирование', '', `
    <div class="set-row"><span>Общие траты делим</span><div class="seg">${[['equal', 'Поровну'], ['income', 'По доходу']].map(([v, l]) => `<button data-action="potMode" data-v="${v}" class="${s.potMode === v ? 'on' : ''}">${l}</button>`).join('')}</div></div>
    <div class="set-row"><span>«Подумать 48 ч» от, ${esc(currencySign())}</span><input class="mini-input num" inputmode="decimal" data-plan="coolOff" value="${num(s.coolOff) || 0}"></div>
    <div class="set-row"><span>В подушку с зарплаты, %</span><input class="mini-input num" inputmode="numeric" data-plan="cushionPct" value="${s.cushionPct}"></div>
    ${s.people.map((p) => {
      const auto = hourlyRate(p.id);
      return `<div class="set-row"><span>Час работы · ${esc(p.name)}, ${esc(currencySign())}</span><input class="mini-input num" inputmode="decimal" data-hourly="${p.id}" value="${num(s.hourly[p.id])}" placeholder="${auto?.auto ? `≈ ${num(auto.rate)}` : 'авто'}"></div>`;
    }).join('')}
    <p class="small dim">«По доходу» — доля в общих тратах пропорционально заработку. «Подумать 48 ч»: 0 — не предлагать. Час работы пустой — посчитается по доходам.</p>`);
}

function backupSub() {
  const at = Number(store.getLocal('backupAt')) || 0;
  return at ? `последняя ${new Date(at).toLocaleDateString('ru-RU', { day: 'numeric', month: 'short' })} · каждую неделю` : 'каждую неделю, автоматически';
}

function backupsView() {
  const list = backupsList();
  const fmt = (at) => new Date(at).toLocaleString('ru-RU', { day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit' });
  return `<div class="view">${backBar('Резервные копии')}
    <p class="lead">Раз в неделю приложение само сохраняет копию всех данных в памяти телефона и хранит последние 8. Если что-то случайно удалили или испортили — верните копию. Перед возвратом текущие данные тоже сохраняются.</p>
    ${list === null ? '<div class="skel" style="height:120px;border-radius:26px"></div>'
      : list.length ? card('', '', list.map((b) => `<div class="item">
        <span class="em sm">🗂️</span>
        <span class="t"><b>${fmt(b.at)}</b><small>${b.count} ${plural(b.count, 'операция', 'операции', 'операций')} · ${REASONS[b.reason] || ''}</small></span>
        <button class="btn ghost sm" data-action="backupRestore" data-id="${b.id}">Вернуть</button>
        <button class="icon-btn" data-action="backupDownload" data-id="${b.id}" aria-label="Скачать">${icon('download', 18)}</button>
      </div>`).join(''), { tight: true })
      : '<p class="lead center" style="padding:18px">Копий пока нет — первая появится автоматически.</p>'}
    <button class="btn primary full" data-action="backupNow">Сделать копию сейчас</button>
    <p class="small dim">Копии хранятся только на этом телефоне. Чтобы сохранить данные вне телефона — скачайте файл.</p>
    ${card('Файлом', '', `
      <button class="item" data-action="exportJson"><span class="em sm">💾</span><span class="t"><b>Скачать все данные</b><small>Файл .json — можно хранить где угодно</small></span></button>
      <label class="item" style="cursor:pointer"><span class="em sm">📂</span><span class="t"><b>Восстановить из файла</b><small>Из скачанного раньше .json</small></span><input type="file" accept=".json,application/json" id="importFile" hidden></label>`, { tight: true })}
  </div>`;
}

function notifyView() {
  const s = notifySettings();
  const allowed = notificationsAllowed();
  return `<div class="view">${backBar('Напоминания')}
    ${card('', '', `<div class="set-row"><span>Напоминания на этом телефоне</span><label class="switch"><input type="checkbox" data-notify-on ${s.on ? 'checked' : ''}><span></span></label></div>
      ${s.on && !allowed ? '<p class="small warn-t">Android запретил уведомления для приложения — разрешите их в настройках телефона.</p>' : ''}
      ${s.on ? `<p class="small dim">${esc(nextReminderText())}</p>` : '<p class="small dim">Приложение напомнит о платежах, зарплате, редких тратах и поводах для подарков — даже когда оно закрыто.</p>'}`)}
    ${s.on ? card('О чём напоминать', '', NOTIFY_TYPES.map((t) => `<div class="set-row"><span>${t.label}<small class="dim" style="display:block;font-weight:500">${t.sub}</small></span><label class="switch"><input type="checkbox" data-notify-type="${t.k}" ${s.types[t.k] ? 'checked' : ''}><span></span></label></div>`).join('')) : ''}
    ${s.on ? '<button class="btn ghost full" data-action="notifyTest">Проверить — прислать через 5 секунд</button>' : ''}
  </div>`;
}

function workCard() {
  const d = workData();
  const when = d ? new Date(d.at).toLocaleString('ru-RU', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }) : '';
  if (!workCode()) {
    return card('💼 Учёт работы', '', `
      <p class="small dim">Подключите свой код из «Учёта работы» — бюджет будет знать, сколько вам заплатят за период 1–15 и 16–конец месяца, и подставит это в прогноз и зарплату. Код остаётся только на этом телефоне.</p>
      <form id="workForm" class="row gap"><input class="input grow num" name="code" inputmode="numeric" autocomplete="off" placeholder="Ваш код" maxlength="16" required><button class="btn primary sm">Подключить</button></form>`);
  }
  // Как в «Учёте работы»: выплата называется по датам, когда приходят деньги, ниже — за какую работу и из чего сумма
  const ps = (d?.periods || []).slice(0, 3);
  const mGen = (iso) => monthGen(Number(iso.slice(5, 7)) - 1);
  const nextMonth = (iso) => { const [y, m] = iso.split('-').map(Number); return `${m === 12 ? y + 1 : y}-${String(m === 12 ? 1 : m + 1).padStart(2, '0')}-01`; };
  const lastDay = (iso) => { const [y, m] = iso.split('-').map(Number); return new Date(y, m, 0).getDate(); };
  const payTitle = (p) => p.second
    ? `Выплата 1–15 ${mGen(nextMonth(p.from))}`
    : `Выплата 16–${lastDay(p.from)} ${mGen(p.from)}`;
  const workRange = (p) => `${Number(p.from.slice(8))}–${Number(p.to.slice(8))} ${mGen(p.from)}`;
  const line = (label, value) => `<div class="row between small"><span class="muted">${label}</span><span class="num">${value}</span></div>`;
  const block = (p) => {
    const diff = p.received != null ? Math.round((p.received - p.amount) * 100) / 100 : null;
    return `<div class="pay-block">
      <div class="row between"><b>${payTitle(p)}</b>${p.finished ? '' : '<span class="tag">считается</span>'}</div>
      <span class="small dim">за работу ${workRange(p)}</span>
      ${line(`Точки · ${p.points}`, money(p.pointsMoney ?? p.amount))}
      ${p.second ? line(`Жабки за весь ${monthTitle(p.from.slice(0, 7)).toLowerCase()} · ${p.machines}`, money(p.machinesMoney || 0)) : ''}
      <div class="row between"><span>${p.finished ? 'Итого' : 'Итого на сейчас'}</span><b class="num pos">${money(p.amount)}</b></div>
      ${p.received != null ? `<div class="row between small"><span class="muted">Пришло на счёт</span><span class="num">${money(p.received)}${diff ? ` · <span class="${diff < 0 ? 'neg' : 'pos'}">${diff < 0 ? 'не хватает' : 'больше на'} ${money(Math.abs(diff))}</span>` : ' ✓'}</span></div>` : ''}
    </div>`;
  };
  return card('💼 Учёт работы', `<span class="small dim">${when}</span>`, `
    ${ps.map(block).join('') || '<p class="small dim">Пока нет данных</p>'}
    <p class="small dim">Как в «Учёте работы»: за 1–15 число платят 16-го–конца месяца (только точки), за 16–конец — 1–15 следующего месяца (точки + Жабки за весь месяц).</p>
    <div class="row gap"><button class="btn ghost grow sm" data-action="workRefresh">Обновить</button><button class="btn danger sm" data-action="workDisconnect">Отключить</button></div>`);
}

const backBar = (title) => `<div class="row gap"><button class="icon-btn" data-action="go" data-to="settings" aria-label="Назад">${icon('left')}</button><h2 style="font-size:20px;font-weight:720">${title}</h2></div>`;

const joinForm = () => `<form id="joinForm" class="row gap"><input class="input grow" name="code" placeholder="Код семьи" autocapitalize="off" autocomplete="off" spellcheck="false" required><button class="btn primary sm">Подключить</button></form>`;

function familyView(syncState) {
  const fid = sync.familyId();
  const st = syncStatusText(syncState);
  const last = syncState.lastSync ? new Date(syncState.lastSync).toLocaleString('ru-RU', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }) : '—';
  return `<div class="view">
    ${backBar('Семья и синхронизация')}
    ${card('', '', `<div class="row gap"><span class="dot" style="width:12px;height:12px;background:${st.cls === 'ok' ? 'var(--accent)' : st.cls === 'err' ? 'var(--error)' : 'var(--warn)'}"></span><b>${esc(st.text)}</b></div><p class="small muted">Последняя синхронизация: ${last}</p>`)}
    ${fid ? card('Код семьи', '', `
      <p class="small muted">Введите его на втором телефоне — и данные станут общими. Никому больше не показывайте.</p>
      <div class="code-box">${esc(fid)}</div>
      <div class="row gap"><button class="btn ghost grow" data-action="copyFamily">${icon('copy', 18)} Скопировать</button><button class="btn primary grow" data-action="shareFamily">${icon('share', 18)} Пригласить</button></div>`)
      : card('Как это работает', '', `<p class="small muted">На одном телефоне создайте семью, на втором — введите код или откройте ссылку-приглашение. Без интернета всё работает, изменения отправятся позже.</p><button class="btn primary full" data-action="createFamily">Создать семью</button>`)}
    ${fid ? devicesCard() : ''}
    ${fid ? card('Безопасность', '', `<p class="small muted">Код семьи — это ключ к вашим данным. Если телефон потеряли или код попал к чужим, смените его: данные переедут под новый код, а старый перестанет работать. Второй телефон нужно будет подключить заново.</p>
      <button class="btn ghost full" data-action="rotateFamily">🔑 Сменить код семьи</button>`) : ''}
    ${fid ? `<details class="card more"><summary>Другой код семьи или отключить</summary>${joinForm()}<button class="btn danger full" data-action="leaveFamily">Отключить синхронизацию</button></details>` : card('Уже есть код?', '', joinForm())}
  </div>`;
}

function devicesCard() {
  const list = sync.devices();
  if (!list.length) return '';
  const mine = sync.deviceKey();
  const ago = (ms) => {
    const m = Math.round((Date.now() - ms) / 60000);
    if (m < 60 * 6) return 'недавно';
    const d = Math.round(m / 1440);
    return d < 1 ? 'сегодня' : d === 1 ? 'вчера' : `${d} ${plural(d, 'день', 'дня', 'дней')} назад`;
  };
  const app = { android: 'приложение Android', pwa: 'на экране «Домой»', browser: 'браузер' };
  return card('Устройства', '', list.map((d) => `<div class="item">
      <span class="em sm">${d.app === 'android' ? '🤖' : /iPhone|iPad|Mac/.test(d.name) ? '🍏' : /Windows|Linux/.test(d.name) ? '💻' : '📱'}</span>
      <span class="t"><b>${esc(d.name)}${d.id === mine ? ' · этот' : ''}</b><small>${esc(store.personName(d.person))} · ${app[d.app] || ''} · ${ago(d.seen || 0)}</small></span>
      ${d.id === mine ? '' : `<button class="icon-btn" data-action="forgetDevice" data-id="${esc(d.id)}" aria-label="Убрать из списка">${icon('x', 16)}</button>`}
    </div>`).join('') + '<p class="small dim" style="padding:2px 18px 12px">Чужое устройство в списке — смените код семьи ниже.</p>', { tight: true });
}

function categoriesView() {
  const block = (type, title) => card(title, `<button class="link" data-action="newCat" data-type="${type}">+ Добавить</button>`,
    store.categories(type).map((c) => `<button class="item" data-action="editCat" data-id="${c.id}"><span class="em sm">${esc(c.icon)}</span><span class="t"><b>${esc(c.name)}</b>${type === 'expense' ? `<small>${c.scope === 'shared' ? 'обычно общее' : c.scope === 'fixed' ? 'обязательное' : 'обычно личное'} · ${categoryKind(c) === 'need' ? 'необходимое' : 'желание'}</small>` : ''}</span><span class="chev">${icon('edit', 16)}</span></button>`).join(''), { tight: true });
  return `<div class="view">${backBar('Категории')}${block('expense', 'Расходы')}${block('income', 'Доходы')}</div>`;
}

function budgetsView() {
  const month = store.inMonth(store.list('transactions'), monthKey());
  return `<div class="view">${backBar('Лимиты на месяц')}
    <p class="lead">Лимит на категорию: когда траты подходят к нему, приложение предупредит.</p>
    ${card('По категориям', `<button class="link" data-action="newBudget">+ Добавить</button>`, store.budgets().map((b) => {
      const cat = store.get('categories', b.categoryId);
      if (!cat) return '';
      const spent = month.filter((t) => t.type === 'expense' && t.categoryId === b.categoryId).reduce((s, t) => s + t.amount, 0);
      return `<button class="item" data-action="editBudget" data-id="${b.id}"><span class="em sm">${esc(cat.icon)}</span><span class="t"><b>${esc(cat.name)}</b>${bar(spent, b.limit, { thin: true })}</span><span class="v num">${money(spent, { compact: true })}<small>из ${money(b.limit, { compact: true })}</small></span></button>`;
    }).join('') || '<p class="lead" style="padding:4px 18px 12px">Пока нет лимитов</p>', { tight: true })}
  </div>`;
}

function recurringView() {
  const freqText = (r) => r.freq === 'biweekly' ? 'каждые 2 недели' : r.freq === 'weekly' ? `каждый ${weekdayName(r.weekday)}` : r.freq === 'yearly' ? 'каждый год' : `${r.day} числа`;
  const items = store.recurring();
  return `<div class="view">${backBar('Регулярные операции')}
    <p class="lead">Аренда, подписки, платежи по кредитам — добавятся сами в нужный день.</p>
    ${items.length ? card('', '', items.map((r) => {
      const cat = store.get('categories', r.categoryId) || { icon: '🔁' };
      return `<div class="item" style="${r.active ? '' : 'opacity:.5'}"><span class="em sm">${esc(cat.icon)}</span>
        <button class="t plain" style="text-align:left" data-action="editRec" data-id="${r.id}"><b>${esc(r.name)} · <span class="num ${r.type === 'income' ? 'pos' : ''}">${money(r.amount, { compact: true })}</span></b><small>${freqText(r)}${r.active ? ` · следующая ${shortDate(r.nextDate)}` : ' · на паузе'}</small></button>
        <label class="switch"><input type="checkbox" data-rec-toggle="${r.id}" ${r.active ? 'checked' : ''}><span></span></label></div>`;
    }).join(''), { tight: true }) : empty('🔁', 'Пока ничего нет', 'Добавьте то, что повторяется каждый месяц или неделю.')}
    <button class="btn ghost full" data-action="newRec">${icon('plus')} Добавить</button>
  </div>`;
}
