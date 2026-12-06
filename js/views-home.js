// Главная: «Я» (карманные, наш путь, ближайшее, подсказки) и «Общее» (котёл, до зарплаты, долги, цели).

import * as store from './store.js';
import { ui } from './ui.js';
import { heroNum, bar, WEEKDAYS_SHORT, card, insightCard } from './view-kit.js';
import { upcomingEvents } from './extras.js';
import { insights } from './insights.js';
import { salaryFlowCard, moneyDateCard, fairShareCard } from './plan-views.js';
import { houseCard } from './house-views.js';
import { esc, money, monthKey, shiftMonth, daysInMonth, shortDate, plural, parseDate, monthGen, today, addDays } from './utils.js';
import { goalRow } from './views-money.js';
import { pathCard, paydayVerdict, debtRow } from './path-views.js';
import { untilPayday, monthName, manualLoanBills } from './path.js';
import { todayCard, monthCloseCard } from './tools-views.js';
import { smokeCard } from './views-analytics.js';

// ---------- Главная ----------

/** Первый запуск: пока нет ни одной операции, вместо пугающих «0 zł» и «не хватает» — 4 шага, с чего начать. */
function startCard() {
  if (store.list('transactions').length) return '';
  const s = store.shared();
  const meId = store.me();
  const steps = [
    { done: store.wallets().some((w) => Math.abs(store.walletBalance(w.id)) >= 0.01), t: 'Сколько сейчас на картах', sub: 'Впишите остатки — от них считается всё остальное', a: `data-action="go" data-to="money"` },
    { done: false, t: 'Карманные на месяц', sub: `Лимит личных трат: ${s.people.map((p) => `${esc(p.name)} ${s.pocket[p.id] ? money(s.pocket[p.id], { compact: true }) : 'без лимита'}`).join(', ')} — можно поменять`, a: `data-action="go" data-to="settings/money"` },
    { done: !!getLocalFamily(), t: 'Второй телефон', sub: 'Создайте семью — траты будут видны обоим', a: `data-action="go" data-to="settings/family"` },
    { done: false, t: 'Первая трата', sub: 'Кнопка «+» внизу или клавиша N на компьютере', a: 'data-action="addTx"' },
  ];
  return card('👋 С чего начать', '<button class="link" data-action="go" data-to="settings/glossary">Что есть что</button>',
    steps.map((x, i) => `<button class="item" ${x.a}><span class="em sm">${x.done ? '✅' : i + 1}</span><span class="t"><b>${x.t}</b><small>${x.sub}</small></span></button>`).join(''), { tight: true });
}
const getLocalFamily = () => store.getLocal('familyId');

export function homeView() {
  const meId = store.me();
  const fresh = !store.list('transactions').length;
  const scope = ui.homeScope || 'me';
  const seg = `<div class="seg" role="tablist" style="align-self:flex-start">
    <button data-action="homeScope" data-v="me" class="${scope === 'me' ? 'on' : ''}">Я</button>
    <button data-action="homeScope" data-v="common" class="${scope === 'common' ? 'on' : ''}">Общее</button>
  </div>`;
  // первый запуск: шаги вместо расчётов, которые без данных только пугают
  if (fresh) return `<div class="view">${startCard()}</div>`;
  return `<div class="view">${seg}${scope === 'me' ? homeMe(meId) : homeCommon()}</div>`;
}

function homeMe(meId) {
  const pd = store.payday(meId);
  const pdSum = pd ? upcomingEvents(40).find((e) => e.kind === 'salary' && e.person === meId && e.amount > 0) || null : null;
  // повод уже виден в ленте «Ближайшее» — подсказку о нём здесь не повторяем
  const ins = insights(meId).find((x) => !['🫙', '🏦', '🎁'].includes(x.icon)) || null;
  // «дела» на сегодня — по срочности; видно 2, остальные — под «Ещё N», чтобы главная не тянулась на 2 экрана
  // дела по дому и меню на сегодня — каждый день, поэтому всегда видны (не под «Ещё»)
  const todo = [salaryFlowCard(meId, monthCloseCard), pathCard(), moneyDateCard()];

  return `
    ${pocketCard(meId)}
    ${pd?.now ? `<div class="chips scroll"><button class="chip warn" data-action="addSalary" data-amount="${pdSum ? pdSum.amount : ''}"><span class="dot"></span>Зарплата ожидается${pdSum ? ` · ≈ ${money(pdSum.amount, { compact: true })}` : ''} — пришла?</button></div>` : ''}
    ${todayCard()}
    ${houseCard()}
    ${moreBlock('me', todo, [upcomingCard(meId), smokeCard(), insightCard(ins)])}`;
}

/** Главная не тянется на 3 экрана: сверху 2 самые срочные карточки (по порядку важности) и «ближайшее»,
 *  остальное — под «Ещё N». first — дела (по срочности), rest — справочные блоки. */
function moreBlock(key, first, rest) {
  const todo = first.filter((x) => x && x.trim());
  const extra = rest.filter((x) => x && x.trim());
  const open = ui.homeMore?.[key];
  const shown = todo.slice(0, 2);
  const hidden = [...todo.slice(2), ...(key === 'me' ? [] : extra)];
  const always = key === 'me' ? extra : [];
  // на «Я» «Ближайшее» и подсказка видны всегда, на «Общем» справочное (долги, цели, кто платил) — под «Ещё»
  return `${shown.join('')}${open ? hidden.join('') : ''}
    ${hidden.length ? `<button class="more-btn" data-action="homeMore" data-v="${key}">${open ? 'Свернуть' : `Показать ещё ${hidden.length} · ${moreNames(key, todo.length - 2, extra.length)}`}</button>` : ''}
    ${always.join('')}`;
}
const moreNames = (key, nTodo, nExtra) => [nTodo > 0 ? `${nTodo} ${plural(nTodo, 'напоминание', 'напоминания', 'напоминаний')}` : '', key === 'common' && nExtra ? 'общие траты, долги, цели' : ''].filter(Boolean).join(' и ');

/** Карманные: сколько можно потратить до конца месяца, в каком темпе, сколько лежит и куда ушло. */
function pocketCard(meId) {
  const mk = monthKey();
  const ps = store.pocketState(meId, mk);
  const dim = daysInMonth(mk), day = new Date().getDate();
  const daysLeft = dim - day + 1;
  const can = Math.max(0, ps.canSpend);
  const m = (v) => money(v, { compact: true });
  const days = `${daysLeft} ${plural(daysLeft, 'день', 'дня', 'дней')}`;
  // темп: сколько «положено» потратить к сегодняшнему дню при ровных тратах
  const due = ps.limit ? (ps.limit * day) / dim : 0;
  const pace = !ps.limit ? null : ps.spent > ps.limit ? { cls: 'neg', t: `лимит превышен на ${m(ps.spent - ps.limit)}` }
    : ps.spent > due + 1 ? { cls: 'warn-t', t: `быстрее плана на ${m(ps.spent - due)}` }
    : { cls: 'pos', t: ps.spent ? `в графике · запас ${m(due - ps.spent)}` : 'пока без трат' };
  // почему «можно» меньше, чем осталось до лимита: на карманных лежит меньше
  const short = ps.balance <= 0
    ? `${ps.balance < 0 ? `На карманных минус ${m(-ps.balance)}` : 'На карманных пусто'} — тратить не из чего`
    : ps.limit && ps.blockedBy === 'balance' && ps.limitLeft > ps.balance ? `До лимита ещё ${m(ps.limitLeft)}, а на карманных лежит ${m(ps.balance)}` : '';
  const recent = store.inMonth(store.transactions(), mk)
    .filter((t) => t.person === meId && t.type === 'expense' && store.scopeOf(t) === 'personal')
    .sort((x, y) => y.date.localeCompare(x.date) || (y.createdAt || 0) - (x.createdAt || 0)).slice(0, 3);
  const ago = (iso) => { const n = Math.round((parseDate(today()) - parseDate(iso)) / 864e5); return n === 0 ? 'сегодня' : n === 1 ? 'вчера' : shortDate(iso); };

  // карманными не пользуются (нет лимита, пусто и без трат) — одна строка вместо половины экрана
  if (!ps.limit && !ps.balance && !ps.spent) {
    return `<button class="item ai-row" data-action="pocketLimit"><span class="em sm">🎈</span><span class="t"><b>Карманные</b><small>лимит личных трат на месяц не задан — задать</small></span><span class="rc-go">›</span></button>`;
  }
  return `<section class="pocket">
    <div class="pk-head"><span>🎈 Мои карманные · ${monthName(mk)}</span></div>
    <div class="pk-main">
      <div><div class="pk-cap">${ps.limit ? 'можно потратить' : 'на карманных'}</div>${heroNum(ps.limit ? can : ps.balance, ps.balance < 0 ? 'neg' : '')}</div>
      ${ps.limit && can > 0 ? `<div class="pk-day"><b>≈ ${m(can / daysLeft)}</b><small>в день · ещё ${days}</small></div>` : ''}
    </div>
    ${ps.limit ? `<div class="pk-bar">${bar(ps.spent, ps.limit)}<i class="pk-now" style="left:${Math.round((day / dim) * 100)}%" title="сегодня"></i></div>
    <div class="pk-legend"><span>потрачено <b>${m(ps.spent)}</b> из ${m(ps.limit)}</span>${pace ? `<span class="${pace.cls}">${pace.t}</span>` : ''}</div>` : `<div class="pk-legend"><span>потрачено за месяц <b>${m(ps.spent)}</b></span></div>`}
    <div class="pk-tiles">
      <button data-action="pocketTopup"><small>Лежит на карманных</small><b class="${ps.balance < 0 ? 'neg' : ''}">${m(ps.balance)}</b><span>пополнить ›</span></button>
      <button data-action="pocketLimit"><small>Лимит на месяц</small><b>${ps.limit ? m(ps.limit) : 'не задан'}</b><span>${ps.limit ? 'изменить' : 'задать'} ›</span></button>
    </div>
    ${short ? `<button class="pk-warn" data-action="pocketTopup">⚠️ ${short}. <b>Пополнить ›</b></button>` : ''}
    ${recent.length ? `<div class="pk-recent">${recent.map((t) => { const c = store.categoryOf(t); return `<button class="pk-tx" data-action="editTx" data-id="${t.id}">
      <span class="em sm">${esc(c?.icon || '💸')}</span><span class="t"><b>${esc(t.note || c?.name || 'Трата')}</b><small>${ago(t.date)}</small></span><span class="num">−${m(t.amount)}</span></button>`; }).join('')}
      <button class="link small pk-all" data-action="filterPerson" data-id="${meId}">Все мои траты ›</button></div>` : ''}
  </section>`;
}

/** Лента «Ближайшее»: зарплаты, регулярные платежи, кредиты и поводы второго человека на 3 недели вперёд. */
function upcomingCard(meId) {
  const t = today();
  const end = addDays(t, 21);
  const ev = upcomingEvents(21).filter((e) => e.kind !== 'salary' || e.person === meId)
    .concat(manualLoanBills(end))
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
  // Подсказку «на счетах минус» не дублируем — это и так видно крупно сверху
  const ins = insights(store.me()).find((x) => ['🫙', '🏦', '📅'].includes(x.icon) && !x.text.startsWith('На всех счетах вместе минус')) || null;
  const loans = store.loans().filter((l) => !store.loanState(l).done);
  const nextLoan = loans.map((l) => ({ l, st: store.loanState(l) })).filter((x) => x.st.next).sort((a, b) => a.st.next.localeCompare(b.st.next))[0];
  const sharedTx = store.inMonth(store.list('transactions'), mk).filter((t) => t.type === 'expense' && store.scopeOf(t) === 'shared');
  const top = store.byCategory(sharedTx, 'expense').slice(0, 4);
  const topMax = top[0]?.total || 1;
  const goals = store.goals().filter((g) => !g.done && store.goalSaved(g) < g.target);
  const perDay = spentShared / Math.max(1, new Date().getDate());
  const potDays = potBal > 0 && perDay > 0 ? Math.round(potBal / perDay) : null;
  const u = untilPayday();

  return `
    <div class="hero">
      <div class="hero-lbl">${potBal >= 0 ? 'На всех счетах сейчас' : 'На счетах в минусе'}</div>
      ${heroNum(Math.abs(potBal), potBal < 0 ? 'warn' : '')}
      <div class="hero-sub">${potBal < 0
        ? 'на всех кошельках вместе меньше нуля'
        : u ? `до зарплаты ${u.days} ${plural(u.days, 'день', 'дня', 'дней')} · ${u.free > 0 ? `свободно ${money(u.free, { compact: true })} после платежей и карманных` : 'свободных денег нет'}`
        : potDays != null ? `при таком темпе хватит примерно на ${potDays} ${plural(potDays, 'день', 'дня', 'дней')}` : 'общих трат в этом месяце пока нет'}</div>
      ${u && potBal >= 0 ? `<button class="plain small payday-line" data-action="go" data-to="money/budget">${paydayVerdict(u)} ›</button>` : ''}
      <div class="hero-sub small">потрачено на общее в ${MONTH_PREP[new Date().getMonth()]}: ${money(spentShared, { compact: true })}${prevShared ? ` · к ${upTo} ${monthGen(new Date().getMonth() ? new Date().getMonth() - 1 : 11)} было ${money(prevShared, { compact: true })}` : ''}</div>
    </div>
    <div class="chips">
      <button class="chip" data-action="go" data-to="money/budget">📋 Бюджет месяца</button>
      ${nextLoan ? `<span class="chip">🏦 ${esc(nextLoan.l.name)} · ${shortDate(nextLoan.st.next)}</span>` : ''}
    </div>
    ${houseCard()}
    ${moreBlock('common', [salaryFlowCard(store.me(), monthCloseCard), insightCard(ins)], [
      sharedTx.length ? fairShareCard(mk) : '',
      top.length ? card('Общие траты', `<button class="link" data-action="tab" data-tab="analytics">Анализ</button>`, top.map((c) => `
      <div><div class="row between small" style="margin-bottom:6px"><span>${esc(c.cat.icon)} ${esc(c.cat.name)}</span><b class="num">${money(c.total, { compact: true })}</b></div>${bar(c.total, topMax, { warnAt: 2, thin: true })}</div>`).join('')) : '',
      loans.length ? card('Долги', `<button class="link" data-action="go" data-to="money/debts">План</button>`, loans.map((l) => debtRow(l)).join(''), { tight: true }) : '',
      goals.length ? card('Цели', `<button class="link" data-action="go" data-to="money/plans">Все</button>`, goals.slice(0, 3).map(goalRow).join(''), { tight: true }) : '',
    ])}`;
}
